import { createHash } from 'node:crypto';
import type { VM } from '@earendil-works/gondolin';
import DNS from 'dns2';
import ipaddr from 'ipaddr.js';

const { Packet } = DNS;

export const GATEWAY_LAN_IP = '192.168.127.1';

interface GondolinUdpMessage {
	dstIP: string;
	dstPort: number;
	srcIP: string;
	srcPort: number;
	payload: Buffer;
}

interface GondolinNetworkBackend {
	handleSyntheticDns?: (message: GondolinUdpMessage) => void;
	stack?: {
		handleUdpResponse?: (message: {
			data: Buffer;
			srcIP: string;
			srcPort: number;
			dstIP: string;
			dstPort: number;
		}) => void;
	} | null;
	flush?: () => void;
}

function isLocalhostName(name: string): boolean {
	return name === 'localhost' || name.endsWith('.localhost');
}

function registrableZone(hostname: string): string | null {
	const parts = hostname.toLowerCase().split('.').filter(Boolean);
	if (parts.length < 2) return null;
	return parts.slice(-2).join('.');
}

function hashToUnicastIpv4(
	seed: string,
	usedIps: ReadonlySet<string>,
	fixedLastOctet?: number,
): ipaddr.IPv4 {
	for (let attempt = 0; attempt < 1024; attempt++) {
		const digest = createHash('sha256').update(`${seed}:${attempt}`).digest();
		const octets = [
			digest[0] ?? 0,
			digest[1] ?? 0,
			digest[2] ?? 0,
			fixedLastOctet ?? 2 + ((digest[3] ?? 0) % 248),
		];
		const ip = new ipaddr.IPv4(octets);
		if (ip.range() === 'unicast' && !usedIps.has(ip.toString())) {
			return ip;
		}
	}
	throw Error(`Could not allocate unicast IPv4 for ${seed}`);
}

export interface WorldDns {
	readonly nameservers: readonly string[];
	readonly inferenceIp: string;
	handlePacket(payload: Buffer): Buffer | null;
	attach(vm: VM): void;
}

export function createWorldDns(
	town: {
		hasHost(hostname: string): boolean;
		listHosts(): string[];
	},
	inferenceUrl: string,
): WorldDns {
	const inferenceHost = new URL(inferenceUrl).hostname.toLowerCase();
	const inferenceIsIp = ipaddr.isValid(inferenceHost);
	const inferenceIp = inferenceIsIp ? inferenceHost : GATEWAY_LAN_IP;
	const nameservers: readonly string[] = [GATEWAY_LAN_IP];

	const usedIps = new Set<string>([GATEWAY_LAN_IP, inferenceIp]);

	const hostToIp = new Map<string, string>();

	function allocateIp(hostname: string): string {
		const normalized = hostname.toLowerCase();
		const existing = hostToIp.get(normalized);
		if (existing) return existing;

		const ip = hashToUnicastIpv4(
			`world-host:${normalized}`,
			usedIps,
		).toString();
		usedIps.add(ip);
		hostToIp.set(normalized, ip);
		return ip;
	}

	function isKnownWorldZone(hostname: string): boolean {
		const targetZone = registrableZone(hostname);
		if (!targetZone) return false;
		if (!inferenceIsIp && registrableZone(inferenceHost) === targetZone) {
			return true;
		}
		for (const known of town.listHosts()) {
			if (registrableZone(known) === targetZone) return true;
		}
		return false;
	}

	function handlePacket(payload: Buffer): Buffer | null {
		let request: DNS.Packet;
		try {
			request = Packet.parse(payload);
		} catch {
			return null;
		}
		if (request.header.qr !== 0) return null;
		const question = request.questions[0];
		if (!question) return null;

		const name = question.name.replace(/\.$/, '').toLowerCase();
		const respond = (rcode: number, address?: string) => {
			const response =
				rcode === Packet.RCODE.NOERROR
					? Packet.createResponseFromRequest(request)
					: Packet.createErrorResponseFromRequest(request, rcode);
			response.header.ra = 1;
			if (address) {
				response.answers.push(
					Packet.createResourceFromQuestion(question, {
						ttl: 300,
						address,
					}),
				);
			}
			return response.toBuffer();
		};

		if (!name || question.class !== Packet.CLASS.IN) {
			return respond(Packet.RCODE.NOERROR);
		}

		if (isLocalhostName(name)) {
			if (question.type === Packet.TYPE.A) {
				return respond(Packet.RCODE.NOERROR, '127.0.0.1');
			}
			if (question.type === Packet.TYPE.AAAA) {
				return respond(Packet.RCODE.NOERROR, '::1');
			}
			return respond(Packet.RCODE.NOERROR);
		}

		if (!inferenceIsIp && name === inferenceHost) {
			if (question.type === Packet.TYPE.A) {
				return respond(Packet.RCODE.NOERROR, inferenceIp);
			}
			return respond(Packet.RCODE.NOERROR);
		}

		if (town.hasHost(name)) {
			if (question.type === Packet.TYPE.A) {
				return respond(Packet.RCODE.NOERROR, allocateIp(name));
			}
			return respond(Packet.RCODE.NOERROR);
		}

		return respond(
			isKnownWorldZone(name) ? Packet.RCODE.NXDOMAIN : Packet.RCODE.SERVFAIL,
		);
	}

	function attach(vm: VM): void {
		const server = (
			vm as unknown as { server?: { network?: GondolinNetworkBackend } }
		).server;
		const network = server?.network;
		if (!network || typeof network.handleSyntheticDns !== 'function') {
			throw Error(
				'Could not attach world DNS responder: Gondolin network backend unavailable.',
			);
		}

		network.handleSyntheticDns = (message: GondolinUdpMessage) => {
			const response = handlePacket(message.payload);
			if (!response) return;
			network.stack?.handleUdpResponse?.({
				data: response,
				srcIP: message.srcIP,
				srcPort: message.srcPort,
				dstIP: message.dstIP,
				dstPort: message.dstPort,
			});
			network.flush?.();
		};
	}

	return {
		nameservers,
		inferenceIp,
		handlePacket,
		attach,
	};
}
