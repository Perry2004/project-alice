import { applySiteShell } from '../../../../src/world/siteShell.ts';
import type {
	EnchantBuilderDisposition,
	EnchantPhase,
	EnchantReviewIssue,
	EnchantReviewResolution,
	EnchantStepUsage,
	EnchantTimelineEvent,
	EnchantToolCall,
	EnchantTrace,
} from '../types.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseUsage(raw: unknown): EnchantStepUsage | null {
	if (!isRecord(raw)) return null;
	const inputTokens = typeof raw.inputTokens === 'number' ? raw.inputTokens : 0;
	const outputTokens =
		typeof raw.outputTokens === 'number' ? raw.outputTokens : 0;
	const outputDetails = isRecord(raw.outputTokenDetails)
		? raw.outputTokenDetails
		: null;
	const inputDetails = isRecord(raw.inputTokenDetails)
		? raw.inputTokenDetails
		: null;
	const reasoningTokens =
		typeof outputDetails?.reasoningTokens === 'number'
			? outputDetails.reasoningTokens
			: typeof raw.reasoningTokens === 'number'
				? raw.reasoningTokens
				: 0;
	const cacheReadTokens =
		typeof inputDetails?.cacheReadTokens === 'number'
			? inputDetails.cacheReadTokens
			: typeof raw.cachedInputTokens === 'number'
				? raw.cachedInputTokens
				: 0;
	const totalTokens =
		typeof raw.totalTokens === 'number'
			? raw.totalTokens
			: inputTokens + outputTokens;
	return {
		inputTokens,
		outputTokens,
		reasoningTokens,
		cacheReadTokens,
		totalTokens,
	};
}

function summarizeTool(toolName: string, input: unknown): string {
	if (!isRecord(input)) return '';
	if (typeof input.url === 'string') return input.url;
	if (typeof input.host === 'string') return input.host;
	if (typeof input.name === 'string') return input.name;
	if (typeof input.id === 'string') return input.id;
	if (typeof input.external === 'string') return `external=${input.external}`;
	if (typeof input.query === 'string') return `"${input.query}"`;
	if (typeof input.section === 'string') return input.section;
	if (typeof input.verdict === 'string') return input.verdict;
	return toolName === 'validate_bundle' || toolName === 'inspect_draft'
		? ''
		: JSON.stringify(input).slice(0, 90);
}

function parsePhase(raw: unknown): EnchantPhase {
	if (raw === 'review' || raw === 'repair') return raw;
	return 'build';
}

function parseIssues(raw: unknown): EnchantReviewIssue[] {
	if (!Array.isArray(raw)) return [];
	return raw
		.filter((x): x is Record<string, unknown> => isRecord(x))
		.map((x, idx) => ({
			id: String(x.id ?? `I-${idx + 1}`),
			category: String(x.category ?? 'issue'),
			location: String(x.location ?? ''),
			description: String(x.description ?? ''),
		}));
}

function extractHtmlPreview(
	toolName: string,
	input: unknown,
): EnchantToolCall['htmlPreview'] {
	if (!isRecord(input)) return undefined;
	if (
		toolName === 'upsert_seed_page' &&
		typeof input.body === 'string' &&
		input.body.trim().length > 0
	) {
		const ct =
			typeof input.contentType === 'string'
				? input.contentType.toLowerCase()
				: 'text/html';
		if (ct.includes('html')) {
			return {
				html: input.body,
				url: typeof input.url === 'string' ? input.url : undefined,
				title: typeof input.title === 'string' ? input.title : undefined,
				badge:
					typeof input.status === 'number' ? String(input.status) : undefined,
			};
		}
	}
	if (
		toolName === 'upsert_site' &&
		typeof input.shell === 'string' &&
		input.shell.trim().length > 0
	) {
		const host = typeof input.host === 'string' ? input.host : undefined;
		const title = typeof input.title === 'string' ? input.title : host;
		return {
			html: applySiteShell(input.shell, {
				title: title ?? 'Page Title',
				content: '<section><p><em>{{CONTENT}} slot preview</em></p></section>',
			}),
			url: host ? `https://${host}/` : undefined,
			title: title ? `${title} (shell)` : 'Site Shell',
			badge: 'shell',
		};
	}
	return undefined;
}

function deriveWorldName(outPath: string, worldPath: string): string | null {
	const fromOut = outPath
		.split(/[\\/]/)
		.pop()
		?.replace(/\.bundle\.ya?ml$/i, '')
		.replace(/\.ya?ml$/i, '');
	if (fromOut) return fromOut;
	const parts = worldPath.split(/[\\/]/).filter(Boolean);
	return parts.length >= 2 ? (parts[parts.length - 2] ?? null) : null;
}

function parseStepEvent(
	raw: Record<string, unknown>,
	idx: number,
	at: string,
	stepIndex: number,
): Extract<EnchantTimelineEvent, { kind: 'step' }> {
	const resultMap = new Map<string, unknown>();
	if (Array.isArray(raw.toolResults)) {
		for (const r of raw.toolResults) {
			if (isRecord(r) && typeof r.toolCallId === 'string') {
				resultMap.set(r.toolCallId, r.output);
			}
		}
	}
	const toolCalls: EnchantToolCall[] = [];
	if (Array.isArray(raw.toolCalls)) {
		for (const c of raw.toolCalls) {
			if (!isRecord(c) || typeof c.toolName !== 'string') continue;
			const toolCallId =
				typeof c.toolCallId === 'string'
					? c.toolCallId
					: `tc-${idx}-${toolCalls.length}`;
			const output = resultMap.get(toolCallId);
			toolCalls.push({
				toolCallId,
				toolName: c.toolName,
				input: c.input,
				output,
				summary: summarizeTool(c.toolName, c.input),
				isError: isRecord(output) && output.ok === false,
				htmlPreview: extractHtmlPreview(c.toolName, c.input),
			});
		}
	}
	return {
		kind: 'step',
		id: `step-${idx}`,
		at,
		phase: parsePhase(raw.phase),
		step: stepIndex,
		finishReason: typeof raw.finishReason === 'string' ? raw.finishReason : '',
		usage: parseUsage(raw.usage),
		reasoning:
			typeof raw.reasoning === 'string' && raw.reasoning.trim()
				? raw.reasoning
				: null,
		text: typeof raw.text === 'string' && raw.text.trim() ? raw.text : null,
		toolCalls,
	};
}

function parseReviewEvent(
	raw: Record<string, unknown>,
	idx: number,
	at: string,
	auditCount: number,
): Extract<EnchantTimelineEvent, { kind: 'review' }> {
	const verdict = raw.verdict === 'approved' ? 'approved' : 'changes_requested';
	const resolutions: EnchantReviewResolution[] = Array.isArray(raw.resolutions)
		? raw.resolutions
				.filter((x): x is Record<string, unknown> => isRecord(x))
				.map((x) => ({
					issueId: String(x.issueId ?? ''),
					status:
						x.status === 'resolved' || x.status === 'withdrawn'
							? x.status
							: 'open',
					note: String(x.note ?? ''),
				}))
		: [];
	return {
		kind: 'review',
		id: `review-${idx}`,
		at,
		round: typeof raw.round === 'number' ? raw.round : auditCount,
		durationMs: typeof raw.durationMs === 'number' ? raw.durationMs : null,
		verdict,
		summary: typeof raw.summary === 'string' ? raw.summary : '',
		resolutions,
		newIssues: parseIssues(raw.newIssues),
		openIssues: parseIssues(raw.openIssues),
	};
}

function parseBuilderResponseEvent(
	raw: Record<string, unknown>,
	idx: number,
	at: string,
): Extract<EnchantTimelineEvent, { kind: 'builder_response' }> {
	const dispositions: EnchantBuilderDisposition[] = Array.isArray(
		raw.dispositions,
	)
		? raw.dispositions
				.filter((x): x is Record<string, unknown> => isRecord(x))
				.map((x) => ({
					issueId: String(x.issueId ?? ''),
					status: x.status === 'disputed' ? 'disputed' : 'fixed',
					note: String(x.note ?? ''),
				}))
		: [];
	return {
		kind: 'builder_response',
		id: `builder-response-${idx}`,
		at,
		round: typeof raw.round === 'number' ? raw.round : 1,
		changedItems: Array.isArray(raw.changedItems)
			? raw.changedItems.map(String)
			: [],
		summary: typeof raw.summary === 'string' ? raw.summary : '',
		dispositions,
	};
}

function parseCompactEvent(
	raw: Record<string, unknown>,
	idx: number,
	at: string,
): Extract<EnchantTimelineEvent, { kind: 'compact' }> {
	return {
		kind: 'compact',
		id: `compact-${idx}`,
		at,
		phase: parsePhase(raw.phase),
		step: typeof raw.step === 'number' ? raw.step : 0,
		inputTokens: typeof raw.inputTokens === 'number' ? raw.inputTokens : 0,
		threshold: typeof raw.threshold === 'number' ? raw.threshold : 0,
		olderMessages:
			typeof raw.olderMessages === 'number' ? raw.olderMessages : 0,
		recentMessages:
			typeof raw.recentMessages === 'number' ? raw.recentMessages : 0,
		usage: parseUsage(raw.usage),
		summary:
			typeof raw.summary === 'string' && raw.summary.trim()
				? raw.summary
				: null,
	};
}

function parseCompleteEvent(
	raw: Record<string, unknown>,
	idx: number,
	at: string,
	fallbackOutPath: string,
): Extract<EnchantTimelineEvent, { kind: 'complete' }> {
	const counts = isRecord(raw.counts) ? raw.counts : {};
	const validation = isRecord(raw.validation) ? raw.validation : {};
	return {
		kind: 'complete',
		id: `complete-${idx}`,
		at,
		elapsedMs: typeof raw.elapsedMs === 'number' ? raw.elapsedMs : 0,
		outPath: typeof raw.outPath === 'string' ? raw.outPath : fallbackOutPath,
		counts: {
			sites: typeof counts.sites === 'number' ? counts.sites : 0,
			lore: typeof counts.lore === 'number' ? counts.lore : 0,
			home: typeof counts.home === 'number' ? counts.home : 0,
			pages: typeof counts.pages === 'number' ? counts.pages : 0,
		},
		external: typeof raw.external === 'string' ? raw.external : 'unreachable',
		auditPassed: Boolean(raw.auditPassed),
		warnings: Array.isArray(validation.warnings)
			? validation.warnings.map(String)
			: [],
	};
}

export function parseEnchantTrace(input: {
	id: string;
	entries: unknown[];
	rawJsonl: string;
}): EnchantTrace {
	let worldPath = '';
	let outPath = '';
	let sourceHash = '';
	let title = '';
	let clock = '';
	let timestamp = '';
	let model = 'unknown';
	let thinkingLevel = 'low';
	let systemPrompt = '';
	let userPrompt = '';
	let status: 'complete' | 'error' | 'incomplete' = 'incomplete';
	let auditPassed: boolean | null = null;
	let elapsedMs: number | null = null;
	let stepCount = 0;
	let toolCallCount = 0;
	let auditCount = 0;
	let compactionCount = 0;
	let totalTokens = 0;
	let reasoningTokens = 0;

	const events: EnchantTimelineEvent[] = [];

	input.entries.forEach((raw, idx) => {
		if (!isRecord(raw) || typeof raw.type !== 'string') return;
		const at = typeof raw.at === 'string' ? raw.at : '';
		if (!timestamp && at) timestamp = at;

		if (raw.type === 'start' || raw.type === 'resume') {
			if (typeof raw.worldPath === 'string') worldPath = raw.worldPath;
			if (typeof raw.outPath === 'string') outPath = raw.outPath;
			if (typeof raw.sourceHash === 'string') sourceHash = raw.sourceHash;
			if (typeof raw.title === 'string') title = raw.title;
			if (typeof raw.now === 'string') clock = raw.now;
			if (typeof raw.model === 'string') model = raw.model;
			if (typeof raw.thinking === 'string') thinkingLevel = raw.thinking;
			if (typeof raw.systemPrompt === 'string') systemPrompt = raw.systemPrompt;
			if (typeof raw.userPrompt === 'string') userPrompt = raw.userPrompt;
			if (raw.type === 'resume') {
				status = 'incomplete';
				elapsedMs = null;
				for (let i = events.length - 1; i >= 0; i--) {
					if (events[i]?.kind === 'error') {
						events.splice(i, 1);
					}
				}
			}
			return;
		}
		if (raw.type === 'step') {
			const ev = parseStepEvent(raw, idx, at, stepCount);
			stepCount += 1;
			toolCallCount += ev.toolCalls.length;
			if (ev.usage) {
				totalTokens += ev.usage.totalTokens;
				reasoningTokens += ev.usage.reasoningTokens;
			}
			events.push(ev);
			return;
		}
		if (raw.type === 'review') {
			auditCount += 1;
			const ev = parseReviewEvent(raw, idx, at, auditCount);
			auditPassed = ev.verdict === 'approved';
			events.push(ev);
			return;
		}
		if (raw.type === 'builder_response') {
			events.push(parseBuilderResponseEvent(raw, idx, at));
			return;
		}
		if (raw.type === 'compact') {
			compactionCount += 1;
			const ev = parseCompactEvent(raw, idx, at);
			if (ev.usage) {
				totalTokens += ev.usage.totalTokens;
				reasoningTokens += ev.usage.reasoningTokens;
			}
			events.push(ev);
			return;
		}
		if (raw.type === 'complete') {
			status = 'complete';
			elapsedMs = typeof raw.elapsedMs === 'number' ? raw.elapsedMs : null;
			auditPassed =
				typeof raw.auditPassed === 'boolean' ? raw.auditPassed : auditPassed;
			events.push(parseCompleteEvent(raw, idx, at, outPath));
			return;
		}
		if (raw.type === 'error') {
			status = 'error';
			elapsedMs = typeof raw.elapsedMs === 'number' ? raw.elapsedMs : null;
			events.push({
				kind: 'error',
				id: `error-${idx}`,
				at,
				elapsedMs,
				message:
					typeof raw.message === 'string' ? raw.message : 'Enchantment failed.',
			});
		}
	});

	const world = deriveWorldName(outPath, worldPath);
	return {
		id: input.id,
		world,
		worldPath,
		outPath,
		sourceHash,
		title: title || world || input.id,
		clock,
		timestamp,
		model,
		thinkingLevel,
		systemPrompt,
		userPrompt,
		status,
		auditPassed,
		elapsedMs,
		stepCount,
		toolCallCount,
		auditCount,
		compactionCount,
		totalTokens,
		reasoningTokens,
		events,
		rawJsonl: input.rawJsonl,
	};
}
