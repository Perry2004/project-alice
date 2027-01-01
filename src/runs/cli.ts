import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { basename } from 'node:path';
import {
	DEFAULT_HOSTNAME,
	DEFAULT_INFERENCE_URL,
	DEFAULT_MODEL_ALIAS,
	type StartConfig,
} from '../config.ts';
import { collectRoleApiKeys } from '../llm/provider.ts';
import {
	checkBundleStaleness,
	defaultBundlePath,
	loadBundle,
	resolveWorldLocation,
} from '../world/bundle.ts';
import { acquireWorldGuardLock } from '../world/enchant/checkpoint.ts';
import { resolveTimeJumpTarget } from '../world/runtime/time.ts';
import type { WorldBundle } from '../world/schema.ts';
import {
	acquireRunLock,
	assertValidRunId,
	ensureRunDir,
	hasRunDisk,
	type RunPaths,
	resolveRunPaths,
} from './layout.ts';
import {
	createRunMeta,
	isRunResumable,
	loadBundleSnapshot,
	type RunMeta,
	readResumeClockState,
	readRunMeta,
	redactSecrets,
	repairResumeTranscript,
	saveBundleSnapshot,
	updateRunMeta,
	writeRunMeta,
} from './meta.ts';
import { extractFirstUserPrompt } from './sessionSync.ts';

export interface CliRunPlan {
	runId: string;
	paths: RunPaths;
	bundle: WorldBundle;
	runConfig: StartConfig;
	resume: boolean;
	mergeNewSeeds: boolean;
	initialClockMs?: number;
	resumeTimeJump?: { targetMs: number; note?: string };
	piSessionFile?: string;
	piSyncedBytes?: number;
	previousMeta?: RunMeta;
	releaseLock: () => void;
}

function deriveWorldName(bundlePath: string): string {
	return (
		basename(bundlePath)
			.replace(/\.bundle\.ya?ml$/i, '')
			.replace(/\.ya?ml$/i, '') || 'world'
	);
}

function resolveVmConfig(
	cli: StartConfig,
	bundle: WorldBundle,
	fallbackVm?: RunMeta['vm'],
) {
	const exp = cli.cliExplicit ?? {};
	return {
		username: fallbackVm?.username ?? bundle.vm?.username ?? cli.username,
		hostname: exp.hostname
			? cli.hostname
			: (fallbackVm?.hostname ??
				(cli.hostname !== DEFAULT_HOSTNAME
					? cli.hostname
					: (bundle.vm?.hostname ?? cli.hostname))),
		inferenceUrl: exp.inferenceUrl
			? cli.inferenceUrl
			: (fallbackVm?.inferenceUrl ??
				(cli.inferenceUrl !== DEFAULT_INFERENCE_URL
					? cli.inferenceUrl
					: (bundle.vm?.inferenceUrl ?? cli.inferenceUrl))),
		modelAlias: exp.modelAlias
			? cli.modelAlias
			: (fallbackVm?.modelAlias ??
				(cli.modelAlias !== DEFAULT_MODEL_ALIAS
					? cli.modelAlias
					: (bundle.vm?.modelAlias ?? cli.modelAlias))),
	};
}

function prepareCliResume(cli: StartConfig, rawRunId: string): CliRunPlan {
	const exp = cli.cliExplicit ?? {};
	if (exp.hostname || exp.inferenceUrl || exp.modelAlias) {
		throw Error(
			'Cannot override --hostname, --inference-url, or --model-alias when resuming an existing VM session.',
		);
	}
	const runId = assertValidRunId(rawRunId);
	const paths = resolveRunPaths(runId);
	const meta = readRunMeta(runId);
	const hasDisk = hasRunDisk(runId);
	if (!paths || !meta) {
		throw Error(`Run "${runId}" metadata not found; cannot resume.`);
	}
	if (!isRunResumable(meta, hasDisk)) {
		throw Error(
			meta.status !== 'ended'
				? `Run "${runId}" has status "${meta.status}"; only cleanly ended runs can be resumed.`
				: `Saved VM disk for run "${runId}" is missing; cannot resume.`,
		);
	}

	const releaseLock = acquireRunLock(runId);
	try {
		const lockedPaths = resolveRunPaths(runId);
		if (!lockedPaths) {
			throw Error(`Run "${runId}" no longer exists; cannot resume.`);
		}
		const worldSource = cli.worldSource ?? 'snapshot';
		let bundle: WorldBundle;
		let bundlePath = meta.bundlePath;
		let worldPath = meta.worldPath ?? '';
		if (worldSource === 'latest') {
			const loc = resolveWorldLocation(meta.world);
			worldPath = loc.worldPath;
			bundlePath = defaultBundlePath(loc.worldName);
			bundle = loadBundle(bundlePath);
			checkBundleStaleness(bundle, worldPath);
		} else {
			const snap = loadBundleSnapshot(runId);
			if (!snap) {
				throw Error(
					`Bundle snapshot missing for "${runId}". Pass --world-source latest to use the current world bundle.`,
				);
			}
			bundle = snap;
		}

		const model = exp.model ? cli.agent.model : meta.model;
		const worldModel = exp.worldModel ? cli.world.model : meta.worldModel;
		const decisionModel = exp.decisionModel
			? cli.decision.model
			: meta.decisionModel;
		const thinking = exp.thinking ? cli.agent.thinking : meta.thinking;
		const previousMeta: RunMeta = { ...meta };
		const clockState = readResumeClockState(
			runId,
			meta,
			Date.parse(bundle.now),
		);
		const currentClockMs = clockState.effectiveClockMs;
		const resumeTimeJump = cli.timeJump
			? {
					targetMs: resolveTimeJumpTarget(cli.timeJump.spec, currentClockMs)
						.toMs,
					note: cli.timeJump.note,
				}
			: undefined;

		repairResumeTranscript(runId, clockState.missingSessionJump);

		updateRunMeta(runId, {
			status: 'running',
			model,
			worldModel,
			decisionModel,
			thinking,
			worldSource,
			bundlePath,
			...(worldPath ? { worldPath } : {}),
			resumeCount: (meta.resumeCount ?? 0) + 1,
			endedAt: undefined,
			error: undefined,
		});

		return {
			runId,
			paths,
			bundle,
			runConfig: {
				...cli,
				...meta.vm,
				agent: { ...cli.agent, model, thinking },
				world: { ...cli.world, model: worldModel },
				decision: { ...cli.decision, model: decisionModel },
				bundlePath,
				worldPath,
			},
			resume: true,
			mergeNewSeeds: worldSource === 'latest',
			initialClockMs: currentClockMs,
			...(resumeTimeJump ? { resumeTimeJump } : {}),
			piSessionFile: meta.piSessionFile,
			piSyncedBytes: meta.piSyncedBytes,
			previousMeta,
			releaseLock,
		};
	} catch (err) {
		releaseLock();
		throw err;
	}
}

function prepareCliRerun(cli: StartConfig, rawSourceRunId: string): CliRunPlan {
	const sourceRunId = assertValidRunId(rawSourceRunId);
	const sourcePaths = resolveRunPaths(sourceRunId);
	const meta = readRunMeta(sourceRunId);
	if (!sourcePaths || !meta) {
		throw Error(`Run "${sourceRunId}" metadata not found; cannot re-run.`);
	}
	const exp = cli.cliExplicit ?? {};
	const model = exp.model ? cli.agent.model : meta.model;
	const worldModel = exp.worldModel ? cli.world.model : meta.worldModel;
	const decisionModel = exp.decisionModel
		? cli.decision.model
		: meta.decisionModel;
	const thinking = exp.thinking ? cli.agent.thinking : meta.thinking;

	const savedPrompt =
		meta.prompt?.trim() || extractFirstUserPrompt(sourcePaths.sessionPath);
	const prompt = (exp.prompt ? cli.prompt : savedPrompt || cli.prompt).trim();
	if (!prompt) {
		throw Error(
			`Run "${sourceRunId}" has no saved initial prompt. Provide --prompt "..." to re-run.`,
		);
	}

	let bundlePath = cli.bundlePath;
	let worldPath = cli.worldPath;
	if (!exp.worldOrBundle) {
		if (meta.bundlePath && existsSync(meta.bundlePath)) {
			bundlePath = meta.bundlePath;
			worldPath = meta.worldPath ?? '';
		} else {
			const loc = resolveWorldLocation(meta.world);
			worldPath = loc.worldPath;
			bundlePath = defaultBundlePath(loc.worldName);
		}
	}
	const releaseWorldGuard = acquireWorldGuardLock(bundlePath);
	let releaseLock: (() => void) | null = null;
	try {
		const bundle = loadBundle(bundlePath);
		if (worldPath) checkBundleStaleness(bundle, worldPath);
		const vm = resolveVmConfig(cli, bundle, meta.vm);

		const runId = `${new Date().toISOString().replaceAll(':', '-')}-${randomUUID().slice(0, 8)}`;
		const paths = ensureRunDir(runId);
		releaseLock = acquireRunLock(runId);
		const safePrompt = redactSecrets(
			prompt,
			collectRoleApiKeys({
				agent: cli.agent,
				world: cli.world,
				decision: cli.decision,
			}),
		);
		saveBundleSnapshot(runId, bundle);
		writeRunMeta(
			runId,
			createRunMeta({
				runId,
				world: exp.worldOrBundle ? deriveWorldName(bundlePath) : meta.world,
				worldPath,
				bundlePath,
				prompt: safePrompt,
				model,
				worldModel,
				decisionModel,
				thinking,
				vm,
				lastWorldClockMs: Date.parse(bundle.now),
			}),
		);

		return {
			runId,
			paths,
			bundle,
			runConfig: {
				...cli,
				...vm,
				agent: { ...cli.agent, model, thinking },
				world: { ...cli.world, model: worldModel },
				decision: { ...cli.decision, model: decisionModel },
				bundlePath,
				worldPath,
				prompt,
			},
			resume: false,
			mergeNewSeeds: false,
			releaseLock,
		};
	} catch (err) {
		releaseLock?.();
		throw err;
	} finally {
		releaseWorldGuard();
	}
}

export function prepareCliRun(cli: StartConfig): CliRunPlan {
	if (cli.resumeRunId) return prepareCliResume(cli, cli.resumeRunId);
	if (cli.rerunRunId) return prepareCliRerun(cli, cli.rerunRunId);

	const releaseWorldGuard = acquireWorldGuardLock(cli.bundlePath);
	let releaseLock: (() => void) | null = null;
	try {
		const bundle = loadBundle(cli.bundlePath);
		checkBundleStaleness(bundle, cli.worldPath);
		const vm = resolveVmConfig(cli, bundle);
		const runId = `${new Date().toISOString().replaceAll(':', '-')}-${randomUUID().slice(0, 8)}`;
		const paths = ensureRunDir(runId);
		releaseLock = acquireRunLock(runId);
		const safePrompt = redactSecrets(
			cli.prompt,
			collectRoleApiKeys({
				agent: cli.agent,
				world: cli.world,
				decision: cli.decision,
			}),
		);
		saveBundleSnapshot(runId, bundle);
		writeRunMeta(
			runId,
			createRunMeta({
				runId,
				world: deriveWorldName(cli.bundlePath),
				worldPath: cli.worldPath,
				bundlePath: cli.bundlePath,
				prompt: safePrompt,
				model: cli.agent.model,
				worldModel: cli.world.model,
				decisionModel: cli.decision.model,
				thinking: cli.agent.thinking,
				vm,
				lastWorldClockMs: Date.parse(bundle.now),
			}),
		);

		return {
			runId,
			paths,
			bundle,
			runConfig: { ...cli, ...vm },
			resume: false,
			mergeNewSeeds: false,
			releaseLock,
		};
	} catch (err) {
		releaseLock?.();
		throw err;
	} finally {
		releaseWorldGuard();
	}
}
