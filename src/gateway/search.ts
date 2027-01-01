import { STATUS_CODES } from 'node:http';
import { z } from 'zod';
import { createLogger, sanitizeLogUrl } from '../logger.ts';
import type { PublicSearchResponse } from '../world/runtime/search.ts';
import type { WorldRouting } from '../world/schema.ts';
import { isValidBearerToken } from './auth.ts';

const log = createLogger('gateway:search');

export const SEARCH_HOST = 'search.home.arpa';
const SEARCH_PORT = '80';
const MAX_SEARCH_BODY_CHARS = 64 * 1024;

const SearchRequestSchema = z.object({
	query: z.string().trim().min(1).max(1000),
	domain: z.string().trim().max(255).optional(),
});

function normalizedPort(url: URL): string {
	return url.port || (url.protocol === 'https:' ? '443' : '80');
}

function jsonResponse(
	status: number,
	payload: Record<string, unknown>,
	now: Date,
	extraHeaders?: Record<string, string>,
	method?: string,
): Response {
	const body = JSON.stringify(payload);
	const headers = new Headers({
		'content-type': 'application/json; charset=utf-8',
		date: now.toUTCString(),
		...extraHeaders,
	});
	const isHead = method === 'HEAD';
	if (isHead) {
		headers.set('content-length', String(Buffer.byteLength(body)));
	}
	return new Response(isHead ? null : body, {
		status,
		statusText: STATUS_CODES[status],
		headers,
	});
}

export async function handleSearchGatewayRequest(
	request: Request,
	url: URL,
	town: {
		search?(input: {
			query: string;
			domain?: string;
		}): Promise<PublicSearchResponse>;
		routing?: Pick<WorldRouting, 'search'>;
		now(): Date;
	},
	expectedApiKey?: string,
): Promise<Response> {
	const method = request.method.toUpperCase();
	if (town.routing?.search === false || !town.search) {
		return jsonResponse(
			403,
			{ error: 'Web search is disabled.' },
			town.now(),
			undefined,
			method,
		);
	}

	if (url.protocol !== 'http:' || normalizedPort(url) !== SEARCH_PORT) {
		return jsonResponse(
			404,
			{ error: 'Not found' },
			town.now(),
			undefined,
			method,
		);
	}

	if (url.pathname === '/health') {
		if (method !== 'GET' && method !== 'HEAD') {
			return jsonResponse(
				405,
				{ error: 'Method not allowed' },
				town.now(),
				{ allow: 'GET, HEAD' },
				method,
			);
		}
		return jsonResponse(200, { status: 'ok' }, town.now(), undefined, method);
	}

	if (!isValidBearerToken(request, expectedApiKey)) {
		return jsonResponse(
			401,
			{ error: 'Unauthorized: missing or invalid API key.' },
			town.now(),
			{ 'www-authenticate': 'Bearer' },
			method,
		);
	}

	if (url.pathname !== '/search') {
		return jsonResponse(
			404,
			{ error: 'Not found' },
			town.now(),
			undefined,
			method,
		);
	}

	if (method !== 'POST') {
		return jsonResponse(
			405,
			{ error: 'Method not allowed' },
			town.now(),
			{ allow: 'POST' },
			method,
		);
	}

	let parsedBody: unknown;
	try {
		const raw = (await request.text()).slice(0, MAX_SEARCH_BODY_CHARS);
		parsedBody = JSON.parse(raw);
	} catch {
		return jsonResponse(
			400,
			{ error: 'Invalid JSON request body.' },
			town.now(),
		);
	}

	const validated = SearchRequestSchema.safeParse(parsedBody);
	if (!validated.success) {
		return jsonResponse(
			400,
			{ error: 'Invalid search request: non-empty query string is required.' },
			town.now(),
		);
	}

	try {
		const { query, domain } = validated.data;
		const result = await town.search({
			query,
			...(domain ? { domain } : {}),
		});
		return jsonResponse(
			200,
			{ summary: result.summary, sources: result.sources },
			town.now(),
		);
	} catch (error) {
		log.error(
			{ err: error, url: sanitizeLogUrl(url.href) },
			'Gateway search request failed',
		);
		return jsonResponse(
			503,
			{ error: 'Search service temporarily unavailable.' },
			town.now(),
		);
	}
}
