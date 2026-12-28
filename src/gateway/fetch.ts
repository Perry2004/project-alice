import type { LookupAddress, LookupOptions } from 'node:dns';
import { lookup, resolve4, resolve6 } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import type { Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { load } from 'cheerio';
import ipaddr from 'ipaddr.js';

const MAX_REDIRECTS = 5;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;
const DNS_LOOKUP_TIMEOUT_MS = 5_000;
export const MIN_DNS_TTL_SECONDS = 30;
export const MAX_DNS_TTL_SECONDS = 300;
const USER_AGENT =
	'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const STATIC_EXT_RE =
	/\.(?:css|js|mjs|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|eot|mp4|webm|mp3|ogg|pdf)$/i;

const KEPT_HEADERS = new Set([
	'content-type',
	'cache-control',
	'etag',
	'content-language',
	'last-modified',
]);

export type PublicHostStatus = 'ok' | 'not_found' | 'blocked' | 'error';

export interface PublicHostLookupResult {
	status: PublicHostStatus;
	ipv4: string[];
	ipv6: string[];
	ttlSeconds: number;
}

function clampDnsTtl(rawTtl: number | undefined): number {
	if (rawTtl === undefined || !Number.isFinite(rawTtl)) {
		return MAX_DNS_TTL_SECONDS;
	}
	return Math.min(
		MAX_DNS_TTL_SECONDS,
		Math.max(MIN_DNS_TTL_SECONDS, Math.floor(rawTtl)),
	);
}

function withTimeout<T>(
	promise: Promise<T>,
	timeoutMs: number,
	label: string,
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	return Promise.race([
		promise,
		new Promise<never>((_resolve, reject) => {
			timer = setTimeout(() => {
				const err = new Error(`DNS lookup timed out for ${label}`);
				(err as NodeJS.ErrnoException).code = 'ETIMEDOUT';
				reject(err);
			}, timeoutMs);
			timer.unref?.();
		}),
	]).finally(() => {
		if (timer !== undefined) clearTimeout(timer);
	});
}

function classifyRecords(
	entries: ReadonlyArray<{ address: string; ttl?: number }>,
): PublicHostLookupResult {
	if (entries.length === 0) {
		return {
			status: 'not_found',
			ipv4: [],
			ipv6: [],
			ttlSeconds: MAX_DNS_TTL_SECONDS,
		};
	}
	const ipv4: string[] = [];
	const ipv6: string[] = [];
	const seen4 = new Set<string>();
	const seen6 = new Set<string>();
	let minTtl: number | undefined;
	for (const rec of entries) {
		const parsed = ipaddr.parse(rec.address);
		if (parsed.range() !== 'unicast') {
			return {
				status: 'blocked',
				ipv4: [],
				ipv6: [],
				ttlSeconds: MAX_DNS_TTL_SECONDS,
			};
		}
		if (rec.ttl !== undefined && Number.isFinite(rec.ttl)) {
			minTtl = minTtl === undefined ? rec.ttl : Math.min(minTtl, rec.ttl);
		}
		const normalized = parsed.toString();
		if (parsed.kind() === 'ipv4') {
			if (!seen4.has(normalized)) {
				seen4.add(normalized);
				ipv4.push(normalized);
			}
		} else if (!seen6.has(normalized)) {
			seen6.add(normalized);
			ipv6.push(normalized);
		}
	}
	return { status: 'ok', ipv4, ipv6, ttlSeconds: clampDnsTtl(minTtl) };
}

function isNotFoundCode(code: string | undefined): boolean {
	return code === 'ENOTFOUND' || code === 'ENODATA';
}

export async function resolvePublicHostRecords(
	hostname: string,
	timeoutMs = DNS_LOOKUP_TIMEOUT_MS,
): Promise<PublicHostLookupResult> {
	const bare = hostname.replace(/^\[|\]$/g, '');
	if (ipaddr.isValid(bare)) {
		return classifyRecords([{ address: bare }]);
	}

	try {
		const [res4, res6] = await withTimeout(
			Promise.allSettled([
				resolve4(bare, { ttl: true }),
				resolve6(bare, { ttl: true }),
			]),
			timeoutMs,
			bare,
		);
		const entries: Array<{ address: string; ttl?: number }> = [];
		if (res4.status === 'fulfilled') entries.push(...res4.value);
		if (res6.status === 'fulfilled') entries.push(...res6.value);
		if (entries.length > 0) {
			return classifyRecords(entries);
		}
		const code4 =
			res4.status === 'rejected'
				? (res4.reason as NodeJS.ErrnoException)?.code
				: undefined;
		const code6 =
			res6.status === 'rejected'
				? (res6.reason as NodeJS.ErrnoException)?.code
				: undefined;
		if (
			(res4.status === 'fulfilled' || isNotFoundCode(code4)) &&
			(res6.status === 'fulfilled' || isNotFoundCode(code6))
		) {
			return {
				status: 'not_found',
				ipv4: [],
				ipv6: [],
				ttlSeconds: MAX_DNS_TTL_SECONDS,
			};
		}
	} catch {
		// Fall through to system lookup fallback
	}

	try {
		const records = await withTimeout(
			lookup(bare, { all: true, verbatim: true }),
			timeoutMs,
			bare,
		);
		return classifyRecords(records);
	} catch (error) {
		const code = (error as NodeJS.ErrnoException)?.code;
		return {
			status: isNotFoundCode(code) ? 'not_found' : 'error',
			ipv4: [],
			ipv6: [],
			ttlSeconds: MAX_DNS_TTL_SECONDS,
		};
	}
}

export async function resolvePublicHost(
	hostname: string,
): Promise<PublicHostStatus> {
	const result = await resolvePublicHostRecords(hostname);
	return result.status;
}

export function createPinnedLookup(resolved: PublicHostLookupResult) {
	const pinned: LookupAddress[] = [
		...resolved.ipv4.map((address): LookupAddress => ({ address, family: 4 })),
		...resolved.ipv6.map((address): LookupAddress => ({ address, family: 6 })),
	];
	return (
		_hostname: string,
		options: LookupOptions | number | undefined,
		callback: (
			err: NodeJS.ErrnoException | null,
			address: string | LookupAddress[],
			family?: number,
		) => void,
	) => {
		const opts =
			typeof options === 'number' ? { family: options } : (options ?? {});
		const wantedFamily =
			opts.family === 4 || opts.family === 6 ? opts.family : undefined;
		const filtered = wantedFamily
			? pinned.filter((entry) => entry.family === wantedFamily)
			: pinned;
		if (filtered.length === 0) {
			const err = new Error(
				'No pinned public IP available',
			) as NodeJS.ErrnoException;
			err.code = 'ENOTFOUND';
			callback(err, '');
			return;
		}
		if (opts.all) {
			callback(null, filtered);
			return;
		}
		const first = filtered[0];
		if (!first) {
			const err = new Error(
				'No pinned public IP available',
			) as NodeJS.ErrnoException;
			err.code = 'ENOTFOUND';
			callback(err, '');
			return;
		}
		callback(null, first.address, first.family);
	};
}

export function isTextContentType(contentType: string): boolean {
	const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
	return (
		mime.startsWith('text/') ||
		mime === 'application/json' ||
		mime === 'application/xml' ||
		mime === 'application/xhtml+xml' ||
		mime === 'application/rss+xml' ||
		mime === 'application/atom+xml' ||
		mime.endsWith('+json') ||
		mime.endsWith('+xml')
	);
}

export function isHtmlContentType(contentType: string): boolean {
	const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
	return mime === 'text/html' || mime === 'application/xhtml+xml';
}

export function isStaticAsset(url: URL, contentType: string): boolean {
	const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
	if (
		mime === 'text/css' ||
		mime === 'text/javascript' ||
		mime === 'application/javascript' ||
		mime.startsWith('image/') ||
		mime.startsWith('font/') ||
		mime.startsWith('audio/') ||
		mime.startsWith('video/') ||
		mime === 'application/pdf' ||
		mime === 'application/octet-stream'
	) {
		return true;
	}
	return STATIC_EXT_RE.test(url.pathname) && !isHtmlContentType(contentType);
}

export function extractHtmlPreview(html: string): {
	title?: string;
	excerpt: string;
} {
	const $ = load(html);
	const title = $('title').first().text().replace(/\s+/g, ' ').trim();
	$('script, style, noscript, svg, template').remove();
	const text = $('body').text() || $.root().text();
	const excerpt = text.replace(/\s+/g, ' ').trim().slice(0, 2000);
	return { title: title || undefined, excerpt };
}

function headerValue(
	headers: http.IncomingHttpHeaders,
	name: string,
): string | undefined {
	const raw = headers[name];
	if (typeof raw === 'string') return raw;
	if (Array.isArray(raw)) return raw.join(', ');
	return undefined;
}

function scrubHeaders(
	raw: http.IncomingHttpHeaders,
	now: Date,
): Record<string, string> {
	const headers: Record<string, string> = { date: now.toUTCString() };
	for (const key of KEPT_HEADERS) {
		if (key === 'date') continue;
		const value = headerValue(raw, key);
		if (!value) continue;
		if (key === 'last-modified') {
			const parsed = Date.parse(value);
			headers[key] =
				!Number.isNaN(parsed) && parsed > now.getTime()
					? now.toUTCString()
					: value;
		} else {
			headers[key] = value;
		}
	}
	return headers;
}

function decodedStream(res: http.IncomingMessage): Readable {
	const encoding = headerValue(res.headers, 'content-encoding')
		?.trim()
		.toLowerCase();
	if (encoding === 'gzip' || encoding === 'x-gzip') {
		return res.pipe(createGunzip());
	}
	if (encoding === 'deflate') {
		return res.pipe(createInflate());
	}
	if (encoding === 'br') {
		return res.pipe(createBrotliDecompress());
	}
	return res;
}

function readBoundedStream(res: http.IncomingMessage): Promise<Uint8Array> {
	return new Promise((resolve, reject) => {
		const stream = decodedStream(res);
		const chunks: Buffer[] = [];
		let total = 0;
		let settled = false;
		const fail = (err: Error) => {
			if (settled) return;
			settled = true;
			res.destroy();
			stream.destroy();
			reject(err);
		};
		stream.on('data', (chunk: Buffer) => {
			total += chunk.byteLength;
			if (total > MAX_BODY_BYTES) {
				fail(Error(`Real-web response exceeded ${MAX_BODY_BYTES} bytes`));
				return;
			}
			chunks.push(chunk);
		});
		stream.on('end', () => {
			if (settled) return;
			settled = true;
			resolve(new Uint8Array(Buffer.concat(chunks, total)));
		});
		stream.on('error', (err) => fail(err));
		res.on('error', (err) => fail(err));
	});
}

function requestWithPinnedDns(
	target: URL,
	resolved: PublicHostLookupResult,
): Promise<http.IncomingMessage> {
	return new Promise((resolve, reject) => {
		const transport = target.protocol === 'https:' ? https : http;
		const req = transport.request(
			target,
			{
				method: 'GET',
				agent: false,
				lookup: createPinnedLookup(resolved) as never,
				servername:
					target.protocol === 'https:' && !ipaddr.isValid(target.hostname)
						? target.hostname
						: undefined,
				headers: {
					'user-agent': USER_AGENT,
					accept:
						'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
					'accept-language': 'en-US,en;q=0.9',
					'accept-encoding': 'gzip, deflate, br',
				},
				signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
			},
			(res) => resolve(res),
		);
		req.on('error', reject);
		req.end();
	});
}

export interface FetchedResource {
	url: string;
	finalUrl: string;
	status: number;
	contentType: string;
	headers: Record<string, string>;
	isStatic: boolean;
	isBinary: boolean;
	bodyText?: string;
	bodyBytes?: Uint8Array;
	title?: string;
	excerpt?: string;
}

export async function fetchRealResource(
	target: URL,
	now: Date,
	allowHost?: (hostname: string) => boolean,
): Promise<FetchedResource | undefined> {
	let current = new URL(target.href);
	for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
		if (!['http:', 'https:'].includes(current.protocol)) return undefined;
		if (allowHost && !allowHost(current.hostname)) return undefined;
		const resolved = await resolvePublicHostRecords(current.hostname);
		if (
			resolved.status !== 'ok' ||
			(resolved.ipv4.length === 0 && resolved.ipv6.length === 0)
		) {
			return undefined;
		}

		let response: http.IncomingMessage;
		try {
			response = await requestWithPinnedDns(current, resolved);
		} catch {
			return undefined;
		}

		const status = response.statusCode ?? 0;
		const location = headerValue(response.headers, 'location');
		if (status >= 300 && status < 400 && location) {
			response.resume();
			if (hop === MAX_REDIRECTS) return undefined;
			try {
				current = new URL(location, current);
			} catch {
				return undefined;
			}
			continue;
		}

		const contentType =
			headerValue(response.headers, 'content-type')?.trim() ||
			'application/octet-stream';
		const headers = scrubHeaders(response.headers, now);
		let bytes: Uint8Array;
		try {
			bytes = await readBoundedStream(response);
		} catch {
			return undefined;
		}
		const staticAsset = isStaticAsset(current, contentType);
		const textLike = isTextContentType(contentType);

		if (staticAsset || !textLike) {
			return {
				url: target.href,
				finalUrl: current.href,
				status,
				contentType,
				headers,
				isStatic: staticAsset,
				isBinary: !textLike,
				bodyBytes: bytes,
				bodyText: textLike ? new TextDecoder().decode(bytes) : undefined,
			};
		}

		const bodyText = new TextDecoder().decode(bytes);
		const preview = isHtmlContentType(contentType)
			? extractHtmlPreview(bodyText)
			: { title: undefined, excerpt: bodyText.slice(0, 2000) };

		return {
			url: target.href,
			finalUrl: current.href,
			status,
			contentType,
			headers,
			isStatic: false,
			isBinary: false,
			bodyText,
			title: preview.title,
			excerpt: preview.excerpt,
		};
	}
	return undefined;
}
