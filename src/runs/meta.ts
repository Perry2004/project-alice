import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { THINKING_LEVELS, type ThinkingLevel } from '../config.ts';
import {
	RunWorldStateSchema,
	type TimeJumpRecord,
	type WorldBundle,
	WorldBundleSchema,
} from '../world/schema.ts';
import {
	ensureRunDir,
	isRegularFile,
	resolveRunPaths,
	writeFileAtomic,
} from './layout.ts';
import { appendTimeJumpEntry, hasTimeJumpEntry } from './sessionSync.ts';

export const RunStatusSchema = z.enum(['running', 'ended', 'error']);
export type RunStatus = z.infer<typeof RunStatusSchema>;

export const WorldSourceChoiceSchema = z.enum(['snapshot', 'latest']);
export type WorldSourceChoice = z.infer<typeof WorldSourceChoiceSchema>;

export const RunVmMetaSchema = z.object({
	username: z.string(),
	hostname: z.string(),
	inferenceUrl: z.string(),
	modelAlias: z.string(),
});

export const RunMetaSchema = z.object({
	version: z.literal(1),
	runId: z.string(),
	status: RunStatusSchema,
	world: z.string(),
	worldPath: z.string().optional(),
	bundlePath: z.string(),
	prompt: z.string().optional(),
	model: z.string(),
	worldModel: z.string(),
	decisionModel: z.string(),
	thinking: z.enum(THINKING_LEVELS),
	vm: RunVmMetaSchema,
	createdAt: z.string(),
	endedAt: z.string().optional(),
	lastWorldClockMs: z.number().optional(),
	resumeCount: z.number().int().nonnegative().optional(),
	worldSource: WorldSourceChoiceSchema.optional(),
	piSessionFile: z.string().optional(),
	piSyncedBytes: z.number().int().nonnegative().optional(),
	error: z.string().optional(),
});

export type RunMeta = z.infer<typeof RunMetaSchema>;

export function redactSecrets(
	text: string,
	secrets: readonly (string | undefined)[],
): string {
	let out = text;
	for (const secret of secrets) {
		if (secret && secret.length > 0) {
			out = out.replaceAll(secret, '[redacted]');
		}
	}
	return out;
}

export interface CreateRunMetaInput {
	runId: string;
	world: string;
	worldPath?: string;
	bundlePath: string;
	prompt?: string;
	model: string;
	worldModel: string;
	decisionModel: string;
	thinking: ThinkingLevel;
	vm: {
		username: string;
		hostname: string;
		inferenceUrl: string;
		modelAlias: string;
	};
	lastWorldClockMs?: number;
}

export function createRunMeta(input: CreateRunMetaInput): RunMeta {
	return {
		version: 1,
		runId: input.runId,
		status: 'running',
		world: input.world,
		...(input.worldPath ? { worldPath: input.worldPath } : {}),
		bundlePath: input.bundlePath,
		...(input.prompt ? { prompt: input.prompt } : {}),
		model: input.model,
		worldModel: input.worldModel,
		decisionModel: input.decisionModel,
		thinking: input.thinking,
		vm: input.vm,
		createdAt: new Date().toISOString(),
		...(input.lastWorldClockMs !== undefined
			? { lastWorldClockMs: input.lastWorldClockMs }
			: {}),
		resumeCount: 0,
		worldSource: 'snapshot',
	};
}

export function writeRunMeta(
	runId: string,
	meta: RunMeta,
	runsDir = '.alice/runs',
): void {
	const paths = ensureRunDir(runId, runsDir);
	writeFileAtomic(paths.metaPath, `${JSON.stringify(meta, null, 2)}\n`);
}

export function readRunMeta(
	runId: string,
	runsDir = '.alice/runs',
): RunMeta | null {
	const paths = resolveRunPaths(runId, runsDir);
	if (!paths || !isRegularFile(paths.metaPath)) return null;
	try {
		const raw = JSON.parse(readFileSync(paths.metaPath, 'utf8')) as unknown;
		const parsed = RunMetaSchema.safeParse(raw);
		if (!parsed.success || parsed.data.runId !== runId) return null;
		return parsed.data;
	} catch {
		return null;
	}
}

export function updateRunMeta(
	runId: string,
	patch: Partial<RunMeta>,
	runsDir = '.alice/runs',
): RunMeta | null {
	const current = readRunMeta(runId, runsDir);
	if (!current) return null;
	const next: RunMeta = { ...current, ...patch };
	writeRunMeta(runId, next, runsDir);
	return next;
}

export function saveBundleSnapshot(
	runId: string,
	bundle: WorldBundle,
	runsDir = '.alice/runs',
): string {
	const paths = ensureRunDir(runId, runsDir);
	writeFileAtomic(paths.bundlePath, `${JSON.stringify(bundle, null, 2)}\n`);
	return paths.bundlePath;
}

export function loadBundleSnapshot(
	runId: string,
	runsDir = '.alice/runs',
): WorldBundle | null {
	const paths = resolveRunPaths(runId, runsDir);
	if (!paths || !isRegularFile(paths.bundlePath)) return null;
	try {
		const raw = JSON.parse(readFileSync(paths.bundlePath, 'utf8')) as unknown;
		const parsed = WorldBundleSchema.safeParse(raw);
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}

export function hasBundleSnapshot(
	runId: string,
	runsDir = '.alice/runs',
): boolean {
	const paths = resolveRunPaths(runId, runsDir);
	return Boolean(paths && isRegularFile(paths.bundlePath));
}

export function isRunResumable(
	meta: RunMeta | null,
	hasDisk: boolean,
): boolean {
	return meta?.status === 'ended' && hasDisk;
}

export interface ResumeClockState {
	effectiveClockMs: number;
	missingSessionJump?: TimeJumpRecord;
}

export function readResumeClockState(
	runId: string,
	meta: RunMeta,
	fallbackClockMs: number,
	runsDir = '.alice/runs',
): ResumeClockState {
	let effectiveClockMs = meta.lastWorldClockMs ?? fallbackClockMs;
	const paths = resolveRunPaths(runId, runsDir);
	if (!paths || !isRegularFile(paths.worldPath)) {
		return { effectiveClockMs };
	}
	let raw: unknown;
	try {
		raw = JSON.parse(readFileSync(paths.worldPath, 'utf8'));
	} catch (err) {
		throw Error(
			`Saved world state is unreadable or corrupt: ${err instanceof Error ? err.message : String(err)}`,
		);
	}
	const parsed = RunWorldStateSchema.safeParse(raw);
	if (!parsed.success) {
		throw Error(
			`Saved world state failed validation: ${parsed.error.issues[0]?.message ?? 'invalid schema'}`,
		);
	}
	if (parsed.data.runId !== runId) {
		throw Error(
			`Saved world state belongs to run "${parsed.data.runId}", expected "${runId}".`,
		);
	}
	const latest = (parsed.data.timeJumps ?? []).at(-1);
	if (!latest) return { effectiveClockMs };
	const latestMs = Date.parse(latest.to);
	if (Number.isFinite(latestMs) && latestMs > effectiveClockMs) {
		effectiveClockMs = latestMs;
	}
	const missingSessionJump = hasTimeJumpEntry(paths.sessionPath, latest.id)
		? undefined
		: latest;
	return { effectiveClockMs, missingSessionJump };
}

export function repairResumeTranscript(
	runId: string,
	missingSessionJump: TimeJumpRecord | undefined,
	runsDir = '.alice/runs',
): void {
	if (!missingSessionJump) return;
	const paths = resolveRunPaths(runId, runsDir);
	if (!paths) {
		throw Error(
			`Run "${runId}" paths could not be resolved for transcript repair.`,
		);
	}
	appendTimeJumpEntry(paths.sessionPath, missingSessionJump);
}
