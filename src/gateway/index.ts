import { STATUS_CODES } from 'node:http';
import type { VMOptions } from '@earendil-works/gondolin';
import type { RenderedPage } from '../world/schema.ts';
import { api, denied } from './inference.ts';

const apiHost = new URL(api).hostname;

// Signal Gondolin's HTTP bridge to close the guest TCP connection cleanly
// without emitting a synthetic HTTP 403 response or touching host DNS/network.
const GUEST_CLOSED_MARKER = Symbol.for('gondolin.net.guestClosed');

function unreachable(): Error {
	const error = new Error('unreachable') as Error & Record<symbol, boolean>;
	error.name = 'GuestClosedError';
	error[GUEST_CLOSED_MARKER] = true;
	return error;
}

export function gateway(
	town: {
		get(url: URL): Promise<RenderedPage | undefined>;
		hasHost(hostname: string): boolean;
		now(): Date;
	},
	infer: (request: Request) => Promise<Response>,
): VMOptions {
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
				if (request.method === 'POST' && request.url === `${api}/responses`)
					return infer(request);
				const url = new URL(request.url);
				if (url.hostname === apiHost) return denied();
				if (!town.hasHost(url.hostname)) throw unreachable();
				if (request.method !== 'GET') return denied();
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
					return new Response('Unavailable', {
						status: 503,
						statusText: STATUS_CODES[503],
					});
				}
			},
		},
	};
}
