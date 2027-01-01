import { STATUS_CODES } from 'node:http';
import type { VMOptions } from '@earendil-works/gondolin';
import { createLogger, sanitizeLogUrl } from '../logger.ts';
import type { PublicSearchResponse } from '../world/runtime/search.ts';
import type { WorldRouting } from '../world/schema.ts';
import { GATEWAY_LAN_IP } from './dnsRegistry.ts';
import { handleSearchGatewayRequest, SEARCH_HOST } from './search.ts';

const log = createLogger('gateway');

// Signal Gondolin's HTTP bridge to close the guest TCP connection cleanly
// without emitting a synthetic HTTP 403 response or touching host DNS/network.
const GUEST_CLOSED_MARKER = Symbol.for('gondolin.net.guestClosed');
const ALLOWED_METHODS = new Set([
	'GET',
	'HEAD',
	'POST',
	'PUT',
	'PATCH',
	'DELETE',
]);
const MAX_REQUEST_BODY_CHARS = 256 * 1024;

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

const BODYLESS_STATUSES = new Set([204, 205, 304]);

function bodyByteLength(body: string | Uint8Array): number {
	return typeof body === 'string' ? Buffer.byteLength(body) : body.byteLength;
}

function httpResponse(
	status: number,
	body: string | Uint8Array,
	now: Date,
	headers?: Record<string, string>,
	method?: string,
): Response {
	const isHead = method === 'HEAD';
	const isBodyless = BODYLESS_STATUSES.has(status);
	const normalizedHeaders = new Headers();
	if (headers) {
		for (const [key, value] of Object.entries(headers)) {
			normalizedHeaders.set(key, value);
		}
	}
	normalizedHeaders.set('date', now.toUTCString());
	normalizedHeaders.delete('transfer-encoding');
	if (isHead) {
		if (isBodyless) {
			normalizedHeaders.delete('content-length');
		} else {
			normalizedHeaders.set('content-length', String(bodyByteLength(body)));
		}
	}
	const payload =
		isBodyless || isHead
			? null
			: typeof body === 'string'
				? body
				: new Uint8Array(body).buffer;
	return new Response(payload, {
		status,
		statusText: STATUS_CODES[status],
		headers: normalizedHeaders,
	});
}

export interface WorldRequest {
	method: string;
	url: URL;
	headers: Record<string, string>;
	body?: string;
}

export interface WorldResponse {
	status: number;
	contentType: string;
	headers?: Record<string, string>;
	body: string | Uint8Array;
}

export function gateway(
	town: {
		handle(request: WorldRequest): Promise<WorldResponse | undefined>;
		search?(input: {
			query: string;
			domain?: string;
		}): Promise<PublicSearchResponse>;
		routing?: Pick<WorldRouting, 'search'>;
		now(): Date;
	},
	inference: {
		url: string;
		ip: string;
		handler: (request: Request) => Promise<Response>;
	},
	options?: {
		gatewayApiKey?: string;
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
		// Stream inference responses directly through Gondolin's fetch hook (avoiding
		// shortCircuitResponse buffering in onRequest) while keeping all other hosts blocked.
		fetch: async (input, init) => {
			const req = new Request(
				input as unknown as string | URL | Request,
				init as unknown as RequestInit,
			);
			const url = new URL(req.url);
			if (isInferenceTarget(url)) return inference.handler(req) as never;
			throw unreachable();
		},
		httpHooks: {
			isIpAllowed: (info) => info.ip === inference.ip,
			onRequest: async (request) => {
				const url = new URL(request.url);
				if (isInferenceTarget(url)) {
					// Rewrite synthetic hostname to its IP literal so Gondolin's
					// ensureIpAllowed never queries host DNS for llm.home.arpa.
					if (url.hostname.toLowerCase() !== inference.ip) {
						url.hostname = inference.ip;
						return new Request(url, request);
					}
					return;
				}
				const hostname = url.hostname.toLowerCase();
				if (hostname === SEARCH_HOST) {
					return handleSearchGatewayRequest(
						request,
						url,
						town,
						options?.gatewayApiKey,
					);
				}
				if (hostname === GATEWAY_LAN_IP) {
					throw unreachable();
				}
				const method = request.method.toUpperCase();
				if (!ALLOWED_METHODS.has(method)) {
					return httpResponse(405, 'Method Not Allowed', town.now(), {
						allow: 'GET, HEAD, POST, PUT, PATCH, DELETE',
					});
				}
				const headers: Record<string, string> = {};
				for (const [k, v] of request.headers.entries()) {
					headers[k.toLowerCase()] = v;
				}
				let body: string | undefined;
				if (method !== 'GET' && method !== 'HEAD') {
					const raw = await request.text();
					if (raw.length > 0) {
						body = raw.slice(0, MAX_REQUEST_BODY_CHARS);
					}
				}
				try {
					const result = await town.handle({ method, url, headers, body });
					if (!result) throw unreachable();
					return httpResponse(
						result.status,
						result.body,
						town.now(),
						{
							...result.headers,
							'content-type': result.contentType,
						},
						method,
					);
				} catch (error) {
					if (isGuestClosedError(error)) throw error;
					log.error(
						{ err: error, method, url: sanitizeLogUrl(url.href) },
						'Gateway request failed',
					);
					return httpResponse(
						503,
						'Service Unavailable',
						town.now(),
						undefined,
						method,
					);
				}
			},
		},
	};
}
