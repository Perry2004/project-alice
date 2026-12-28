import { lookup } from 'node:dns/promises';
import { load } from 'cheerio';
import ipaddr from 'ipaddr.js';

const MAX_REDIRECTS = 5;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15_000;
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

export async function resolvePublicHost(
	hostname: string,
): Promise<PublicHostStatus> {
	try {
		const records = await lookup(hostname, { all: true, verbatim: true });
		if (records.length === 0) return 'not_found';
		for (const rec of records) {
			const parsed = ipaddr.parse(rec.address);
			if (parsed.range() !== 'unicast') return 'blocked';
		}
		return 'ok';
	} catch (error) {
		const code = (error as NodeJS.ErrnoException)?.code;
		if (code === 'ENOTFOUND' || code === 'ENODATA') return 'not_found';
		return 'error';
	}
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

function scrubHeaders(raw: Headers, now: Date): Record<string, string> {
	const headers: Record<string, string> = { date: now.toUTCString() };
	for (const [key, value] of raw.entries()) {
		const lower = key.toLowerCase();
		if (!KEPT_HEADERS.has(lower) || lower === 'date') continue;
		if (lower === 'last-modified') {
			const parsed = Date.parse(value);
			headers[lower] =
				!Number.isNaN(parsed) && parsed > now.getTime()
					? now.toUTCString()
					: value;
		} else {
			headers[lower] = value;
		}
	}
	return headers;
}

async function readBoundedBytes(response: Response): Promise<Uint8Array> {
	const reader = response.body?.getReader();
	if (!reader) return new Uint8Array();
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		if (value) {
			total += value.byteLength;
			if (total > MAX_BODY_BYTES) {
				await reader.cancel();
				throw Error(`Real-web response exceeded ${MAX_BODY_BYTES} bytes`);
			}
			chunks.push(value);
		}
	}
	const out = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		out.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return out;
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
		if ((await resolvePublicHost(current.hostname)) !== 'ok') return undefined;

		let response: Response;
		try {
			response = await fetch(current, {
				method: 'GET',
				redirect: 'manual',
				headers: {
					'user-agent': USER_AGENT,
					accept:
						'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
					'accept-language': 'en-US,en;q=0.9',
				},
				signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
			});
		} catch {
			return undefined;
		}

		if (
			response.status >= 300 &&
			response.status < 400 &&
			response.headers.get('location')
		) {
			const next = response.headers.get('location');
			await response.body?.cancel();
			if (!next || hop === MAX_REDIRECTS) return undefined;
			try {
				current = new URL(next, current);
			} catch {
				return undefined;
			}
			continue;
		}

		const contentType =
			response.headers.get('content-type')?.trim() ||
			'application/octet-stream';
		const headers = scrubHeaders(response.headers, now);
		const bytes = await readBoundedBytes(response);
		const staticAsset = isStaticAsset(current, contentType);
		const textLike = isTextContentType(contentType);

		if (staticAsset || !textLike) {
			return {
				url: target.href,
				finalUrl: current.href,
				status: response.status,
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
			status: response.status,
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
