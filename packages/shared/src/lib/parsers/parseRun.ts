import {
	extractImagesFromContent,
	extractTextFromContent,
	parseLiveToolResult,
	parseToolResult,
} from '../run/toolResult.ts';
import type {
	PersistedRunWorldState,
	RenderedWorldPage,
	RunMeta,
	RunTrace,
	RunWorldState,
	TokenUsage,
	ToolBlock,
	TraceEvent,
	Turn,
	TurnBlock,
	UserMessage,
} from '../types.ts';

export { parseLiveToolResult };

interface RawEntry {
	type?: string;
	id?: string;
	timestamp?: string;
	cwd?: string;
	provider?: string;
	modelId?: string;
	thinkingLevel?: string;
	from?: string;
	to?: string;
	deltaMs?: number;
	note?: string;
	evictedCount?: number;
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

function summarizeToolCall(
	name: string,
	args: Record<string, unknown>,
): string {
	if (name === 'web_search') {
		const query =
			typeof args.query === 'string'
				? args.query.replace(/\s+/g, ' ').trim()
				: '';
		const domain =
			typeof args.domain === 'string'
				? args.domain.replace(/\s+/g, ' ').trim()
				: '';
		const combined = query
			? domain
				? `${query} (site:${domain})`
				: query
			: domain
				? `site:${domain}`
				: '';
		return combined.slice(0, 120);
	}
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
			turnTimings: worldJson.turnTimings ?? [],
			timeJumps: worldJson.timeJumps ?? [],
			...(worldJson.searchCache ? { searchCache: worldJson.searchCache } : {}),
			...(worldJson.searchStubs ? { searchStubs: worldJson.searchStubs } : {}),
		},
		pageMap,
	};
}

interface IndexedToolResult {
	toolName: string;
	isError: boolean;
	durationMs: number | null;
	timestamp: string | null;
	content: unknown;
}

function indexRunMetadata(entries: RawEntry[]) {
	let sessionId: string | null = null;
	let cwd: string | null = null;
	let model = 'unknown';
	let provider: string | null = null;
	let thinkingLevel = 'off';
	let firstTs: number | null = null;
	let lastTs: number | null = null;
	let guestClock: string | null = null;
	const toolResultsById = new Map<string, IndexedToolResult>();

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
			if (msg.role === 'toolResult' && msg.toolCallId) {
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

	return {
		sessionId,
		cwd,
		model,
		provider,
		thinkingLevel,
		firstTs,
		lastTs,
		guestClock,
		toolResultsById,
	};
}

function parseAssistantBlocks(
	turnId: string,
	content: unknown,
	usage: TokenUsage | null,
	toolResultsById: Map<string, IndexedToolResult>,
	pageMap: Map<string, RenderedWorldPage>,
): { blocks: TurnBlock[]; toolCallCount: number } {
	const blocks: TurnBlock[] = [];
	const contentArr = Array.isArray(content) ? content : [];
	let sawThinkingBlock = false;
	let toolCallCount = 0;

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
			const parsedResult = rawRes
				? parseToolResult({
						toolCallId,
						toolName: rawRes.toolName,
						toolArgs: args,
						content: rawRes.content,
						isError: rawRes.isError,
						durationMs: rawRes.durationMs,
						timestamp: rawRes.timestamp,
						pagesByUrl: pageMap,
					})
				: null;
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
				blocks.push({ type: 'text', id: blockId, text: part.text });
			}
		} else if (part.type === 'image') {
			for (const img of extractImagesFromContent([part])) {
				blocks.push({ type: 'image', id: blockId, image: img });
			}
		}
	});

	if (!sawThinkingBlock && usage && usage.reasoning > 0) {
		blocks.unshift({
			type: 'thinking',
			id: `${turnId}-reasoning-placeholder`,
			thinking: null,
			reasoningTokens: usage.reasoning,
			hasEncryptedSignature: false,
		});
	}

	return { blocks, toolCallCount };
}

export function parseRunTrace(input: {
	id: string;
	entries: unknown[];
	worldJson: unknown | null;
	meta?: RunMeta | null;
	isLocked?: boolean;
	hasDisk?: boolean;
	diskSizeBytes?: number;
	resumable?: boolean;
	hasBundleSnapshot?: boolean;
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
	const meta = indexRunMetadata(entries);
	let { model, provider, thinkingLevel } = meta;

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
		if (
			entry.type === 'time_jump' &&
			typeof entry.from === 'string' &&
			typeof entry.to === 'string'
		) {
			const parsedDelta =
				typeof entry.deltaMs === 'number' && Number.isFinite(entry.deltaMs)
					? entry.deltaMs
					: Math.max(0, Date.parse(entry.to) - Date.parse(entry.from));
			timeline.push({
				kind: 'time_jump',
				jump: {
					id: entry.id ?? `tj-${timeline.length}`,
					from: entry.from,
					to: entry.to,
					deltaMs: parsedDelta,
					note:
						typeof entry.note === 'string' && entry.note.trim()
							? entry.note.trim()
							: undefined,
					evictedCount:
						typeof entry.evictedCount === 'number' ? entry.evictedCount : 0,
				},
			});
			continue;
		}
		if (entry.type !== 'message' || !entry.message) continue;
		if (entry.message.role === 'user') {
			const text = extractTextFromContent(entry.message.content);
			const images = extractImagesFromContent(entry.message.content);
			if (text.trim().length === 0 && images.length === 0) continue;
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
		if (entry.message.role !== 'assistant') continue;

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

		const parsed = parseAssistantBlocks(
			turnId,
			msg.content,
			usage,
			meta.toolResultsById,
			pageMap,
		);
		toolCallCount += parsed.toolCallCount;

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
			blocks: parsed.blocks,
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
		sessionId: meta.sessionId,
		cwd: meta.cwd,
		world: input.meta?.world ?? deriveWorldName(worldJson?.bundlePath),
		hostTimestamp: parseHostTimestamp(input.id),
		guestClock: meta.guestClock,
		guestDurationMs:
			meta.firstTs !== null && meta.lastTs !== null
				? Math.max(0, meta.lastTs - meta.firstTs)
				: null,
		model: input.meta?.model ?? model,
		provider,
		thinkingLevel:
			effectiveThinkingLevel === 'off' && input.meta?.thinking
				? input.meta.thinking
				: effectiveThinkingLevel,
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
		meta: input.meta ?? null,
		isLocked: input.isLocked,
		hasDisk: input.hasDisk,
		diskSizeBytes: input.diskSizeBytes,
		resumable: input.resumable,
		hasBundleSnapshot: input.hasBundleSnapshot,
	};
}
