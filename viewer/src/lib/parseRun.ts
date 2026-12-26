import type {
	HtmlDocument,
	ImageAttachment,
	PersistedRunWorldState,
	RenderedWorldPage,
	RunTrace,
	RunWorldState,
	TokenUsage,
	ToolBlock,
	ToolOutputKind,
	ToolResultParsed,
	TraceEvent,
	Turn,
	TurnBlock,
	UserMessage,
} from './types.ts';

interface RawEntry {
	type?: string;
	id?: string;
	timestamp?: string;
	cwd?: string;
	provider?: string;
	modelId?: string;
	thinkingLevel?: string;
	message?: {
		role?: string;
		content?: unknown;
		sections?: Record<string, string>;
		model?: string;
		provider?: string;
		thinkingLevel?: string;
		stopReason?: string;
		errorMessage?: string;
		durationMs?: number;
		toolCallId?: string;
		toolName?: string;
		isError?: boolean;
		usage?: Partial<TokenUsage>;
	};
}

type RawWorldJson = Partial<PersistedRunWorldState>;

const DATA_URL_IMAGE_RE =
	/data:(image\/[a-zA-Z0-9.+-]+);base64,[A-Za-z0-9+/=\s]+/g;

function parseHostTimestamp(runId: string): string | null {
	const m = runId.match(/^(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2}\.\d+Z)/);
	return m ? `${m[1]}:${m[2]}:${m[3]}` : null;
}

function deriveWorldName(bundlePath?: string): string | null {
	if (!bundlePath) return null;
	const parts = bundlePath.split(/[\\/]/);
	const file = parts[parts.length - 1] ?? '';
	const clean = file.replace(/\.bundle\.ya?ml$/i, '').replace(/\.ya?ml$/i, '');
	return clean || null;
}

function safeHost(url: string): string {
	try {
		return new URL(url).hostname.toLowerCase();
	} catch {
		return '';
	}
}

function extractHtmlTitle(html: string): string | undefined {
	const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
	return m?.[1]?.trim() || undefined;
}

function extractImagesFromContent(content: unknown): ImageAttachment[] {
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

function extractTextFromContent(content: unknown): string {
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

function extractHtmlDocuments(
	text: string,
	worldPagesMap: Map<string, RenderedWorldPage>,
): HtmlDocument[] {
	const docs: HtmlDocument[] = [];
	const trimmed = text.trim();
	if (!trimmed) return docs;

	// Check for multiple HTML documents (e.g. `===== http://...` or `--- http://...` followed by <!doctype html> or <html)
	const htmlRegex = /(?:<!doctype\s+html[^>]*>)?\s*<html[\s\S]*?<\/html>/gi;
	let lastIndex = 0;

	for (const match of text.matchAll(htmlRegex)) {
		const html = match[0].trim();
		const matchIndex = match.index ?? 0;
		const prefix = text.slice(lastIndex, matchIndex);
		lastIndex = matchIndex + match[0].length;

		// Look for the last URL in the prefix header (e.g., "===== http://search.calder.net/")
		const urlMatches = [...prefix.matchAll(/https?:\/\/[^\s"'<>]+/gi)];
		let url = urlMatches[urlMatches.length - 1]?.[0];

		// Also match against world.json pages by exact body or URL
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

	// Fallback: single truncated HTML fragment (including after HTTP headers from `curl -i ... | head`)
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

function detectToolOutputKind(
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

function summarizeToolCall(
	name: string,
	args: Record<string, unknown>,
): string {
	if (name === 'bash' && typeof args.command === 'string') {
		return args.command.trim();
	}
	if (
		(name === 'read' || name === 'edit' || name === 'write') &&
		typeof args.path === 'string'
	) {
		return args.path;
	}
	const firstVal = Object.values(args).find((v) => typeof v === 'string');
	if (typeof firstVal === 'string') return firstVal.slice(0, 120);
	return JSON.stringify(args).slice(0, 120);
}

function buildWorldState(worldJson: RawWorldJson | null): {
	state: RunWorldState | null;
	pageMap: Map<string, RenderedWorldPage>;
} {
	const pageMap = new Map<string, RenderedWorldPage>();
	if (!worldJson) return { state: null, pageMap };

	const pages: RenderedWorldPage[] = Object.values(worldJson.pages ?? {}).map(
		(p) => {
			const rendered: RenderedWorldPage = {
				url: p.url,
				host: p.host || safeHost(p.url),
				isPrivate: Boolean(p.private),
				status: p.status,
				contentType: p.contentType,
				headers: p.headers,
				title: p.title,
				body: p.body,
				origin: p.origin ?? 'generate',
				summary: p.summary ?? '',
				facts: p.facts ?? [],
				links: p.links ?? [],
			};
			pageMap.set(p.url, rendered);
			return rendered;
		},
	);

	return {
		state: {
			version: worldJson.version ?? 2,
			runId: worldJson.runId ?? '',
			bundlePath: worldJson.bundlePath ?? '',
			sourceHash: worldJson.sourceHash ?? '',
			coldRenders: worldJson.coldRenders ?? 0,
			pages,
			events: worldJson.events ?? [],
			decisions: worldJson.decisions ?? [],
		},
		pageMap,
	};
}

export function parseRunTrace(input: {
	id: string;
	entries: unknown[];
	worldJson: unknown | null;
	rawJsonl: string;
}): RunTrace {
	const entries = input.entries.filter(
		(entry): entry is RawEntry =>
			typeof entry === 'object' &&
			entry !== null &&
			'type' in entry &&
			typeof entry.type === 'string',
	);
	const worldJson = (input.worldJson as RawWorldJson | null) ?? null;
	const { state: worldState, pageMap } = buildWorldState(worldJson);

	let sessionId: string | null = null;
	let cwd: string | null = null;
	let model = 'unknown';
	let provider: string | null = null;
	let thinkingLevel = 'off';
	let prompt = '';
	let promptImages: ImageAttachment[] = [];
	let capturedFirstPrompt = false;
	let systemPreamble: string | null = null;
	let firstTs: number | null = null;
	let lastTs: number | null = null;
	let guestClock: string | null = null;

	// First pass: index tool results by toolCallId
	const toolResultsById = new Map<
		string,
		{
			toolName: string;
			isError: boolean;
			durationMs: number | null;
			timestamp: string | null;
			content: unknown;
		}
	>();

	for (const entry of entries) {
		if (entry.timestamp) {
			const ms = Date.parse(entry.timestamp);
			if (!Number.isNaN(ms)) {
				if (firstTs === null || ms < firstTs) {
					firstTs = ms;
					guestClock = entry.timestamp;
				}
				if (lastTs === null || ms > lastTs) {
					lastTs = ms;
				}
			}
		}

		if (entry.type === 'session') {
			sessionId = entry.id ?? null;
			cwd = entry.cwd ?? null;
		} else if (entry.type === 'model_change') {
			if (entry.modelId) model = entry.modelId;
			if (entry.provider) provider = entry.provider;
		} else if (entry.type === 'thinking_level_change') {
			if (entry.thinkingLevel) thinkingLevel = entry.thinkingLevel;
		} else if (entry.type === 'message' && entry.message) {
			const msg = entry.message;
			if (msg.role === 'system' && msg.sections?.preamble) {
				systemPreamble = msg.sections.preamble;
			} else if (msg.role === 'user' && !capturedFirstPrompt) {
				capturedFirstPrompt = true;
				prompt = extractTextFromContent(msg.content);
				promptImages = extractImagesFromContent(msg.content);
			} else if (msg.role === 'toolResult' && msg.toolCallId) {
				toolResultsById.set(msg.toolCallId, {
					toolName: msg.toolName ?? 'tool',
					isError: Boolean(msg.isError),
					durationMs:
						typeof msg.durationMs === 'number' ? msg.durationMs : null,
					timestamp: entry.timestamp ?? null,
					content: msg.content,
				});
			}
		}
	}

	// Second pass: construct chronological user messages and assistant turns with paired tool results
	const turns: Turn[] = [];
	const timeline: TraceEvent[] = [];
	let userMessageCount = 0;
	let totalTokens = 0;
	let inputTokens = 0;
	let outputTokens = 0;
	let cacheReadTokens = 0;
	let reasoningTokens = 0;
	let toolCallCount = 0;

	for (const entry of entries) {
		if (entry.type !== 'message' || !entry.message) {
			continue;
		}
		if (entry.message.role === 'user') {
			const text = extractTextFromContent(entry.message.content);
			const images = extractImagesFromContent(entry.message.content);
			if (text.trim().length === 0 && images.length === 0) {
				continue;
			}
			userMessageCount += 1;
			const message: UserMessage = {
				id: entry.id ?? `user-${userMessageCount}`,
				index: userMessageCount,
				timestamp: entry.timestamp ?? null,
				text,
				images,
			};
			timeline.push({ kind: 'user', message });
			continue;
		}
		if (entry.message.role !== 'assistant') {
			continue;
		}
		const msg = entry.message;
		const turnIndex = turns.length + 1;
		const turnId = entry.id ?? `turn-${turnIndex}`;

		if (msg.model) model = msg.model;
		if (msg.provider) provider = msg.provider;
		if (msg.thinkingLevel) thinkingLevel = msg.thinkingLevel;

		const usage: TokenUsage | null = msg.usage
			? {
					input: msg.usage.input ?? 0,
					output: msg.usage.output ?? 0,
					cacheRead: msg.usage.cacheRead ?? 0,
					cacheWrite: msg.usage.cacheWrite ?? 0,
					reasoning: msg.usage.reasoning ?? 0,
					totalTokens: msg.usage.totalTokens ?? 0,
				}
			: null;

		if (usage) {
			totalTokens += usage.totalTokens;
			inputTokens += usage.input;
			outputTokens += usage.output;
			cacheReadTokens += usage.cacheRead;
			reasoningTokens += usage.reasoning;
		}

		const blocks: TurnBlock[] = [];
		const contentArr = Array.isArray(msg.content) ? msg.content : [];
		let sawThinkingBlock = false;

		contentArr.forEach((rawPart, partIdx) => {
			if (typeof rawPart !== 'object' || rawPart === null) return;
			const part = rawPart as Record<string, unknown>;
			const blockId = `${turnId}-b${partIdx}`;

			if (part.type === 'thinking') {
				sawThinkingBlock = true;
				const text =
					typeof part.thinking === 'string' ? part.thinking.trim() : '';
				blocks.push({
					type: 'thinking',
					id: blockId,
					thinking: text || null,
					reasoningTokens: usage?.reasoning ?? 0,
					hasEncryptedSignature: Boolean(part.thinkingSignature),
				});
			} else if (part.type === 'toolCall') {
				toolCallCount += 1;
				const toolCallId =
					typeof part.id === 'string' ? part.id : `${blockId}-call`;
				const name = typeof part.name === 'string' ? part.name : 'tool';
				const args =
					typeof part.arguments === 'object' && part.arguments !== null
						? (part.arguments as Record<string, unknown>)
						: {};
				const rawRes = toolResultsById.get(toolCallId);
				let parsedResult: ToolResultParsed | null = null;
				if (rawRes) {
					const rawText = extractTextFromContent(rawRes.content);
					const images = extractImagesFromContent(rawRes.content);
					const htmlDocs = extractHtmlDocuments(rawText, pageMap);
					const { kind, language } = detectToolOutputKind(
						rawText,
						images,
						htmlDocs,
						name,
						args,
					);
					parsedResult = {
						toolCallId,
						toolName: rawRes.toolName,
						isError: rawRes.isError,
						durationMs: rawRes.durationMs,
						timestamp: rawRes.timestamp,
						rawText,
						images,
						htmlDocs,
						kind,
						language,
					};
				}
				const toolBlock: ToolBlock = {
					type: 'tool',
					id: blockId,
					toolCallId,
					name,
					arguments: args,
					summary: summarizeToolCall(name, args),
					result: parsedResult,
				};
				blocks.push(toolBlock);
			} else if (part.type === 'text' && typeof part.text === 'string') {
				if (part.text.trim().length > 0) {
					blocks.push({
						type: 'text',
						id: blockId,
						text: part.text,
					});
				}
			} else if (part.type === 'image') {
				const imgs = extractImagesFromContent([part]);
				for (const img of imgs) {
					blocks.push({
						type: 'image',
						id: blockId,
						image: img,
					});
				}
			}
		});

		// Older runs have reasoning tokens in usage without a `thinking` block in content
		if (!sawThinkingBlock && usage && usage.reasoning > 0) {
			blocks.unshift({
				type: 'thinking',
				id: `${turnId}-reasoning-placeholder`,
				thinking: null,
				reasoningTokens: usage.reasoning,
				hasEncryptedSignature: false,
			});
		}

		const turn: Turn = {
			id: turnId,
			index: turnIndex,
			timestamp: entry.timestamp ?? null,
			model: msg.model ?? model,
			thinkingLevel: msg.thinkingLevel ?? thinkingLevel,
			durationMs: typeof msg.durationMs === 'number' ? msg.durationMs : null,
			stopReason: msg.stopReason ?? null,
			errorMessage:
				typeof msg.errorMessage === 'string' ? msg.errorMessage : null,
			usage,
			blocks,
		};
		turns.push(turn);
		timeline.push({ kind: 'assistant', turn });
	}

	const hasThinkingText = turns.some((t) =>
		t.blocks.some((b) => b.type === 'thinking' && Boolean(b.thinking)),
	);
	const effectiveThinkingLevel =
		thinkingLevel === 'off' && (hasThinkingText || reasoningTokens > 0)
			? 'default'
			: thinkingLevel;

	return {
		id: input.id,
		sessionId,
		cwd,
		world: deriveWorldName(worldJson?.bundlePath),
		hostTimestamp: parseHostTimestamp(input.id),
		guestClock,
		guestDurationMs:
			firstTs !== null && lastTs !== null
				? Math.max(0, lastTs - firstTs)
				: null,
		model,
		provider,
		thinkingLevel: effectiveThinkingLevel,
		prompt,
		promptImages,
		systemPreamble,
		turns,
		timeline,
		totalTokens,
		inputTokens,
		outputTokens,
		cacheReadTokens,
		reasoningTokens,
		toolCallCount,
		coldMisses: worldJson?.coldRenders ?? 0,
		worldState,
		rawJsonl: input.rawJsonl,
	};
}
