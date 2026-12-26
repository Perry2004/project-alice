import type {
	EnrichStepUsage,
	EnrichTimelineEvent,
	EnrichToolCall,
	EnrichTrace,
} from './types.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseUsage(raw: unknown): EnrichStepUsage | null {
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
	return toolName === 'validate_bundle' || toolName === 'inspect_draft'
		? ''
		: JSON.stringify(input).slice(0, 90);
}

function extractHtmlPreview(
	toolName: string,
	input: unknown,
): EnrichToolCall['htmlPreview'] {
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
			html: input.shell
				.replaceAll('{{TITLE}}', title ?? 'Page Title')
				.replaceAll(
					'{{CONTENT}}',
					'<section><p><em>{{CONTENT}} slot preview</em></p></section>',
				),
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

export function parseEnrichTrace(input: {
	id: string;
	entries: unknown[];
	rawJsonl: string;
}): EnrichTrace {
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

	const events: EnrichTimelineEvent[] = [];

	input.entries.forEach((raw, idx) => {
		if (!isRecord(raw) || typeof raw.type !== 'string') return;
		const at = typeof raw.at === 'string' ? raw.at : '';
		if (!timestamp && at) timestamp = at;

		if (raw.type === 'start') {
			if (typeof raw.worldPath === 'string') worldPath = raw.worldPath;
			if (typeof raw.outPath === 'string') outPath = raw.outPath;
			if (typeof raw.sourceHash === 'string') sourceHash = raw.sourceHash;
			if (typeof raw.title === 'string') title = raw.title;
			if (typeof raw.now === 'string') clock = raw.now;
			if (typeof raw.model === 'string') model = raw.model;
			if (typeof raw.thinking === 'string') thinkingLevel = raw.thinking;
			if (typeof raw.systemPrompt === 'string') systemPrompt = raw.systemPrompt;
			if (typeof raw.userPrompt === 'string') userPrompt = raw.userPrompt;
			return;
		}

		if (raw.type === 'step') {
			stepCount += 1;
			const usage = parseUsage(raw.usage);
			if (usage) {
				totalTokens += usage.totalTokens;
				reasoningTokens += usage.reasoningTokens;
			}
			const resultMap = new Map<string, unknown>();
			if (Array.isArray(raw.toolResults)) {
				for (const r of raw.toolResults) {
					if (isRecord(r) && typeof r.toolCallId === 'string') {
						resultMap.set(r.toolCallId, r.output);
					}
				}
			}
			const toolCalls: EnrichToolCall[] = [];
			if (Array.isArray(raw.toolCalls)) {
				for (const c of raw.toolCalls) {
					if (!isRecord(c) || typeof c.toolName !== 'string') continue;
					const toolCallId =
						typeof c.toolCallId === 'string'
							? c.toolCallId
							: `tc-${idx}-${toolCalls.length}`;
					const output = resultMap.get(toolCallId);
					const isError = isRecord(output) && output.ok === false;
					toolCalls.push({
						toolCallId,
						toolName: c.toolName,
						input: c.input,
						output,
						summary: summarizeTool(c.toolName, c.input),
						isError,
						htmlPreview: extractHtmlPreview(c.toolName, c.input),
					});
				}
			}
			toolCallCount += toolCalls.length;
			events.push({
				kind: 'step',
				id: `step-${idx}`,
				at,
				phase: raw.phase === 'repair' ? 'repair' : 'build',
				step: typeof raw.step === 'number' ? raw.step : stepCount - 1,
				finishReason:
					typeof raw.finishReason === 'string' ? raw.finishReason : '',
				usage,
				reasoning:
					typeof raw.reasoning === 'string' && raw.reasoning.trim()
						? raw.reasoning
						: null,
				text: typeof raw.text === 'string' && raw.text.trim() ? raw.text : null,
				toolCalls,
			});
			return;
		}

		if (raw.type === 'audit') {
			auditCount += 1;
			const usage = parseUsage(raw.usage);
			if (usage) {
				totalTokens += usage.totalTokens;
				reasoningTokens += usage.reasoningTokens;
			}
			const res = isRecord(raw.result) ? raw.result : {};
			const passed = Boolean(res.passed);
			auditPassed = passed;
			const issues = Array.isArray(res.issues)
				? res.issues
						.filter((x): x is Record<string, unknown> => isRecord(x))
						.map((x) => ({
							category: String(x.category ?? 'issue'),
							location: String(x.location ?? ''),
							description: String(x.description ?? ''),
						}))
				: [];
			events.push({
				kind: 'audit',
				id: `audit-${idx}`,
				at,
				pass: typeof raw.pass === 'number' ? raw.pass : auditCount,
				durationMs: typeof raw.durationMs === 'number' ? raw.durationMs : null,
				usage,
				reasoning:
					typeof raw.reasoning === 'string' && raw.reasoning.trim()
						? raw.reasoning
						: null,
				passed,
				issues,
			});
			return;
		}

		if (raw.type === 'compact') {
			compactionCount += 1;
			const usage = parseUsage(raw.usage);
			if (usage) {
				totalTokens += usage.totalTokens;
				reasoningTokens += usage.reasoningTokens;
			}
			events.push({
				kind: 'compact',
				id: `compact-${idx}`,
				at,
				phase: raw.phase === 'repair' ? 'repair' : 'build',
				step: typeof raw.step === 'number' ? raw.step : 0,
				inputTokens: typeof raw.inputTokens === 'number' ? raw.inputTokens : 0,
				threshold: typeof raw.threshold === 'number' ? raw.threshold : 0,
				olderMessages:
					typeof raw.olderMessages === 'number' ? raw.olderMessages : 0,
				recentMessages:
					typeof raw.recentMessages === 'number' ? raw.recentMessages : 0,
				usage,
				summary:
					typeof raw.summary === 'string' && raw.summary.trim()
						? raw.summary
						: null,
			});
			return;
		}

		if (raw.type === 'complete') {
			status = 'complete';
			elapsedMs = typeof raw.elapsedMs === 'number' ? raw.elapsedMs : null;
			auditPassed =
				typeof raw.auditPassed === 'boolean' ? raw.auditPassed : auditPassed;
			const counts = isRecord(raw.counts) ? raw.counts : {};
			const validation = isRecord(raw.validation) ? raw.validation : {};
			events.push({
				kind: 'complete',
				id: `complete-${idx}`,
				at,
				elapsedMs: elapsedMs ?? 0,
				outPath: typeof raw.outPath === 'string' ? raw.outPath : outPath,
				counts: {
					sites: typeof counts.sites === 'number' ? counts.sites : 0,
					lore: typeof counts.lore === 'number' ? counts.lore : 0,
					home: typeof counts.home === 'number' ? counts.home : 0,
					pages: typeof counts.pages === 'number' ? counts.pages : 0,
				},
				external:
					typeof raw.external === 'string' ? raw.external : 'unreachable',
				auditPassed: Boolean(raw.auditPassed),
				warnings: Array.isArray(validation.warnings)
					? validation.warnings.map(String)
					: [],
			});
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
					typeof raw.message === 'string' ? raw.message : 'Enrichment failed.',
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
