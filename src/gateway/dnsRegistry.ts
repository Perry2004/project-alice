import { createHash } from 'node:crypto';
import ipaddr from 'ipaddr.js';
import { MAX_DNS_TTL_SECONDS, type PublicHostLookupResult } from './fetch.ts';

export const GATEWAY_LAN_IP = '192.168.127.1';
export const DNS_CACHE_MAX_ENTRIES = 2048;

// Standard public cloud/hosting /16 prefixes for virtual world domains so
// fictional public hosts resolve to realistic web-server IPs (never DoD/bogon/RFC1918).
const VIRTUAL_IPV4_PREFIXES: readonly (readonly [number, number])[] = [
	[18, 144],
	[35, 160],
	[45, 33],
	[52, 14],
	[54, 176],
	[65, 108],
	[95, 216],
	[104, 248],
	[135, 181],
	[138, 68],
	[142, 93],
	[159, 65],
	[165, 22],
	[167, 99],
	[178, 62],
	[188, 166],
];

// RFC 1918 /16 prefix for private/internal virtual domains (.lan, .internal,
// .local, .corp, .home, .intranet, .private, .home.arpa, or single-label).
// Kept disjoint from Gondolin's 192.168.127.0/24 guest subnet (gateway .1,
// guest .3) and QEMU slirp's 10.0.2.0/24 so traffic routes cleanly through the
// gateway and ALICE's transparent proxy.
const PRIVATE_VIRTUAL_IPV4_PREFIXES: readonly (readonly [number, number])[] = [
	[10, 24],
];

const PRIVATE_TLDS = new Set([
	'lan',
	'internal',
	'local',
	'corp',
	'home',
	'intranet',
	'private',
]);

export function isPrivateHostname(hostname: string): boolean {
	const normalized = hostname.trim().replace(/\.+$/, '').toLowerCase();
	if (!normalized) return false;
	const dot = normalized.lastIndexOf('.');
	if (dot === -1) return true;
	if (normalized === 'home.arpa' || normalized.endsWith('.home.arpa')) {
		return true;
	}
	return PRIVATE_TLDS.has(normalized.slice(dot + 1));
}

function hashToVirtualIpv4(
	seed: string,
	isOccupied: (ip: string) => boolean,
	options?: {
		prefixes?: readonly (readonly [number, number])[];
		expectedRange?: 'unicast' | 'private';
	},
): ipaddr.IPv4 {
	const prefixes = options?.prefixes ?? VIRTUAL_IPV4_PREFIXES;
	const expectedRange = options?.expectedRange ?? 'unicast';
	for (let attempt = 0; attempt < 1024; attempt++) {
		const digest = createHash('sha256').update(`${seed}:${attempt}`).digest();
		const [p0, p1] =
			prefixes[(digest[0] ?? 0) % prefixes.length] ?? ([159, 65] as const);
		const ip = new ipaddr.IPv4([
			p0,
			p1,
			digest[1] ?? 0,
			2 + ((digest[2] ?? 0) % 250),
		]);
		const formatted = ip.toString();
		if (ip.range() === expectedRange && !isOccupied(formatted)) {
			return ip;
		}
	}
	throw Error(`Could not allocate virtual IPv4 for ${seed}`);
}

export interface HostRegistry {
	allocateVirtualIp(hostname: string): string;
	allocateFallbackIpv4(hostname: string): string;
	registerExternalHost(
		hostname: string,
		ipv4s: readonly string[],
		expiresAt: number,
		generation?: number,
	): void;
	revokeExternalHost(hostname: string, generation?: number): void;
	pruneExpiredExternalHosts(): void;
	hasActiveExternalHost(hostname: string): boolean;
	isWebIp(ip: string): boolean;
	isKnownHostIp(ip: string): boolean;
}

export function createHostRegistry(
	inferenceIp: string,
	nowMs: () => number,
): HostRegistry {
	const worldIps = new Set<string>();
	const virtualHostToIp = new Map<string, string>();
	const virtualIpToHost = new Map<string, string>();
	const externalIps = new Set<string>();
	const externalHostState = new Map<
		string,
		{ ips: Set<string>; expiresAt: number; generation: number }
	>();
	const ipToExternalHosts = new Map<string, Set<string>>();

	const isOccupied = (ip: string) =>
		ip === GATEWAY_LAN_IP ||
		ip === inferenceIp ||
		worldIps.has(ip) ||
		externalIps.has(ip);

	function removeExternalIpOwner(ip: string, hostname: string): void {
		const owners = ipToExternalHosts.get(ip);
		if (!owners) return;
		owners.delete(hostname);
		if (owners.size === 0) {
			ipToExternalHosts.delete(ip);
			externalIps.delete(ip);
		}
	}

	function revokeExternalHost(hostname: string, generation?: number): void {
		const normalized = hostname.toLowerCase();
		const state = externalHostState.get(normalized);
		if (!state) return;
		if (generation !== undefined && generation < state.generation) return;
		externalHostState.delete(normalized);
		for (const ip of state.ips) {
			removeExternalIpOwner(ip, normalized);
		}
	}

	function pruneExpiredExternalHosts(): void {
		const now = nowMs();
		for (const [host, state] of externalHostState) {
			if (state.expiresAt <= now) {
				revokeExternalHost(host);
			}
		}
	}

	function allocateVirtualIp(hostname: string): string {
		const normalized = hostname.trim().replace(/\.+$/, '').toLowerCase();
		const existing = virtualHostToIp.get(normalized);
		if (existing && !externalIps.has(existing)) return existing;
		if (existing) {
			virtualHostToIp.delete(normalized);
			virtualIpToHost.delete(existing);
			worldIps.delete(existing);
		}
		const ip = hashToVirtualIpv4(
			`world-host:${normalized}`,
			isOccupied,
			isPrivateHostname(normalized)
				? {
						prefixes: PRIVATE_VIRTUAL_IPV4_PREFIXES,
						expectedRange: 'private',
					}
				: undefined,
		).toString();
		worldIps.add(ip);
		virtualHostToIp.set(normalized, ip);
		virtualIpToHost.set(ip, normalized);
		return ip;
	}

	function allocateFallbackIpv4(hostname: string): string {
		const normalized = hostname.toLowerCase();
		const existing = externalHostState.get(normalized);
		if (existing && existing.expiresAt > nowMs() && existing.ips.size > 0) {
			const first = existing.ips.values().next().value;
			if (first) return first;
		}
		return hashToVirtualIpv4(
			`ext-v6-fallback:${normalized}`,
			isOccupied,
		).toString();
	}

	function registerExternalHost(
		hostname: string,
		ipv4s: readonly string[],
		expiresAt: number,
		generation = 0,
	): void {
		const normalized = hostname.toLowerCase();
		pruneExpiredExternalHosts();
		const prev = externalHostState.get(normalized);
		if (prev && generation < prev.generation) {
			return;
		}
		const nextIps = new Set(ipv4s);
		if (prev) {
			for (const oldIp of prev.ips) {
				if (!nextIps.has(oldIp)) {
					removeExternalIpOwner(oldIp, normalized);
				}
			}
			externalHostState.delete(normalized);
		} else if (externalHostState.size >= DNS_CACHE_MAX_ENTRIES) {
			const oldest = externalHostState.keys().next().value;
			if (oldest !== undefined) revokeExternalHost(oldest);
		}
		for (const ip of nextIps) {
			// If a real host resolves to an IP previously assigned to a virtual host,
			// evict the virtual host's mapping so it re-probes without aliasing.
			const collidingVirtual = virtualIpToHost.get(ip);
			if (collidingVirtual) {
				virtualIpToHost.delete(ip);
				virtualHostToIp.delete(collidingVirtual);
				worldIps.delete(ip);
			}
			externalIps.add(ip);
			let owners = ipToExternalHosts.get(ip);
			if (!owners) {
				owners = new Set<string>();
				ipToExternalHosts.set(ip, owners);
			}
			owners.add(normalized);
		}
		externalHostState.set(normalized, { ips: nextIps, expiresAt, generation });
	}

	function hasActiveExternalHost(hostname: string): boolean {
		const normalized = hostname.toLowerCase();
		const state = externalHostState.get(normalized);
		if (!state) return false;
		if (state.expiresAt <= nowMs()) {
			revokeExternalHost(normalized);
			return false;
		}
		return true;
	}

	return {
		allocateVirtualIp,
		allocateFallbackIpv4,
		registerExternalHost,
		revokeExternalHost,
		pruneExpiredExternalHosts,
		hasActiveExternalHost,
		isWebIp: (ip: string) => worldIps.has(ip) || externalIps.has(ip),
		isKnownHostIp: (ip: string) =>
			ip === GATEWAY_LAN_IP ||
			ip === inferenceIp ||
			worldIps.has(ip) ||
			externalIps.has(ip),
	};
}

export interface CachedExternalLookup {
	result: PublicHostLookupResult;
	expiresAt: number;
	generation: number;
	superseded: boolean;
}

export function createExternalDnsCache(
	resolveExternal: (hostname: string) => Promise<PublicHostLookupResult>,
	nowMs: () => number,
	onEvict: (hostname: string) => void,
) {
	let nextGeneration = 0;
	const cache = new Map<
		string,
		{
			generation: number;
			expiresAt: number;
			promise: Promise<CachedExternalLookup>;
		}
	>();
	return (hostname: string): Promise<CachedExternalLookup> => {
		const now = nowMs();
		const cached = cache.get(hostname);
		if (cached && cached.expiresAt > now) {
			return cached.promise;
		}
		if (cached) {
			cache.delete(hostname);
		}
		if (cache.size >= DNS_CACHE_MAX_ENTRIES) {
			const oldest = cache.keys().next().value;
			if (oldest !== undefined) {
				cache.delete(oldest);
				onEvict(oldest);
			}
		}
		const generation = ++nextGeneration;
		const entry = {
			generation,
			expiresAt: now + MAX_DNS_TTL_SECONDS * 1000,
			promise: Promise.resolve({
				result: {
					status: 'error',
					ipv4: [],
					ipv6: [],
					ttlSeconds: MAX_DNS_TTL_SECONDS,
				},
				expiresAt: now,
				generation,
				superseded: true,
			} as CachedExternalLookup),
		};
		const promise = resolveExternal(hostname).then((result) => {
			const current = cache.get(hostname);
			const superseded = current !== entry;
			const expiresAt = nowMs() + result.ttlSeconds * 1000;
			if (!superseded) {
				if (result.status === 'error') {
					cache.delete(hostname);
				} else {
					entry.expiresAt = expiresAt;
				}
			}
			return { result, expiresAt, generation, superseded };
		});
		entry.promise = promise;
		cache.set(hostname, entry);
		return promise;
	};
}
