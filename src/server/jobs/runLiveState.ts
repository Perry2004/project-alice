import { type PiJsonEvent, summarizeToolArgs } from '../../agent.ts';
import type { ThinkingLevel } from '../../config.ts';
import type {
	WorldActivityEvent,
	WorldActivityStage,
} from '../../world/index.ts';
import type { DecisionAction, DecisionSource } from '../../world/schema.ts';

export interface ActiveRunState {
	runId: string;
	world: string;
	bundlePath: string;
	model: string;
	worldModel: string;
	decisionModel: string;
	thinking: ThinkingLevel;
	status: 'booting' | 'idle' | 'running' | 'ended' | 'error';
	vmPaused?: boolean;
	vmPauseDetail?: string;
	vmPausedSince?: number;
	error?: string;
	startedAt: string;
	lastActivityAt: number;
	idleTimeoutMs: number;
	worldClockMs?: number;
	worldClockSyncedAt?: number;
}

export interface LiveToolItem {
	id: string;
	name: string;
	summary: string;
	args?: Record<string, unknown>;
	result?: unknown;
	status: 'running' | 'done' | 'error';
	durationMs?: number;
}

export interface LiveWorldEvent {
	id: string;
	method: string;
	url: string;
	status: 'running' | 'done';
	stage?: WorldActivityStage;
	action?: DecisionAction;
	source?: DecisionSource;
	durationMs?: number;
	reason?: string;
	at?: string;
	toolCallId?: string;
}

export type LiveTurnBlock =
	| { type: 'thinking'; id: string; text: string }
	| { type: 'text'; id: string; text: string }
	| { type: 'tool'; id: string; toolId: string }
	| { type: 'world'; id: string; worldId: string };

export interface LiveRetryState {
	attempt: number;
	maxAttempts?: number;
	delayMs?: number;
	errorMessage?: string;
}

export interface LiveTurnSnapshot {
	userPrompt: string | null;
	thinking: string;
	text: string;
	tools: LiveToolItem[];
	worldEvents: LiveWorldEvent[];
	blocks: LiveTurnBlock[];
	retry?: LiveRetryState | null;
}

export type RunStreamEvent =
	| { type: 'snapshot'; state: ActiveRunState; liveTurn: LiveTurnSnapshot }
	| { type: 'state'; state: ActiveRunState }
	| { type: 'user_prompt'; text: string; at: string }
	| { type: 'pi'; event: PiJsonEvent }
	| { type: 'world'; event: WorldActivityEvent & { toolCallId?: string } }
	| { type: 'sync' }
	| { type: 'ended'; reason?: string }
	| { type: 'error'; message: string };

export function createLiveTurn(
	userPrompt: string | null = null,
): LiveTurnSnapshot {
	return {
		userPrompt,
		thinking: '',
		text: '',
		tools: [],
		worldEvents: [],
		blocks: [],
		retry: null,
	};
}

export function cloneLiveTurn(liveTurn: LiveTurnSnapshot): LiveTurnSnapshot {
	return {
		...liveTurn,
		tools: liveTurn.tools.map((t) => ({ ...t })),
		worldEvents: liveTurn.worldEvents.map((w) => ({ ...w })),
		blocks: liveTurn.blocks.map((b) => ({ ...b })),
	};
}

function appendLiveTextBlock(
	liveTurn: LiveTurnSnapshot,
	type: 'thinking' | 'text',
	delta: string,
): void {
	const last = liveTurn.blocks[liveTurn.blocks.length - 1];
	if (last && last.type === type) {
		last.text += delta;
	} else {
		liveTurn.blocks.push({
			type,
			id: `${type}-${liveTurn.blocks.length}`,
			text: delta,
		});
	}
}

function scoreToolUrlMatch(urlStr: string, tool: LiveToolItem): number {
	const command = tool.args?.['command'];
	const haystack =
		typeof command === 'string'
			? command
			: tool.args
				? `${tool.summary} ${JSON.stringify(tool.args)}`
				: tool.summary;
	if (!haystack) return 0;
	const trimmedUrl = urlStr.replace(/\/+$/, '');
	if (
		haystack.includes(urlStr) ||
		(trimmedUrl && haystack.includes(trimmedUrl))
	) {
		return 3;
	}
	try {
		const parsed = new URL(urlStr);
		const hostPath = `${parsed.host}${parsed.pathname}`.replace(/\/+$/, '');
		if (parsed.pathname !== '/' && haystack.includes(hostPath)) {
			return 2;
		}
		if (haystack.includes(parsed.host)) {
			return 1;
		}
	} catch {
		// ignore invalid url
	}
	return 0;
}

function scoreSearchToolMatch(urlStr: string, tool: LiveToolItem): number {
	if (tool.name !== 'web_search') return 0;
	try {
		const parsed = new URL(urlStr);
		const q = parsed.searchParams.get('q')?.trim().toLowerCase() ?? '';
		const domain =
			parsed.searchParams.get('domain')?.trim().toLowerCase() ?? '';
		const toolQuery =
			typeof tool.args?.['query'] === 'string'
				? tool.args['query'].replace(/\s+/g, ' ').trim().toLowerCase()
				: '';
		const toolDomain =
			typeof tool.args?.['domain'] === 'string'
				? tool.args['domain']
						.trim()
						.toLowerCase()
						.replace(/^www\./, '')
				: '';
		if (q && toolQuery === q) {
			if (!domain && !toolDomain) return 4;
			if (domain && toolDomain === domain) return 4;
			return 3;
		}
		if (q && toolQuery && (toolQuery.includes(q) || q.includes(toolQuery))) {
			return 2;
		}
	} catch {
		// ignore invalid url
	}
	return 1;
}

function findTriggeringToolId(
	tools: LiveToolItem[],
	url: string,
	method: string,
): string | undefined {
	const isSearch = method.toUpperCase() === 'SEARCH';
	const scoreTool = (tool: LiveToolItem) =>
		isSearch ? scoreSearchToolMatch(url, tool) : scoreToolUrlMatch(url, tool);
	const running = tools.filter((t) => t.status === 'running');
	if (running.length > 0) {
		let best: { id: string; score: number } | undefined;
		for (const tool of running) {
			const score = scoreTool(tool);
			if (score > 0 && (!best || score > best.score)) {
				best = { id: tool.id, score };
			}
		}
		if (best) return best.id;
		return isSearch
			? ([...running].reverse().find((t) => t.name === 'web_search')?.id ??
					running[running.length - 1]?.id)
			: running[running.length - 1]?.id;
	}
	let bestDone: { id: string; score: number } | undefined;
	for (let i = tools.length - 1; i >= 0; i--) {
		const tool = tools[i];
		if (!tool) continue;
		const score = scoreTool(tool);
		if (score >= 2 && (!bestDone || score > bestDone.score)) {
			bestDone = { id: tool.id, score };
		}
	}
	return bestDone?.id;
}

const STAGE_LABELS: Record<WorldActivityStage, string> = {
	fetching: 'Fetching',
	routing: 'Routing',
	augmenting: 'Augmenting',
	generating: 'Generating',
	mutating: 'Mutating',
	searching: 'Searching',
};

export function formatPauseDetail(item: {
	stage?: WorldActivityStage;
	url: string;
}): string {
	const label = item.stage ? STAGE_LABELS[item.stage] : 'Processing';
	return `${label} ${item.url}`;
}

export function latestPauseDetail(
	liveTurn: LiveTurnSnapshot,
): string | undefined {
	const running = [...liveTurn.worldEvents]
		.reverse()
		.find((ev) => ev.status === 'running');
	return running ? formatPauseDetail(running) : undefined;
}

export function applyWorldActivityToLiveTurn(
	liveTurn: LiveTurnSnapshot,
	event: WorldActivityEvent,
): string | undefined {
	const list = liveTurn.worldEvents;
	const existing = list.find((item) => item.id === event.id);
	let resolvedToolCallId = existing?.toolCallId;
	if (event.phase === 'stage') {
		if (existing) {
			existing.stage = event.stage;
			existing.status = 'running';
		} else {
			const toolCallId = findTriggeringToolId(
				liveTurn.tools,
				event.url,
				event.method,
			);
			resolvedToolCallId = toolCallId;
			list.push({
				id: event.id,
				method: event.method,
				url: event.url,
				status: 'running',
				stage: event.stage,
				toolCallId,
			});
			if (!toolCallId) {
				liveTurn.blocks.push({
					type: 'world',
					id: `world-${event.id}`,
					worldId: event.id,
				});
			}
		}
		return resolvedToolCallId;
	}

	if (existing) {
		existing.status = 'done';
		existing.action = event.action;
		existing.source = event.source;
		existing.durationMs = event.durationMs;
		existing.reason = event.reason;
		existing.at = event.at;
	} else {
		const toolCallId = findTriggeringToolId(
			liveTurn.tools,
			event.url,
			event.method,
		);
		resolvedToolCallId = toolCallId;
		list.push({
			id: event.id,
			method: event.method,
			url: event.url,
			status: 'done',
			action: event.action,
			source: event.source,
			durationMs: event.durationMs,
			reason: event.reason,
			at: event.at,
			toolCallId,
		});
		if (!toolCallId) {
			liveTurn.blocks.push({
				type: 'world',
				id: `world-${event.id}`,
				worldId: event.id,
			});
		}
	}
	return resolvedToolCallId;
}

export function applyPiEventToLiveTurn(
	liveTurn: LiveTurnSnapshot,
	event: PiJsonEvent,
): void {
	switch (event.type) {
		case 'turn_start':
			liveTurn.retry = null;
			break;
		case 'auto_retry_start':
			liveTurn.retry = {
				attempt: typeof event.attempt === 'number' ? event.attempt : 1,
				maxAttempts:
					typeof event.maxAttempts === 'number' ? event.maxAttempts : undefined,
				delayMs: typeof event.delayMs === 'number' ? event.delayMs : undefined,
				errorMessage: event.errorMessage,
			};
			break;
		case 'message_update': {
			liveTurn.retry = null;
			const sub = event.assistantMessageEvent;
			if (sub?.type === 'thinking_delta' && typeof sub.delta === 'string') {
				liveTurn.thinking += sub.delta;
				appendLiveTextBlock(liveTurn, 'thinking', sub.delta);
			} else if (sub?.type === 'text_delta' && typeof sub.delta === 'string') {
				liveTurn.text += sub.delta;
				appendLiveTextBlock(liveTurn, 'text', sub.delta);
			}
			break;
		}
		case 'tool_execution_start': {
			const name = event.toolName ?? 'tool';
			const id = event.toolCallId ?? `t-${liveTurn.tools.length}`;
			liveTurn.tools.push({
				id,
				name,
				summary: summarizeToolArgs(name, event.args),
				args: event.args,
				status: 'running',
			});
			liveTurn.blocks.push({
				type: 'tool',
				id: `tool-${id}`,
				toolId: id,
			});
			break;
		}
		case 'tool_execution_end': {
			const target = event.toolCallId
				? liveTurn.tools.find((t) => t.id === event.toolCallId)
				: [...liveTurn.tools].reverse().find((t) => t.status === 'running');
			if (target) {
				target.status = event.isError ? 'error' : 'done';
				target.durationMs = event.durationMs;
				target.result = event.result;
			}
			break;
		}
	}
}
