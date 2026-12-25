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

function isGuestClosedError(error: unknown): boolean {
	return (
		error instanceof Error &&
		(error as Error & Record<symbol, unknown>)[GUEST_CLOSED_MARKER] === true
	);
}

function normalizedPort(url: URL): string {
	return url.port || (url.protocol === 'https:' ? '443' : '80');
}

function httpResponse(
	status: number,
	body: string,
	now: Date,
	headers?: Record<string, string>,
): Response {
	return new Response(body, {
		status,
		statusText: STATUS_CODES[status],
		headers: { date: now.toUTCString(), ...headers },
	});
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

	const isInferenceTarget = (url: URL) =>
		url.protocol === 'http:' &&
		normalizedPort(url) === inferencePort &&
		(url.hostname.toLowerCase() === inferenceHost ||
			url.hostname.toLowerCase() === inference.ip);

	return {
		dns: { mode: 'synthetic', syntheticHostMapping: 'per-host' },
		allowWebSockets: false,
		maxHttpBodyBytes: 2 ** 21,
		httpHooks: {
			isIpAllowed: () => false,
			onRequest: async (request) => {
				const url = new URL(request.url);
				if (isInferenceTarget(url)) return inference.handler(request);
				if (!town.hasHost(url.hostname)) throw unreachable();
				if (request.method !== 'GET') {
					return httpResponse(405, 'Method Not Allowed', town.now(), {
						allow: 'GET',
					});
				}
				try {
					const page = await town.get(url);
					if (!page) throw unreachable();
					return httpResponse(page.status, page.body, town.now(), {
						'content-type': page.contentType,
					});
				} catch (error) {
					if (isGuestClosedError(error)) throw error;
					return httpResponse(503, 'Service Unavailable', town.now());
				}
			},
		},
	};
}
