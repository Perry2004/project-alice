import { createHash } from 'node:crypto';
import type { SecureContext } from 'node:tls';
import type { VM } from '@earendil-works/gondolin';
import DNS from 'dns2';
import ipaddr from 'ipaddr.js';
import { getDomain } from 'tldts';
import { matchesAnyDomain } from '../world/bundle.ts';
import type { WorldRouting } from '../world/schema.ts';
import { type PublicHostStatus, resolvePublicHost } from './fetch.ts';
import type { WorldTls } from './tls.ts';

const { Packet } = DNS;

export const GATEWAY_LAN_IP = '192.168.127.1';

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
	createTlsContext?: (servername: string) => Promise<SecureContext>;
	stack?: GondolinNetworkStack | null;
	flush?: () => void;
}

function isLocalhostName(name: string): boolean {
	return name === 'localhost' || name.endsWith('.localhost');
}

const registrableZone = (hostname: string): string | null =>
	getDomain(hostname, { allowPrivateDomains: true, validHosts: ['home.arpa'] });

function hashToUnicastIpv4(
	seed: string,
	usedIps: ReadonlySet<string>,
): ipaddr.IPv4 {
	for (let attempt = 0; attempt < 1024; attempt++) {
		const digest = createHash('sha256').update(`${seed}:${attempt}`).digest();
		const ip = new ipaddr.IPv4([
			digest[0] ?? 0,
			digest[1] ?? 0,
			digest[2] ?? 0,
			2 + ((digest[3] ?? 0) % 248),
		]);
		if (ip.range() === 'unicast' && !usedIps.has(ip.toString())) {
			return ip;
		}
	}
	throw Error(`Could not allocate unicast IPv4 for ${seed}`);
}

export interface WorldDns {
	readonly nameservers: readonly string[];
	readonly inferenceIp: string;
	handlePacket(payload: Buffer): Promise<Buffer | null>;
	attach(vm: VM): void;
}

function attachNetworkHooks(
	vm: VM,
	deps: {
		handlePacket: (payload: Buffer) => Promise<Buffer | null>;
		isKnownHostIp: (ip: string) => boolean;
		town: {
			hasHost(hostname: string): boolean;
			listHosts(): string[];
		};
		hostToIp: Map<string, string>;
		ipToHost: Map<string, string>;
		worldIps: Set<string>;
		externalIps: Set<string>;
		inferenceIp: string;
		inferencePort: number;
		tls?: Pick<WorldTls, 'createSecureContext'>;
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
	if (stack && typeof stack.handleICMP === 'function') {
		const origHandleIcmp = stack.handleICMP.bind(stack);
		stack.handleICMP = (data: Buffer, srcIP: Buffer, dstIP: Buffer) => {
			if (deps.isKnownHostIp(dstIP.join('.'))) {
				origHandleIcmp(data, srcIP, dstIP);
			}
		};
	}

	if (deps.tls) {
		const tls = deps.tls;
		network.createTlsContext = (servername: string) => {
			const raw = servername.trim().toLowerCase();
			const certHost =
				deps.town.hasHost(raw) || deps.hostToIp.has(raw)
					? raw
					: (deps.ipToHost.get(raw) ?? deps.town.listHosts()[0] ?? 'localhost');
			return tls.createSecureContext(certHost);
		};
	}

	if (typeof network.handleTcpConnect === 'function') {
		const origHandleTcpConnect = network.handleTcpConnect.bind(network);
		network.handleTcpConnect = (message: GondolinTcpConnectMessage) => {
			const isWebIp =
				deps.worldIps.has(message.dstIP) || deps.externalIps.has(message.dstIP);
			const allowed =
				(message.dstIP === deps.inferenceIp &&
					message.dstPort === deps.inferencePort) ||
				(isWebIp &&
					(message.dstPort === 80 ||
						(deps.tls !== undefined && message.dstPort === 443)));
			if (allowed) return origHandleTcpConnect(message);

			const currentStack = network.stack;
			if (deps.isKnownHostIp(message.dstIP)) {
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

export function createWorldDns(
	town: {
		hasHost(hostname: string): boolean;
		listHosts(): string[];
		routing: WorldRouting;
	},
	inferenceUrl: string,
	tls?: Pick<WorldTls, 'createSecureContext'>,
): WorldDns {
	const parsedInference = new URL(inferenceUrl);
	const inferenceHost = parsedInference.hostname.toLowerCase();
	const inferencePort = Number(
		parsedInference.port || (parsedInference.protocol === 'https:' ? 443 : 80),
	);
	const inferenceIsIp = ipaddr.isValid(inferenceHost);
	const inferenceIp = inferenceIsIp ? inferenceHost : GATEWAY_LAN_IP;
	const nameservers: readonly string[] = [GATEWAY_LAN_IP];
	const usedIps = new Set<string>([GATEWAY_LAN_IP, inferenceIp]);
	const worldIps = new Set<string>();
	const externalIps = new Set<string>();
	const hostToIp = new Map<string, string>();
	const ipToHost = new Map<string, string>();
	const externalDnsCache = new Map<string, Promise<PublicHostStatus>>();

	function allocateIp(hostname: string, external: boolean): string {
		const normalized = hostname.toLowerCase();
		const existing = hostToIp.get(normalized);
		if (existing) return existing;
		const ip = hashToUnicastIpv4(
			`${external ? 'ext' : 'world'}-host:${normalized}`,
			usedIps,
		).toString();
		usedIps.add(ip);
		(external ? externalIps : worldIps).add(ip);
		hostToIp.set(normalized, ip);
		ipToHost.set(ip, normalized);
		return ip;
	}

	function isKnownHostIp(ip: string): boolean {
		return (
			ip === GATEWAY_LAN_IP ||
			ip === inferenceIp ||
			worldIps.has(ip) ||
			externalIps.has(ip)
		);
	}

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

	function lookupExternalHost(hostname: string): Promise<PublicHostStatus> {
		let pending = externalDnsCache.get(hostname);
		if (!pending) {
			pending = resolvePublicHost(hostname).then((status) => {
				if (status === 'error') externalDnsCache.delete(hostname);
				return status;
			});
			externalDnsCache.set(hostname, pending);
		}
		return pending;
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

		const respond = (rcode: number, address?: string) => {
			const response =
				rcode === Packet.RCODE.NOERROR
					? Packet.createResponseFromRequest(request)
					: Packet.createErrorResponseFromRequest(request, rcode);
			response.header.ra = 1;
			if (address) {
				response.answers.push(
					Packet.createResourceFromQuestion(question, { ttl: 300, address }),
				);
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
					? '127.0.0.1'
					: question.type === Packet.TYPE.AAAA
						? '::1'
						: undefined;
			return respond(Packet.RCODE.NOERROR, ip);
		}

		if (!inferenceIsIp && name === inferenceHost) {
			return respond(
				Packet.RCODE.NOERROR,
				question.type === Packet.TYPE.A ? inferenceIp : undefined,
			);
		}

		if (town.hasHost(name)) {
			return respond(
				Packet.RCODE.NOERROR,
				question.type === Packet.TYPE.A ? allocateIp(name, false) : undefined,
			);
		}

		if (town.routing.external === 'unreachable' && isKnownWorldZone(name)) {
			return respond(Packet.RCODE.NXDOMAIN);
		}

		if (
			town.routing.external === 'unreachable' ||
			matchesAnyDomain(name, town.routing.block)
		) {
			return respond(Packet.RCODE.SERVFAIL);
		}

		const status = await lookupExternalHost(name);
		if (status === 'ok') {
			return respond(
				Packet.RCODE.NOERROR,
				question.type === Packet.TYPE.A ? allocateIp(name, true) : undefined,
			);
		}
		return respond(
			status === 'not_found' ? Packet.RCODE.NXDOMAIN : Packet.RCODE.SERVFAIL,
		);
	}

	return {
		nameservers,
		inferenceIp,
		handlePacket,
		attach(vm: VM) {
			attachNetworkHooks(vm, {
				handlePacket,
				isKnownHostIp,
				town,
				hostToIp,
				ipToHost,
				worldIps,
				externalIps,
				inferenceIp,
				inferencePort,
				tls,
			});
		},
	};
}
