import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { HTTPException } from 'hono/http-exception';
import {
	DEFAULT_HOSTNAME,
	DEFAULT_INFERENCE_URL,
	DEFAULT_MODEL_ALIAS,
	DEFAULT_USERNAME,
	type StartConfig,
	type ThinkingLevel,
} from '../../config.ts';
import { readServerEnv } from '../../envFile.ts';
import {
	acquireRunLock,
	ensureRunDir,
	hasRunDisk,
	type RunPaths,
	resolveRunPaths,
} from '../../runs/layout.ts';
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
	type WorldSourceChoice,
	writeRunMeta,
} from '../../runs/meta.ts';
import {
	defaultBundlePath,
	loadBundle,
	resolveWorldLocation,
} from '../../world/bundle.ts';
import type { WorldBundle } from '../../world/schema.ts';
import { assertHttpsUrl } from '../validation.ts';

export interface StartRunInput {
	world: string;
	prompt?: string;
	model?: string;
	worldModel?: string;
	decisionModel?: string;
	thinking?: ThinkingLevel;
}

export interface ResumeRunInput {
	prompt?: string;
	model?: string;
	worldModel?: string;
	decisionModel?: string;
	thinking?: ThinkingLevel;
	worldSource?: WorldSourceChoice;
}

export interface PreparedRunLaunch {
	runId: string;
	worldName: string;
	bundlePath: string;
	bundle: WorldBundle;
	startConfig: StartConfig;
	initialPrompt: string | undefined;
	runsDir: string;
	paths: RunPaths;
	resume: boolean;
	mergeNewSeeds: boolean;
	initialClockMs?: number;
	piSessionFile?: string;
	piSyncedBytes?: number;
	previousMeta?: RunMeta;
	releaseLock: () => void;
}

function requireConfigured(value: string, message: string): string {
	if (!value) throw new HTTPException(400, { message });
	return value;
}

function loadServerProxyConfig(repoRoot: string) {
	const { config, apiKey, decisionApiKey } = readServerEnv(repoRoot);
	const baseUrl = requireConfigured(
		config.baseUrl.replace(/\/$/, ''),
		'ALICE_BASE_URL is not configured in Settings.',
	);
	assertHttpsUrl(baseUrl, 'ALICE_BASE_URL');
	assertHttpsUrl(config.decisionUrl, 'ALICE_DECISION_URL');
	requireConfigured(apiKey, 'ALICE_API_KEY is not configured in Settings.');
	return { config, baseUrl, apiKey, decisionApiKey };
}

export function prepareFreshRun(
	input: StartRunInput,
	repoRoot: string,
): PreparedRunLaunch {
	const { config, baseUrl, apiKey, decisionApiKey } =
		loadServerProxyConfig(repoRoot);
	const model = requireConfigured(
		input.model?.trim() || config.model,
		'Agent model is required (set ALICE_MODEL in Settings or Run form).',
	);
	const worldModel = requireConfigured(
		input.worldModel?.trim() || config.worldModel,
		'World model is required (set ALICE_WORLD_MODEL in Settings or Run form).',
	);
	const decisionModel =
		input.decisionModel?.trim() || config.decisionModel || model;
	const thinking = input.thinking ?? config.thinking;

	const { worldPath, worldName } = resolveWorldLocation(
		input.world,
		resolve(repoRoot, 'worlds'),
	);
	const bundlePath = defaultBundlePath(worldName);
	const bundle = loadBundle(resolve(repoRoot, bundlePath));

	const initialPrompt = input.prompt?.trim() || undefined;
	const safePrompt = initialPrompt
		? redactSecrets(initialPrompt, [apiKey, decisionApiKey])
		: undefined;
	const runId = `${new Date().toISOString().replaceAll(':', '-')}-${randomUUID().slice(0, 8)}`;
	const runsDir = resolve(repoRoot, '.alice/runs');
	const paths = ensureRunDir(runId, runsDir);
	const releaseLock = acquireRunLock(runId, runsDir);

	try {
		const vm = {
			username: bundle.vm?.username ?? DEFAULT_USERNAME,
			hostname: bundle.vm?.hostname ?? DEFAULT_HOSTNAME,
			inferenceUrl: bundle.vm?.inferenceUrl ?? DEFAULT_INFERENCE_URL,
			modelAlias: bundle.vm?.modelAlias ?? DEFAULT_MODEL_ALIAS,
		};

		saveBundleSnapshot(runId, bundle, runsDir);
		writeRunMeta(
			runId,
			createRunMeta({
				runId,
				world: worldName,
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
			runsDir,
		);

		const startConfig: StartConfig = {
			mode: 'prompt',
			baseUrl,
			endpoint: new URL(`${baseUrl}/responses`),
			key: apiKey,
			model,
			...vm,
			worldModel,
			decisionModel,
			decisionUrl: config.decisionUrl || undefined,
			decisionApiKey: decisionApiKey || undefined,
			thinking,
			bundlePath,
			worldPath,
			prompt: initialPrompt ?? '',
		};

		return {
			runId,
			worldName,
			bundlePath,
			bundle,
			startConfig,
			initialPrompt,
			runsDir,
			paths,
			resume: false,
			mergeNewSeeds: false,
			releaseLock,
		};
	} catch (err) {
		releaseLock();
		throw err;
	}
}

export function prepareResumeRun(
	runId: string,
	input: ResumeRunInput,
	repoRoot: string,
): PreparedRunLaunch {
	const runsDir = resolve(repoRoot, '.alice/runs');
	const paths = resolveRunPaths(runId, runsDir);
	const meta = readRunMeta(runId, runsDir);
	const hasDisk = hasRunDisk(runId, runsDir);

	if (!paths || !meta) {
		throw new HTTPException(404, {
			message: 'Run metadata not found; this run cannot be resumed.',
		});
	}
	if (!isRunResumable(meta, hasDisk)) {
		const reason =
			meta.status !== 'ended'
				? `Run status is "${meta.status}"; only cleanly ended runs can be resumed.`
				: 'Saved VM disk was removed; this run can no longer be resumed.';
		throw new HTTPException(409, { message: reason });
	}

	let releaseLock: () => void;
	try {
		releaseLock = acquireRunLock(runId, runsDir);
	} catch (err) {
		throw new HTTPException(409, {
			message: err instanceof Error ? err.message : String(err),
		});
	}

	try {
		const { config, baseUrl, apiKey, decisionApiKey } =
			loadServerProxyConfig(repoRoot);
		const model = input.model?.trim() || meta.model || config.model;
		const worldModel =
			input.worldModel?.trim() || meta.worldModel || config.worldModel;
		const decisionModel =
			input.decisionModel?.trim() ||
			meta.decisionModel ||
			config.decisionModel ||
			model;
		const thinking = input.thinking ?? meta.thinking ?? config.thinking;
		const worldSource: WorldSourceChoice = input.worldSource ?? 'snapshot';

		let bundle: WorldBundle;
		let bundlePath = meta.bundlePath;
		let worldPath = meta.worldPath ?? '';
		if (worldSource === 'latest') {
			const resolved = resolveWorldLocation(
				meta.world,
				resolve(repoRoot, 'worlds'),
			);
			worldPath = resolved.worldPath;
			bundlePath = defaultBundlePath(resolved.worldName);
			bundle = loadBundle(resolve(repoRoot, bundlePath));
		} else {
			const snap = loadBundleSnapshot(runId, runsDir);
			if (!snap) {
				throw new HTTPException(409, {
					message:
						'Saved bundle snapshot is missing. Choose "Latest world" to resume with the current world bundle.',
				});
			}
			bundle = snap;
		}

		const initialPrompt = input.prompt?.trim() || undefined;
		const previousMeta: RunMeta = { ...meta };
		const clockState = readResumeClockState(
			runId,
			meta,
			Date.parse(bundle.now),
			runsDir,
		);
		repairResumeTranscript(runId, clockState.missingSessionJump, runsDir);
		const initialClockMs = clockState.effectiveClockMs;
		updateRunMeta(
			runId,
			{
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
			},
			runsDir,
		);

		const startConfig: StartConfig = {
			mode: 'prompt',
			baseUrl,
			endpoint: new URL(`${baseUrl}/responses`),
			key: apiKey,
			model,
			...meta.vm,
			worldModel,
			decisionModel,
			decisionUrl: config.decisionUrl || undefined,
			decisionApiKey: decisionApiKey || undefined,
			thinking,
			bundlePath,
			worldPath,
			prompt: initialPrompt ?? '',
		};

		return {
			runId,
			worldName: meta.world,
			bundlePath,
			bundle,
			startConfig,
			initialPrompt,
			runsDir,
			paths,
			resume: true,
			mergeNewSeeds: worldSource === 'latest',
			initialClockMs,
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

export async function closeAndFinalizeRun(params: {
	runId: string;
	runsDir: string;
	ready: boolean;
	resume: boolean;
	previousMeta?: RunMeta;
	stateStatus: string;
	stateError?: string;
	reason?: string;
	getWorldNowMs?: () => number;
	rpc?: {
		close(): Promise<void>;
		getSyncState(): { sessionFile?: string; syncedBytes: number };
	};
	closeVm?: (opts?: { sync?: boolean }) => Promise<void>;
	closeScene?: () => void;
}): Promise<{
	status: 'ended' | 'error';
	error?: string;
	closeError?: string;
}> {
	let lastWorldClockMs: number | undefined;
	try {
		lastWorldClockMs = params.getWorldNowMs?.();
	} catch {
		// Clock may not have started if boot failed early.
	}

	let closeError: string | undefined;
	const shouldPersistCleanly = params.ready && params.stateStatus !== 'error';
	try {
		await params.rpc?.close();
	} catch (err) {
		if (shouldPersistCleanly) {
			closeError = err instanceof Error ? err.message : String(err);
		}
	}
	const syncState = params.rpc?.getSyncState();
	try {
		await params.closeVm?.({ sync: shouldPersistCleanly && !closeError });
	} catch (err) {
		if (shouldPersistCleanly && !closeError) {
			closeError = err instanceof Error ? err.message : String(err);
		}
	}
	params.closeScene?.();

	const finalized = finalizeClosedRunMeta({
		runId: params.runId,
		runsDir: params.runsDir,
		ready: params.ready,
		resume: params.resume,
		previousMeta: params.previousMeta,
		stateStatus: params.stateStatus,
		stateError: params.stateError,
		closeError,
		reason: params.reason,
		lastWorldClockMs,
		syncState,
	});
	return { ...finalized, closeError };
}

export function finalizeClosedRunMeta(params: {
	runId: string;
	runsDir: string;
	ready: boolean;
	resume: boolean;
	previousMeta?: RunMeta;
	stateStatus: string;
	stateError?: string;
	closeError?: string;
	reason?: string;
	lastWorldClockMs?: number;
	syncState?: { sessionFile?: string; syncedBytes: number };
}): { status: 'ended' | 'error'; error?: string } {
	if (!params.ready && params.resume && params.previousMeta) {
		writeRunMeta(params.runId, params.previousMeta, params.runsDir);
		return { status: 'ended' };
	}
	if (!params.ready || params.stateStatus === 'error' || params.closeError) {
		const errMsg =
			params.stateError ??
			params.closeError ??
			(params.reason || 'Session ended before initialization completed');
		const updated = updateRunMeta(
			params.runId,
			{
				status: 'error',
				endedAt: new Date().toISOString(),
				...(params.lastWorldClockMs !== undefined
					? { lastWorldClockMs: params.lastWorldClockMs }
					: {}),
				error: errMsg,
			},
			params.runsDir,
		);
		if (!updated) {
			throw Error(`Failed to update run metadata for "${params.runId}".`);
		}
		return { status: 'error', error: errMsg };
	}
	const updated = updateRunMeta(
		params.runId,
		{
			status: 'ended',
			endedAt: new Date().toISOString(),
			...(params.lastWorldClockMs !== undefined
				? { lastWorldClockMs: params.lastWorldClockMs }
				: {}),
			...(params.syncState?.sessionFile
				? { piSessionFile: params.syncState.sessionFile }
				: {}),
			...(params.syncState
				? { piSyncedBytes: params.syncState.syncedBytes }
				: {}),
			error: undefined,
		},
		params.runsDir,
	);
	if (!updated) {
		throw Error(`Failed to update run metadata for "${params.runId}".`);
	}
	return { status: 'ended' };
}
