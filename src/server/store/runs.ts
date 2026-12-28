import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import {
	deleteRunDisk,
	deleteRunStorage,
	getRunDiskSizeBytes,
	hasRunDisk,
	isRegularFile,
	isRunLocked,
	listAllRunIds,
	resolveRunPaths,
} from '../../runs/layout.ts';
import {
	hasBundleSnapshot,
	isRunResumable,
	readRunMeta,
} from '../../runs/meta.ts';
import type { RunWorldState } from '../../world/types.ts';
import type { ActiveRunState } from '../jobs/runJob.ts';
import { parseJsonlLines, REPO_ROOT } from './fs.ts';

type RawWorldJson = Partial<RunWorldState>;

const runsRoot = () => resolve(REPO_ROOT, '.alice/runs');

export function readWorldJson(runId: string): {
	hasWorldJson: boolean;
	worldJson: RawWorldJson | null;
} {
	const paths = resolveRunPaths(runId, runsRoot());
	if (!paths || !isRegularFile(paths.worldPath)) {
		return { hasWorldJson: false, worldJson: null };
	}
	try {
		return {
			hasWorldJson: true,
			worldJson: JSON.parse(
				readFileSync(paths.worldPath, 'utf8'),
			) as RawWorldJson,
		};
	} catch {
		return { hasWorldJson: true, worldJson: null };
	}
}

export function listRunIds(active: ActiveRunState | null): string[] {
	const ids = listAllRunIds(runsRoot());
	if (active && active.status !== 'ended' && !ids.includes(active.runId)) {
		ids.push(active.runId);
	}
	ids.sort((a, b) => b.localeCompare(a));
	return ids;
}

export function summarizeRun(runId: string, active: ActiveRunState | null) {
	const root = runsRoot();
	const paths = resolveRunPaths(runId, root);
	const entries =
		paths && isRegularFile(paths.sessionPath)
			? parseJsonlLines(readFileSync(paths.sessionPath, 'utf8'))
			: [];
	const { hasWorldJson, worldJson } = readWorldJson(runId);
	const meta = readRunMeta(runId, root);
	const hasDisk = hasRunDisk(runId, root);
	const diskSizeBytes = hasDisk ? getRunDiskSizeBytes(runId, root) : 0;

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
	const worldFromBundle =
		typeof worldJson?.bundlePath === 'string' && worldJson.bundlePath
			? basename(worldJson.bundlePath)
					.replace(/\.bundle\.ya?ml$/i, '')
					.replace(/\.ya?ml$/i, '') || null
			: null;
	const world = meta?.world ?? worldFromBundle;

	const effectiveThinkingLevel =
		(thinkingLevel ?? 'off') === 'off' &&
		(hasThinkingText || reasoningTokens > 0)
			? 'default'
			: (thinkingLevel ?? meta?.thinking ?? 'off');

	const isActive = active?.runId === runId && active.status !== 'ended';
	const isLocked = isRunLocked(runId, root);

	return {
		id: runId,
		world: world ?? (isActive ? active.world : null),
		timestamp:
			hostTimestamp ??
			meta?.createdAt ??
			guestClock ??
			(isActive ? active.startedAt : ''),
		guestClock,
		model: meta?.model ?? model ?? (isActive ? active.model : 'unknown'),
		worldModel: meta?.worldModel ?? (isActive ? active.worldModel : undefined),
		decisionModel:
			meta?.decisionModel ?? (isActive ? active.decisionModel : undefined),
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
		promptPreview: promptPreview || (meta?.prompt?.slice(0, 180) ?? ''),
		liveStatus: isActive ? active.status : undefined,
		runStatus: meta?.status,
		isLocked,
		hasDisk,
		diskSizeBytes,
		resumable: !isActive && !isLocked && isRunResumable(meta, hasDisk),
		hasBundleSnapshot: hasBundleSnapshot(runId, root),
	};
}

export function readRunDetail(runId: string, active: ActiveRunState | null) {
	const root = runsRoot();
	const paths = resolveRunPaths(runId, root);
	const isActive = active?.runId === runId && active.status !== 'ended';
	if (!paths && !isActive) return null;

	const rawJsonl =
		paths && isRegularFile(paths.sessionPath)
			? readFileSync(paths.sessionPath, 'utf8')
			: '';
	const { worldJson } = readWorldJson(runId);
	const meta = readRunMeta(runId, root);
	const hasDisk = hasRunDisk(runId, root);
	const diskSizeBytes = hasDisk ? getRunDiskSizeBytes(runId, root) : 0;
	const isLocked = isRunLocked(runId, root);

	return {
		id: runId,
		entries: parseJsonlLines(rawJsonl),
		worldJson,
		activeRun: isActive ? active : null,
		meta,
		isLocked,
		hasDisk,
		diskSizeBytes,
		resumable: !isActive && !isLocked && isRunResumable(meta, hasDisk),
		hasBundleSnapshot: hasBundleSnapshot(runId, root),
	};
}

export function deleteRunFiles(runId: string): boolean {
	return deleteRunStorage(runId, runsRoot());
}

export function freeRunDisk(runId: string): boolean {
	return deleteRunDisk(runId, runsRoot());
}
