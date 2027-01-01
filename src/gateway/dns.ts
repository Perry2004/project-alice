import type { SecureContext } from 'node:tls';
import type { VM } from '@earendil-works/gondolin';
import DNS from 'dns2';
import ipaddr from 'ipaddr.js';
import { getDomain } from 'tldts';
import { matchesAnyDomain } from '../world/bundle.ts';
import type { WorldRouting } from '../world/schema.ts';
import {
	createExternalDnsCache,
	createHostRegistry,
	GATEWAY_LAN_IP,
	type HostRegistry,
} from './dnsRegistry.ts';
import {
	MAX_DNS_TTL_SECONDS,
	type PublicHostLookupResult,
	resolvePublicHostRecords,
} from './fetch.ts';
import { SEARCH_HOST } from './search.ts';
import type { WorldTls } from './tls.ts';

export { GATEWAY_LAN_IP } from './dnsRegistry.ts';

export const DEFAULT_GUEST_NAMESERVERS: readonly string[] = [
	'1.1.1.1',
	'8.8.8.8',
];

const { Packet } = DNS;

interface GondolinUdpMessage {
	dstIP: string;
	dstPort: number;
	srcIP: string;
	srcPort: number;
	payload: Buffer;
}

interface GondolinTcpConnectMessage {
	key: string;
	dstIP: string;
	dstPort: number;
	srcIP: string;
	srcPort: number;
}

interface GondolinNatSession {
	srcIP: Buffer;
	srcPort: number;
	dstIP: Buffer;
	dstPort: number;
	myAck: number;
}

interface GondolinNetworkStack {
	dnsServers?: string[];
	natTable?: Map<string, GondolinNatSession>;
	handleUdpResponse?: (message: {
		data: Buffer;
		srcIP: string;
		srcPort: number;
		dstIP: string;
		dstPort: number;
	}) => void;
	handleICMP?: (data: Buffer, srcIP: Buffer, dstIP: Buffer) => void;
	handleTcpError?: (message: { key: string }) => void;
	sendTCP?: (
		srcIP: Buffer,
		srcPort: number,
		dstIP: Buffer,
		dstPort: number,
		seq: number,
		ack: number,
		flags: number,
	) => void;
}

interface GondolinNetworkBackend {
	handleSyntheticDns?: (message: GondolinUdpMessage) => void;
	handleTcpConnect?: (message: GondolinTcpConnectMessage) => unknown;
	getTlsContextAsync?: (servername: string) => Promise<SecureContext>;
	createTlsContext?: (servername: string) => Promise<SecureContext>;
	tlsContexts?: Map<string, unknown>;
	tlsContextPromises?: Map<string, unknown>;
	stack?: GondolinNetworkStack | null;
	flush?: () => void;
}

function isLocalhostName(name: string): boolean {
	return name === 'localhost' || name.endsWith('.localhost');
}

const registrableZone = (hostname: string): string | null =>
	getDomain(hostname, { allowPrivateDomains: true, validHosts: ['home.arpa'] });

export interface WorldDns {
	readonly nameservers: readonly string[];
	readonly inferenceIp: string;
	handlePacket(payload: Buffer): Promise<Buffer | null>;
	attach(vm: VM): void;
	withTlsTransition<T>(vm: VM, fn: () => Promise<T>): Promise<T>;
}

export interface WorldDnsOptions {
	lookupExternal?: (hostname: string) => Promise<PublicHostLookupResult>;
	nowMs?: () => number;
}

function attachNetworkHooks(
	vm: VM,
	deps: {
		handlePacket: (payload: Buffer) => Promise<Buffer | null>;
		registry: HostRegistry;
		town: {
			hasHost(hostname: string): boolean;
			hasSearchStubHost?(hostname: string): boolean;
			routing: WorldRouting;
		};
		inferenceIp: string;
		inferencePort: number;
		nameservers: readonly string[];
		tls?: Pick<WorldTls, 'createSecureContext'>;
		hasTlsGate: () => boolean;
		awaitTlsGate: () => Promise<void>;
		trackTlsMint: (p: Promise<SecureContext>) => Promise<SecureContext>;
	},
): void {
	const network = (
		vm as unknown as { server?: { network?: GondolinNetworkBackend } }
	).server?.network;
	if (!network || typeof network.handleSyntheticDns !== 'function') {
		throw Error(
			'Could not attach world DNS responder: Gondolin network backend unavailable.',
		);
	}

	network.handleSyntheticDns = (message: GondolinUdpMessage) => {
		void deps
			.handlePacket(message.payload)
			.then((response) => {
				if (!response) return;
				network.stack?.handleUdpResponse?.({
					data: response,
					srcIP: message.srcIP,
					srcPort: message.srcPort,
					dstIP: message.dstIP,
					dstPort: message.dstPort,
				});
				network.flush?.();
			})
			.catch(() => {
				// Ignore malformed or cancelled DNS lookup
			});
	};

	const stack = network.stack;
	if (stack) {
		stack.dnsServers = [...deps.nameservers];
	}
	if (stack && typeof stack.handleICMP === 'function') {
		const origHandleIcmp = stack.handleICMP.bind(stack);
		stack.handleICMP = (data: Buffer, srcIP: Buffer, dstIP: Buffer) => {
			deps.registry.pruneExpiredExternalHosts();
			if (deps.registry.isKnownHostIp(dstIP.join('.'))) {
				origHandleIcmp(data, srcIP, dstIP);
			}
		};
	}

	if (deps.tls) {
		const tls = deps.tls;
		const validateTlsSni = (servername: string): string => {
			const raw = servername.trim().toLowerCase();
			if (!raw || ipaddr.isValid(raw)) {
				throw Error(`Missing or invalid TLS SNI: "${raw}"`);
			}
			deps.registry.pruneExpiredExternalHosts();
			if (deps.town.hasHost(raw)) return raw;
			if (
				!matchesAnyDomain(raw, deps.town.routing.block) &&
				(deps.registry.hasActiveExternalHost(raw) ||
					(deps.town.routing.external !== 'unreachable' &&
						Boolean(deps.town.hasSearchStubHost?.(raw))))
			) {
				return raw;
			}
			network.tlsContexts?.delete(raw);
			throw Error(`Blocked or unknown TLS host: ${raw}`);
		};

		if (typeof network.getTlsContextAsync === 'function') {
			const origGetTlsContextAsync = network.getTlsContextAsync.bind(network);
			network.getTlsContextAsync = async (servername: string) => {
				if (deps.hasTlsGate()) {
					await deps.awaitTlsGate();
				}
				const raw = validateTlsSni(servername);
				return origGetTlsContextAsync(raw);
			};
		}

		network.createTlsContext = async (servername: string) => {
			if (deps.hasTlsGate()) {
				await deps.awaitTlsGate();
			}
			const raw = validateTlsSni(servername);
			return deps.trackTlsMint(tls.createSecureContext(raw));
		};
	}

	if (typeof network.handleTcpConnect === 'function') {
		const origHandleTcpConnect = network.handleTcpConnect.bind(network);
		network.handleTcpConnect = (message: GondolinTcpConnectMessage) => {
			deps.registry.pruneExpiredExternalHosts();
			const allowed =
				(message.dstIP === deps.inferenceIp &&
					message.dstPort === deps.inferencePort) ||
				(deps.town.routing.search !== false &&
					message.dstIP === GATEWAY_LAN_IP &&
					message.dstPort === 80) ||
				(deps.registry.isWebIp(message.dstIP) &&
					(message.dstPort === 80 ||
						(deps.tls !== undefined && message.dstPort === 443)));
			if (allowed) return origHandleTcpConnect(message);

			const currentStack = network.stack;
			if (deps.registry.isKnownHostIp(message.dstIP)) {
				const session = currentStack?.natTable?.get(message.key);
				if (session && typeof currentStack?.sendTCP === 'function') {
					currentStack.sendTCP(
						session.srcIP,
						session.srcPort,
						session.dstIP,
						session.dstPort,
						0,
						session.myAck,
						0x14, // RST | ACK (RFC 793 SYN-SENT reset)
					);
					currentStack.natTable?.delete(message.key);
				} else {
					currentStack?.handleTcpError?.({ key: message.key });
				}
				network.flush?.();
			} else {
				currentStack?.natTable?.delete(message.key);
			}
			return { allowRawTcp: false };
		};
	}
}

function createTlsTransitionController() {
	const inFlightTls = new Set<Promise<SecureContext>>();
	let tlsGate: Promise<void> | null = null;

	function hasTlsGate(): boolean {
		return tlsGate !== null;
	}

	async function awaitTlsGate(): Promise<void> {
		while (tlsGate !== null) {
			await tlsGate;
		}
	}

	function trackTlsMint(
		promise: Promise<SecureContext>,
	): Promise<SecureContext> {
		inFlightTls.add(promise);
		const cleanup = () => {
			inFlightTls.delete(promise);
		};
		promise.then(cleanup, cleanup);
		return promise;
	}

	async function withTlsTransition<T>(
		vm: VM,
		fn: () => Promise<T>,
	): Promise<T> {
		while (tlsGate !== null) {
			await tlsGate;
		}
		const network = (
			vm as unknown as { server?: { network?: GondolinNetworkBackend } }
		).server?.network;
		const preInFlight = [...inFlightTls];
		const preNetworkPromises = network?.tlsContextPromises
			? [...network.tlsContextPromises.values()]
			: [];
		let release!: () => void;
		tlsGate = new Promise<void>((resolve) => {
			release = resolve;
		});
		try {
			if (preInFlight.length > 0) {
				await Promise.allSettled(preInFlight);
			}
			if (preNetworkPromises.length > 0) {
				await Promise.allSettled(preNetworkPromises);
			}
			network?.tlsContexts?.clear();
			const result = await fn();
			network?.tlsContexts?.clear();
			return result;
		} finally {
			tlsGate = null;
			release();
		}
	}

	return { hasTlsGate, awaitTlsGate, trackTlsMint, withTlsTransition };
}

export function createWorldDns(
	town: {
		hasHost(hostname: string): boolean;
		hasSearchStubHost?(hostname: string): boolean;
		listHosts(): string[];
		routing: WorldRouting;
	},
	inferenceUrl: string,
	tls?: Pick<WorldTls, 'createSecureContext'>,
	options?: WorldDnsOptions,
): WorldDns {
	const parsedInference = new URL(inferenceUrl);
	const inferenceHost = parsedInference.hostname.toLowerCase();
	const inferencePort = Number(
		parsedInference.port || (parsedInference.protocol === 'https:' ? 443 : 80),
	);
	const inferenceIsIp = ipaddr.isValid(inferenceHost);
	const inferenceIp = inferenceIsIp ? inferenceHost : GATEWAY_LAN_IP;
	const nameservers: readonly string[] = DEFAULT_GUEST_NAMESERVERS;
	const nowMs = options?.nowMs ?? (() => Date.now());
	const resolveExternal =
		options?.lookupExternal ?? ((host) => resolvePublicHostRecords(host));
	const registry = createHostRegistry(inferenceIp, nowMs);
	const lookupExternalHost = createExternalDnsCache(
		resolveExternal,
		nowMs,
		(evicted) => registry.revokeExternalHost(evicted),
	);
	const { hasTlsGate, awaitTlsGate, trackTlsMint, withTlsTransition } =
		createTlsTransitionController();

	function isKnownWorldZone(hostname: string): boolean {
		const targetZone = registrableZone(hostname);
		if (!targetZone) return false;
		if (!inferenceIsIp && registrableZone(inferenceHost) === targetZone) {
			return true;
		}
		return town
			.listHosts()
			.some((host) => registrableZone(host) === targetZone);
	}

	async function handlePacket(payload: Buffer): Promise<Buffer | null> {
		let request: DNS.Packet;
		try {
			request = Packet.parse(payload);
		} catch {
			return null;
		}
		const question = request.header.qr === 0 ? request.questions[0] : undefined;
		if (!question) return null;

		const respond = (
			rcode: number,
			addresses?: readonly string[],
			ttl = MAX_DNS_TTL_SECONDS,
		) => {
			const response =
				rcode === Packet.RCODE.NOERROR
					? Packet.createResponseFromRequest(request)
					: Packet.createErrorResponseFromRequest(request, rcode);
			response.header.ra = 1;
			if (addresses) {
				for (const address of addresses) {
					response.answers.push(
						Packet.createResourceFromQuestion(question, { ttl, address }),
					);
				}
			}
			return response.toBuffer();
		};

		const name = question.name.replace(/\.$/, '').toLowerCase();
		if (!name || question.class !== Packet.CLASS.IN) {
			return respond(Packet.RCODE.NOERROR);
		}

		if (isLocalhostName(name)) {
			const ip =
				question.type === Packet.TYPE.A
					? ['127.0.0.1']
					: question.type === Packet.TYPE.AAAA
						? ['::1']
						: undefined;
			return respond(Packet.RCODE.NOERROR, ip);
		}

		if (!inferenceIsIp && name === inferenceHost) {
			return respond(
				Packet.RCODE.NOERROR,
				question.type === Packet.TYPE.A ? [inferenceIp] : undefined,
			);
		}

		if (name === SEARCH_HOST) {
			if (town.routing.search === false) {
				return respond(Packet.RCODE.NXDOMAIN);
			}
			return respond(
				Packet.RCODE.NOERROR,
				question.type === Packet.TYPE.A ? [GATEWAY_LAN_IP] : undefined,
			);
		}

		if (town.hasHost(name)) {
			return respond(
				Packet.RCODE.NOERROR,
				question.type === Packet.TYPE.A
					? [registry.allocateVirtualIp(name)]
					: undefined,
			);
		}

		if (town.routing.external === 'unreachable' && isKnownWorldZone(name)) {
			return respond(Packet.RCODE.NXDOMAIN);
		}

		if (
			town.routing.external === 'unreachable' ||
			matchesAnyDomain(name, town.routing.block)
		) {
			registry.revokeExternalHost(name);
			return respond(Packet.RCODE.SERVFAIL);
		}

		const {
			result: lookup,
			expiresAt,
			generation,
			superseded,
		} = await lookupExternalHost(name);
		if (lookup.status === 'ok') {
			// Gondolin's VM network stack is IPv4-only: serve real A records for
			// dual-stack/IPv4 hosts, or a reachable fallback IPv4 for IPv6-only hosts,
			// and return NODATA for AAAA so the guest never gets an unreachable IPv6.
			const reachableIpv4 =
				lookup.ipv4.length > 0
					? lookup.ipv4
					: lookup.ipv6.length > 0
						? [registry.allocateFallbackIpv4(name)]
						: [];
			if (!superseded) {
				registry.registerExternalHost(
					name,
					reachableIpv4,
					expiresAt,
					generation,
				);
			}
			const remainingTtl = Math.max(1, Math.ceil((expiresAt - nowMs()) / 1000));
			return respond(
				Packet.RCODE.NOERROR,
				question.type === Packet.TYPE.A ? reachableIpv4 : undefined,
				remainingTtl,
			);
		}
		if (!superseded) {
			registry.revokeExternalHost(name, generation);
		}
		if (lookup.status === 'not_found' && town.hasSearchStubHost?.(name)) {
			return respond(
				Packet.RCODE.NOERROR,
				question.type === Packet.TYPE.A
					? [registry.allocateVirtualIp(name)]
					: undefined,
			);
		}
		return respond(
			lookup.status === 'not_found'
				? Packet.RCODE.NXDOMAIN
				: Packet.RCODE.SERVFAIL,
		);
	}

	return {
		nameservers,
		inferenceIp,
		handlePacket,
		attach(vm: VM) {
			attachNetworkHooks(vm, {
				handlePacket,
				registry,
				town,
				inferenceIp,
				inferencePort,
				nameservers,
				tls,
				hasTlsGate,
				awaitTlsGate,
				trackTlsMint,
			});
		},
		withTlsTransition,
	};
}
