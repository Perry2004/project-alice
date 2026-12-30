import type {
	HtmlDocument,
	ImageAttachment,
	RenderedWorldPage,
	ToolOutputKind,
	ToolResultParsed,
} from '../types.ts';

const DATA_URL_IMAGE_RE =
	/data:(image\/[a-zA-Z0-9.+-]+);base64,[A-Za-z0-9+/=\s]+/g;

function extractHtmlTitle(html: string): string | undefined {
	const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
	return m?.[1]?.trim() || undefined;
}

export function extractImagesFromContent(content: unknown): ImageAttachment[] {
	const images: ImageAttachment[] = [];
	if (Array.isArray(content)) {
		for (const item of content) {
			if (typeof item !== 'object' || item === null) continue;
			const part = item as Record<string, unknown>;
			if (part.type === 'image') {
				const mimeType =
					typeof part.mimeType === 'string' ? part.mimeType : 'image/png';
				const rawData =
					typeof part.data === 'string'
						? part.data
						: typeof part.base64 === 'string'
							? part.base64
							: typeof part.url === 'string'
								? part.url
								: null;
				if (rawData && !/^https?:/i.test(rawData)) {
					const src = rawData.startsWith('data:')
						? rawData
						: `data:${mimeType};base64,${rawData}`;
					images.push({ src, mimeType });
				}
			} else if (part.type === 'text' && typeof part.text === 'string') {
				for (const match of part.text.matchAll(DATA_URL_IMAGE_RE)) {
					const src = match[0].replace(/\s+/g, '');
					const mimeType = match[1] ?? 'image/png';
					images.push({ src, mimeType });
				}
			}
		}
	} else if (typeof content === 'string') {
		for (const match of content.matchAll(DATA_URL_IMAGE_RE)) {
			const src = match[0].replace(/\s+/g, '');
			const mimeType = match[1] ?? 'image/png';
			images.push({ src, mimeType });
		}
	}
	return images;
}

export function extractTextFromContent(content: unknown): string {
	if (typeof content === 'string') return content;
	if (!Array.isArray(content)) return '';
	return content
		.filter(
			(p): p is { type: string; text: string } =>
				typeof p === 'object' &&
				p !== null &&
				(p as { type?: string }).type === 'text' &&
				typeof (p as { text?: unknown }).text === 'string',
		)
		.map((p) => p.text)
		.join('\n');
}

export function extractHtmlDocuments(
	text: string,
	worldPagesMap: ReadonlyMap<string, RenderedWorldPage>,
): HtmlDocument[] {
	const docs: HtmlDocument[] = [];
	const trimmed = text.trim();
	if (!trimmed) return docs;

	const htmlRegex = /(?:<!doctype\s+html[^>]*>)?\s*<html[\s\S]*?<\/html>/gi;
	let lastIndex = 0;

	for (const match of text.matchAll(htmlRegex)) {
		const html = match[0].trim();
		const matchIndex = match.index ?? 0;
		const prefix = text.slice(lastIndex, matchIndex);
		lastIndex = matchIndex + match[0].length;

		const urlMatches = [...prefix.matchAll(/https?:\/\/[^\s"'<>]+/gi)];
		let url = urlMatches[urlMatches.length - 1]?.[0];

		let matchedWorldPage = false;
		if (url && worldPagesMap.has(url)) {
			matchedWorldPage = true;
		} else {
			for (const [pageUrl, page] of worldPagesMap.entries()) {
				if (page.body.trim() === html) {
					url = pageUrl;
					matchedWorldPage = true;
					break;
				}
			}
		}

		docs.push({
			offset: matchIndex,
			url,
			title: extractHtmlTitle(html),
			html,
			matchedWorldPage,
		});
	}

	if (docs.length === 0) {
		const startMatch = text.match(/(?:<!doctype\s+html[^>]*>\s*)?<html[\s>]/i);
		if (startMatch && startMatch.index !== undefined) {
			const html = text.slice(startMatch.index).trim();
			const prefix = text.slice(0, startMatch.index);
			const urlMatches = [...prefix.matchAll(/https?:\/\/[^\s"'<>]+/gi)];
			let url = urlMatches[urlMatches.length - 1]?.[0];
			let matchedWorldPage = Boolean(url && worldPagesMap.has(url));
			if (!matchedWorldPage) {
				for (const [pageUrl, page] of worldPagesMap.entries()) {
					if (page.body.trim().startsWith(html)) {
						url = pageUrl;
						matchedWorldPage = true;
						break;
					}
				}
			}
			docs.push({
				offset: startMatch.index,
				url,
				title: extractHtmlTitle(html),
				html,
				matchedWorldPage,
			});
		}
	}

	return docs;
}

function inferLanguageFromPath(path?: string): string | null {
	if (!path) return null;
	const lower = path.toLowerCase();
	if (lower.endsWith('.json')) return 'json';
	if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'yaml';
	if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'xml';
	if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
	if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.jsx'))
		return 'javascript';
	if (lower.endsWith('.sh') || lower.endsWith('.bash')) return 'bash';
	if (lower.endsWith('.md')) return 'markdown';
	return null;
}

export function detectToolOutputKind(
	rawText: string,
	images: ImageAttachment[],
	htmlDocs: HtmlDocument[],
	toolName: string,
	toolArgs: Record<string, unknown>,
): { kind: ToolOutputKind; language: string } {
	if (images.length > 0 && rawText.trim().length === 0) {
		return { kind: 'image', language: 'plaintext' };
	}
	if (htmlDocs.length > 0) {
		return { kind: 'html', language: 'xml' };
	}
	const trimmed = rawText.trim();
	if (
		(trimmed.startsWith('{') && trimmed.endsWith('}')) ||
		(trimmed.startsWith('[') && trimmed.endsWith(']'))
	) {
		try {
			JSON.parse(trimmed);
			return { kind: 'json', language: 'json' };
		} catch {
			// not valid json
		}
	}
	if (toolName === 'read' && typeof toolArgs.path === 'string') {
		const lang = inferLanguageFromPath(toolArgs.path);
		if (lang === 'json') return { kind: 'json', language: 'json' };
		if (lang === 'yaml') return { kind: 'yaml', language: 'yaml' };
		if (lang) return { kind: 'code', language: lang };
	}
	if (
		trimmed.includes('\n') &&
		/^[a-zA-Z0-9_-]+:\s+/m.test(trimmed) &&
		!trimmed.includes('total ') &&
		!trimmed.includes('Usage:')
	) {
		const lines = trimmed.split('\n').filter((l) => l.trim().length > 0);
		const yamlLike = lines.filter((l) =>
			/^\s*(?:-\s+|[a-zA-Z0-9_.-]+:\s*)/.test(l),
		).length;
		if (lines.length >= 3 && yamlLike / lines.length > 0.7) {
			return { kind: 'yaml', language: 'yaml' };
		}
	}
	return { kind: 'text', language: 'plaintext' };
}

export function parseToolResult(input: {
	toolCallId: string;
	toolName: string;
	toolArgs: Record<string, unknown>;
	content: unknown;
	isError: boolean;
	durationMs: number | null;
	timestamp: string | null;
	pagesByUrl?: ReadonlyMap<string, RenderedWorldPage>;
	fallbackStringifyObject?: boolean;
}): ToolResultParsed {
	const extracted = extractTextFromContent(input.content);
	const rawText =
		extracted ||
		(input.fallbackStringifyObject &&
		typeof input.content === 'object' &&
		input.content !== null &&
		!Array.isArray(input.content)
			? JSON.stringify(input.content, null, 2)
			: '');
	const images = extractImagesFromContent(input.content);
	const pageMap = input.pagesByUrl ?? new Map<string, RenderedWorldPage>();
	const htmlDocs = extractHtmlDocuments(rawText, pageMap);
	const { kind, language } = detectToolOutputKind(
		rawText,
		images,
		htmlDocs,
		input.toolName,
		input.toolArgs,
	);
	return {
		toolCallId: input.toolCallId,
		toolName: input.toolName,
		isError: input.isError,
		durationMs: input.durationMs,
		timestamp: input.timestamp,
		rawText,
		images,
		htmlDocs,
		kind,
		language,
	};
}

export function parseLiveToolResult(input: {
	toolCallId: string;
	toolName: string;
	toolArgs: Record<string, unknown>;
	rawResult: unknown;
	isError: boolean;
	durationMs?: number;
	pagesByUrl?: ReadonlyMap<string, RenderedWorldPage>;
}): ToolResultParsed {
	const content =
		typeof input.rawResult === 'object' &&
		input.rawResult !== null &&
		'content' in input.rawResult
			? (input.rawResult as { content?: unknown }).content
			: input.rawResult;
	return parseToolResult({
		toolCallId: input.toolCallId,
		toolName: input.toolName,
		toolArgs: input.toolArgs,
		content,
		isError: input.isError,
		durationMs: input.durationMs ?? null,
		timestamp: null,
		pagesByUrl: input.pagesByUrl,
		fallbackStringifyObject: true,
	});
}
