import { STATUS_CODES } from 'node:http';
import type { VMOptions } from '@earendil-works/gondolin';
import type { RenderedPage } from '../world/schema.ts';

// Signal Gondolin's HTTP bridge to close the guest TCP connection cleanly
// without emitting a synthetic HTTP 403 response or touching host DNS/network.
const GUEST_CLOSED_MARKER = Symbol.for('gondolin.net.guestClosed');

function unreachable(): Error {
	const error = new Error('unreachable') as Error & Record<symbol, boolean>;
	error.name = 'GuestClosedError';
	error[GUEST_CLOSED_MARKER] = true;
	return error;
}

function normalizedPort(url: URL): string {
	if (url.port) return url.port;
	return url.protocol === 'https:' ? '443' : '80';
}

export function gateway(
	town: {
		get(url: URL): Promise<RenderedPage | undefined>;
		hasHost(hostname: string): boolean;
		now(): Date;
	},
	inference: {
		url: string;
		ip: string;
		handler: (request: Request) => Promise<Response>;
	},
): VMOptions {
	const inferenceUrl = new URL(inference.url);
	const inferenceHost = inferenceUrl.hostname.toLowerCase();
	const inferencePort = normalizedPort(inferenceUrl);

	function isInferenceTarget(url: URL): boolean {
		const host = url.hostname.toLowerCase();
		return (
			url.protocol === 'http:' &&
			normalizedPort(url) === inferencePort &&
			(host === inferenceHost || host === inference.ip)
		);
	}

	return {
		dns: {
			mode: 'synthetic',
			syntheticHostMapping: 'per-host',
		},
		allowWebSockets: false,
		maxHttpBodyBytes: 2 ** 21,
		httpHooks: {
			isIpAllowed: () => false,
			onRequest: async (request) => {
				const url = new URL(request.url);
				if (isInferenceTarget(url)) {
					return inference.handler(request);
				}
				if (!town.hasHost(url.hostname)) throw unreachable();
				if (request.method !== 'GET') {
					return new Response('Method Not Allowed', {
						status: 405,
						statusText: STATUS_CODES[405],
						headers: {
							allow: 'GET',
							date: town.now().toUTCString(),
						},
					});
				}
				try {
					const page = await town.get(url);
					if (!page) throw unreachable();
					return new Response(page.body, {
						status: page.status,
						statusText: STATUS_CODES[page.status],
						headers: {
							date: town.now().toUTCString(),
							'content-type': page.contentType,
						},
					});
				} catch (error) {
					if (
						error instanceof Error &&
						(error as Error & Record<symbol, unknown>)[GUEST_CLOSED_MARKER] ===
							true
					)
						throw error;
					return new Response('Service Unavailable', {
						status: 503,
						statusText: STATUS_CODES[503],
						headers: {
							date: town.now().toUTCString(),
						},
					});
				}
			},
		},
	};
}
