import { readFileSync, rmSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import type { RunWorldState } from '../../world/types.ts';
import type { ActiveRunState } from '../jobs/runJob.ts';
import { isFile, listIds, parseJsonlLines, REPO_ROOT } from './fs.ts';

type RawWorldJson = Partial<RunWorldState>;

export function readWorldJson(runId: string): {
	hasWorldJson: boolean;
	worldJson: RawWorldJson | null;
} {
	const worldJsonPath = resolve(
		REPO_ROOT,
		'.alice/runs',
		`${runId}.world.json`,
	);
	if (!isFile(worldJsonPath)) return { hasWorldJson: false, worldJson: null };
	try {
		return {
			hasWorldJson: true,
			worldJson: JSON.parse(
				readFileSync(worldJsonPath, 'utf8'),
			) as RawWorldJson,
		};
	} catch {
		return { hasWorldJson: true, worldJson: null };
	}
}

export function listRunIds(active: ActiveRunState | null): string[] {
	const ids = listIds(resolve(REPO_ROOT, '.alice/runs'), '.jsonl');
	if (active && active.status !== 'ended' && !ids.includes(active.runId)) {
		ids.push(active.runId);
	}
	ids.sort((a, b) => b.localeCompare(a));
	return ids;
}

export function summarizeRun(runId: string, active: ActiveRunState | null) {
	const jsonlPath = resolve(REPO_ROOT, '.alice/runs', `${runId}.jsonl`);
	const entries = isFile(jsonlPath)
		? parseJsonlLines(readFileSync(jsonlPath, 'utf8'))
		: [];
	const { hasWorldJson, worldJson } = readWorldJson(runId);

	let model: string | null = null;
	let thinkingLevel: string | null = null;
	let turnCount = 0;
	let toolCallCount = 0;
	let totalTokens = 0;
	let reasoningTokens = 0;
	let hasThinkingText = false;
	let promptPreview = '';
	let firstGuestTs: number | null = null;
	let lastGuestTs: number | null = null;
	let guestClock: string | null = null;

	for (const entry of entries) {
		if (entry.timestamp) {
			const ms = Date.parse(entry.timestamp);
			if (!Number.isNaN(ms)) {
				if (firstGuestTs === null || ms < firstGuestTs) {
					firstGuestTs = ms;
					guestClock = entry.timestamp;
				}
				if (lastGuestTs === null || ms > lastGuestTs) lastGuestTs = ms;
			}
		}

		if (entry.type === 'model_change' && entry.modelId) {
			model = entry.modelId;
		} else if (entry.type === 'thinking_level_change' && entry.thinkingLevel) {
			thinkingLevel = entry.thinkingLevel;
		} else if (entry.type === 'message' && entry.message) {
			const msg = entry.message;
			if (msg.role === 'user' && !promptPreview) {
				if (typeof msg.content === 'string') {
					promptPreview = msg.content.slice(0, 180);
				} else if (Array.isArray(msg.content)) {
					const textPart = msg.content.find(
						(p): p is { type: string; text?: string } =>
							typeof p === 'object' &&
							p !== null &&
							(p as { type?: string }).type === 'text',
					);
					if (typeof textPart?.text === 'string') {
						promptPreview = textPart.text.slice(0, 180);
					}
				}
			} else if (msg.role === 'assistant') {
				turnCount += 1;
				if (msg.model) model = msg.model;
				if (msg.thinkingLevel) thinkingLevel = msg.thinkingLevel;
				totalTokens += msg.usage?.totalTokens ?? 0;
				reasoningTokens += msg.usage?.reasoning ?? 0;
				if (Array.isArray(msg.content)) {
					for (const part of msg.content) {
						if (typeof part !== 'object' || part === null) continue;
						const typed = part as { type?: string; thinking?: string };
						if (typed.type === 'toolCall') toolCallCount += 1;
						if (
							typed.type === 'thinking' &&
							typeof typed.thinking === 'string' &&
							typed.thinking.trim().length > 0
						) {
							hasThinkingText = true;
						}
					}
				}
			}
		}
	}

	const hostMatch = runId.match(
		/^(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2}\.\d+Z)/,
	);
	const hostTimestamp = hostMatch
		? `${hostMatch[1]}:${hostMatch[2]}:${hostMatch[3]}`
		: null;
	const world =
		typeof worldJson?.bundlePath === 'string' && worldJson.bundlePath
			? basename(worldJson.bundlePath)
					.replace(/\.bundle\.ya?ml$/i, '')
					.replace(/\.ya?ml$/i, '') || null
			: null;

	const effectiveThinkingLevel =
		(thinkingLevel ?? 'off') === 'off' &&
		(hasThinkingText || reasoningTokens > 0)
			? 'default'
			: (thinkingLevel ?? 'off');

	const isActive = active?.runId === runId && active.status !== 'ended';

	return {
		id: runId,
		world: world ?? (isActive ? active.world : null),
		timestamp:
			hostTimestamp ?? guestClock ?? (isActive ? active.startedAt : ''),
		guestClock,
		model: model ?? (isActive ? active.model : 'unknown'),
		thinkingLevel: isActive ? active.thinking : effectiveThinkingLevel,
		hasThinkingText,
		guestDurationMs:
			firstGuestTs !== null && lastGuestTs !== null
				? Math.max(0, lastGuestTs - firstGuestTs)
				: null,
		turnCount,
		toolCallCount,
		totalTokens,
		reasoningTokens,
		coldMisses: worldJson?.coldRenders ?? 0,
		hasWorldJson,
		promptPreview,
		liveStatus: isActive ? active.status : undefined,
	};
}

export function readRunDetail(runId: string, active: ActiveRunState | null) {
	const jsonlPath = resolve(REPO_ROOT, '.alice/runs', `${runId}.jsonl`);
	const isActive = active?.runId === runId && active.status !== 'ended';
	if (!isFile(jsonlPath) && !isActive) return null;

	const rawJsonl = isFile(jsonlPath) ? readFileSync(jsonlPath, 'utf8') : '';
	const { worldJson } = readWorldJson(runId);
	return {
		id: runId,
		entries: parseJsonlLines(rawJsonl),
		worldJson,
		activeRun: isActive ? active : null,
	};
}

export function deleteRunFiles(runId: string): boolean {
	const jsonlPath = resolve(REPO_ROOT, '.alice/runs', `${runId}.jsonl`);
	const worldPath = resolve(REPO_ROOT, '.alice/runs', `${runId}.world.json`);
	if (!isFile(jsonlPath) && !isFile(worldPath)) return false;
	rmSync(jsonlPath, { force: true });
	rmSync(worldPath, { force: true });
	return true;
}
