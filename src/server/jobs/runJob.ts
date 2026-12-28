import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { HTTPException } from 'hono/http-exception';
import {
	type PiJsonEvent,
	type RpcAgentSession,
	startRpcAgent,
} from '../../agent.ts';
import {
	DEFAULT_HOSTNAME,
	DEFAULT_INFERENCE_URL,
	DEFAULT_MODEL_ALIAS,
	DEFAULT_USERNAME,
	type StartConfig,
	type ThinkingLevel,
} from '../../config.ts';
import { readServerEnv } from '../../envFile.ts';
import { createLogger } from '../../logger.ts';
import { bootWorldSession } from '../../vm/session.ts';
import {
	defaultBundlePath,
	loadBundle,
	resolveWorldLocation,
} from '../../world/bundle.ts';
import type { WorldActivityEvent } from '../../world/index.ts';
import type { TurnTiming } from '../../world/schema.ts';
import { assertHttpsUrl } from '../validation.ts';
import {
	type ActiveRunState,
	applyPiEventToLiveTurn,
	applyWorldActivityToLiveTurn,
	cloneLiveTurn,
	createLiveTurn,
	formatPauseDetail,
	type LiveTurnSnapshot,
	latestPauseDetail,
	type RunStreamEvent,
} from './runLiveState.ts';

export type {
	ActiveRunState,
	LiveRetryState,
	LiveToolItem,
	LiveTurnBlock,
	LiveTurnSnapshot,
	LiveWorldEvent,
	RunStreamEvent,
} from './runLiveState.ts';

const log = createLogger('server:run');
const IDLE_TIMEOUT_MS = 15 * 60 * 1000;

interface InternalRunJob {
	state: ActiveRunState;
	liveTurn: LiveTurnSnapshot;
	bus: EventEmitter;
	rpc?: RpcAgentSession;
	monitor?: { elapsed(): number; pausedMs(): number };
	setActiveTurnIndex?: (index: number | undefined) => void;
	recordTurnTiming?: (timing: TurnTiming) => void;
	turnCounter: number;
	activeTurnStart?: {
		turnIndex: number;
		wallMs: number;
		guestMs: number;
		pausedMs: number;
	};
	closeVm?: () => Promise<void>;
	closeScene?: () => void;
	bootPromise?: Promise<void>;
	closePromise?: Promise<void>;
	idleTimer?: ReturnType<typeof setTimeout>;
	closing: boolean;
}

let activeRun: InternalRunJob | null = null;

function emitRun(job: InternalRunJob, ev: RunStreamEvent) {
	job.bus.emit('event', ev);
}

function finishTurnTiming(job: InternalRunJob): void {
	const start = job.activeTurnStart;
	job.setActiveTurnIndex?.(undefined);
	if (!start || !job.monitor || !job.recordTurnTiming) return;
	job.activeTurnStart = undefined;
	job.recordTurnTiming({
		turnIndex: start.turnIndex,
		guestMs: Math.max(0, Math.round(job.monitor.elapsed() - start.guestMs)),
		realMs: Math.max(0, Math.round(performance.now() - start.wallMs)),
		pausedMs: Math.max(0, Math.round(job.monitor.pausedMs() - start.pausedMs)),
	});
}

function handleWorldActivity(
	job: InternalRunJob,
	event: WorldActivityEvent,
): void {
	if (job.closing) return;
	const resolvedToolCallId = applyWorldActivityToLiveTurn(job.liveTurn, event);
	if (job.state.vmPaused) {
		const nextDetail =
			event.phase === 'stage'
				? formatPauseDetail(event)
				: latestPauseDetail(job.liveTurn);
		if (job.state.vmPauseDetail !== nextDetail) {
			job.state.vmPauseDetail = nextDetail;
			emitRun(job, { type: 'state', state: { ...job.state } });
		}
	}
	emitRun(job, {
		type: 'world',
		event: { ...event, toolCallId: resolvedToolCallId },
	});
}

function scheduleIdleShutdown(job: InternalRunJob) {
	if (job.idleTimer) clearTimeout(job.idleTimer);
	job.state.lastActivityAt = Date.now();
	job.idleTimer = setTimeout(() => {
		if (activeRun === job && job.state.status === 'idle') {
			void endActiveRun(job.state.runId, 'Idle timeout (15 minutes)');
		}
	}, IDLE_TIMEOUT_MS);
	job.idleTimer.unref();
}

function requireConfigured(value: string, message: string): string {
	if (!value) throw new HTTPException(400, { message });
	return value;
}

export function getActiveRunState(): ActiveRunState | null {
	return activeRun ? { ...activeRun.state } : null;
}

export function subscribeRun(
	runId: string,
	listener: (ev: RunStreamEvent) => void,
): (() => void) | null {
	if (!activeRun || activeRun.state.runId !== runId) return null;
	const job = activeRun;
	const wrapped = (ev: RunStreamEvent) => {
		try {
			listener(ev);
		} catch {
			// Ignore disconnected listener
		}
	};
	job.bus.on('event', wrapped);
	wrapped({
		type: 'snapshot',
		state: { ...job.state },
		liveTurn: cloneLiveTurn(job.liveTurn),
	});
	return () => {
		job.bus.off('event', wrapped);
	};
}

async function bootAndAttachRunJob(
	job: InternalRunJob,
	startConfig: StartConfig,
	bundle: ReturnType<typeof loadBundle>,
	repoRoot: string,
	initialPrompt: string | undefined,
): Promise<void> {
	const { runId, bundlePath } = job.state;
	try {
		const runsDir = resolve(repoRoot, '.alice/runs');
		const session = await bootWorldSession({
			config: startConfig,
			bundle,
			bundlePath,
			runId,
			runsDir,
			hvfDir: resolve(repoRoot, '.alice/hvf'),
			isCancelled: () => job.closing,
			onVmCreated: (close) => {
				job.closeVm = close;
			},
			onActivity: (event) => handleWorldActivity(job, event),
			onPauseChange: (paused) => {
				if (job.closing) return;
				job.state.vmPaused = paused;
				job.state.vmPausedSince = paused ? Date.now() : undefined;
				job.state.vmPauseDetail = paused
					? latestPauseDetail(job.liveTurn)
					: undefined;
				emitRun(job, { type: 'state', state: { ...job.state } });
			},
		});
		if (!session) return;

		const { scene, vm, monitor, close } = session;
		job.monitor = monitor;
		job.setActiveTurnIndex = scene.setActiveTurnIndex;
		job.recordTurnTiming = scene.recordTurnTiming;
		job.closeScene = scene.close;
		const rpc = await startRpcAgent(
			vm,
			startConfig,
			scene.files,
			runId,
			{
				onEvent(event) {
					handlePiEvent(job, rpc, event);
				},
				onExit(err) {
					if (job.closing) return;
					if (err) {
						job.state.status = 'error';
						job.state.error = err.message;
						emitRun(job, { type: 'error', message: err.message });
					}
					void endActiveRun(runId, err ? err.message : 'Guest Pi exited');
				},
			},
			runsDir,
		);
		job.rpc = rpc;

		if (job.closing) {
			await rpc.close();
			await close();
			return;
		}

		if (initialPrompt) {
			job.state.status = 'running';
			emitRun(job, { type: 'state', state: { ...job.state } });
			emitRun(job, {
				type: 'user_prompt',
				text: initialPrompt,
				at: new Date().toISOString(),
			});
			rpc.sendPrompt(initialPrompt);
		} else {
			job.state.status = 'idle';
			scheduleIdleShutdown(job);
			emitRun(job, { type: 'state', state: { ...job.state } });
		}
	} catch (error) {
		const msg = error instanceof Error ? error.message : String(error);
		log.error({ err: error, runId, world: job.state.world }, 'Run failed');
		job.state.status = 'error';
		job.state.error = msg;
		emitRun(job, { type: 'error', message: msg });
		emitRun(job, { type: 'state', state: { ...job.state } });
		await endActiveRun(runId, msg, { skipBootWait: true });
	}
}

export function startRunJob(
	input: {
		world: string;
		prompt?: string;
		model?: string;
		worldModel?: string;
		decisionModel?: string;
		thinking?: ThinkingLevel;
	},
	repoRoot: string,
): ActiveRunState {
	if (activeRun && activeRun.state.status !== 'ended') {
		throw new HTTPException(409, {
			message: `Another VM session (${activeRun.state.runId}) is already active. End it before starting a new run.`,
		});
	}

	const { config, apiKey, decisionApiKey } = readServerEnv(repoRoot);
	const baseUrl = requireConfigured(
		config.baseUrl.replace(/\/$/, ''),
		'ALICE_BASE_URL is not configured in Settings.',
	);
	assertHttpsUrl(baseUrl, 'ALICE_BASE_URL');
	assertHttpsUrl(config.decisionUrl, 'ALICE_DECISION_URL');
	requireConfigured(apiKey, 'ALICE_API_KEY is not configured in Settings.');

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
	const runId = `${new Date().toISOString().replaceAll(':', '-')}-${randomUUID().slice(0, 8)}`;
	const startConfig: StartConfig = {
		mode: 'prompt',
		baseUrl,
		endpoint: new URL(`${baseUrl}/responses`),
		key: apiKey,
		model,
		modelAlias: bundle.vm?.modelAlias ?? DEFAULT_MODEL_ALIAS,
		inferenceUrl: bundle.vm?.inferenceUrl ?? DEFAULT_INFERENCE_URL,
		hostname: bundle.vm?.hostname ?? DEFAULT_HOSTNAME,
		username: bundle.vm?.username ?? DEFAULT_USERNAME,
		worldModel,
		decisionModel,
		decisionUrl: config.decisionUrl || undefined,
		decisionApiKey: decisionApiKey || undefined,
		thinking,
		bundlePath,
		worldPath,
		prompt: initialPrompt ?? '',
	};

	const job: InternalRunJob = {
		state: {
			runId,
			world: worldName,
			bundlePath,
			model,
			worldModel,
			decisionModel,
			thinking,
			status: 'booting',
			startedAt: new Date().toISOString(),
			lastActivityAt: Date.now(),
			idleTimeoutMs: IDLE_TIMEOUT_MS,
		},
		liveTurn: createLiveTurn(initialPrompt ?? null),
		bus: new EventEmitter(),
		turnCounter: 0,
		closing: false,
	};
	job.bus.setMaxListeners(50);
	activeRun = job;

	job.bootPromise = bootAndAttachRunJob(
		job,
		startConfig,
		bundle,
		repoRoot,
		initialPrompt,
	);
	return { ...job.state };
}

function handlePiEvent(
	job: InternalRunJob,
	rpc: RpcAgentSession,
	event: PiJsonEvent,
) {
	job.state.lastActivityAt = Date.now();
	applyPiEventToLiveTurn(job.liveTurn, event);
	switch (event.type) {
		case 'response':
			if (event.command === 'prompt' && event.success === false) {
				job.liveTurn = createLiveTurn();
				if (!job.closing && job.state.status !== 'ended') {
					job.state.status = 'idle';
					scheduleIdleShutdown(job);
					emitRun(job, {
						type: 'error',
						message: event.error || 'Agent rejected prompt.',
					});
					emitRun(job, { type: 'state', state: { ...job.state } });
				}
			}
			break;
		case 'agent_start':
			if (job.state.status !== 'running') {
				job.state.status = 'running';
				emitRun(job, { type: 'state', state: { ...job.state } });
			}
			break;
		case 'turn_start':
			if (job.state.status !== 'running') {
				job.state.status = 'running';
				emitRun(job, { type: 'state', state: { ...job.state } });
			}
			finishTurnTiming(job);
			if (job.monitor) {
				job.turnCounter += 1;
				job.setActiveTurnIndex?.(job.turnCounter);
				job.activeTurnStart = {
					turnIndex: job.turnCounter,
					wallMs: performance.now(),
					guestMs: job.monitor.elapsed(),
					pausedMs: job.monitor.pausedMs(),
				};
			}
			break;
		case 'turn_end':
		case 'agent_end':
			finishTurnTiming(job);
			break;
		case 'agent_settled':
			finishTurnTiming(job);
			job.liveTurn = createLiveTurn();
			if (!job.closing && job.state.status !== 'ended') {
				job.state.status = 'idle';
				scheduleIdleShutdown(job);
				emitRun(job, { type: 'state', state: { ...job.state } });
				void rpc.flushSync().then(() => {
					emitRun(job, { type: 'sync' });
				});
			}
			break;
	}
	emitRun(job, { type: 'pi', event });
}

export function sendRunMessage(runId: string, message: string): ActiveRunState {
	if (!activeRun || activeRun.state.runId !== runId) {
		throw new HTTPException(404, {
			message: 'No active VM session for this run.',
		});
	}
	if (
		activeRun.closing ||
		activeRun.state.status !== 'idle' ||
		!activeRun.rpc
	) {
		throw new HTTPException(409, {
			message: `Session is currently ${activeRun.closing ? 'closing' : activeRun.state.status}; wait until idle.`,
		});
	}
	if (activeRun.idleTimer) clearTimeout(activeRun.idleTimer);
	activeRun.state.status = 'running';
	activeRun.state.lastActivityAt = Date.now();
	activeRun.liveTurn = createLiveTurn(message);
	try {
		activeRun.rpc.sendPrompt(message);
	} catch (err) {
		activeRun.state.status = 'idle';
		activeRun.liveTurn = createLiveTurn();
		scheduleIdleShutdown(activeRun);
		throw new HTTPException(500, {
			message: err instanceof Error ? err.message : 'Failed to send prompt.',
		});
	}
	emitRun(activeRun, { type: 'state', state: { ...activeRun.state } });
	emitRun(activeRun, {
		type: 'user_prompt',
		text: message,
		at: new Date().toISOString(),
	});
	return { ...activeRun.state };
}

export function keepAliveRun(runId: string): ActiveRunState {
	if (!activeRun || activeRun.state.runId !== runId) {
		throw new HTTPException(404, {
			message: 'No active VM session for this run.',
		});
	}
	if (activeRun.closing || activeRun.state.status === 'ended') {
		throw new HTTPException(409, { message: 'Session is already ending.' });
	}
	if (activeRun.state.status === 'idle') {
		scheduleIdleShutdown(activeRun);
	} else {
		activeRun.state.lastActivityAt = Date.now();
	}
	const next = { ...activeRun.state };
	emitRun(activeRun, { type: 'state', state: next });
	return next;
}

export function abortRunTurn(runId: string): void {
	if (!activeRun || activeRun.state.runId !== runId) {
		throw new HTTPException(404, {
			message: 'No active VM session for this run.',
		});
	}
	activeRun.rpc?.abortTurn();
}

export async function endActiveRun(
	runId?: string,
	reason?: string,
	options?: { skipBootWait?: boolean },
): Promise<void> {
	if (!activeRun) return;
	if (runId && activeRun.state.runId !== runId) return;
	const job = activeRun;
	if (job.closePromise) return job.closePromise;
	job.closing = true;
	if (job.idleTimer) clearTimeout(job.idleTimer);

	job.closePromise = (async () => {
		if (!options?.skipBootWait && !job.closeVm && job.bootPromise) {
			await job.bootPromise.catch(() => {});
		}
		try {
			await job.rpc?.close();
		} catch {
			// Ignore close errors
		}
		try {
			await job.closeVm?.();
		} catch {
			// Ignore close errors
		}
		job.closeScene?.();

		if (job.state.status !== 'error') {
			job.state.status = 'ended';
		}
		emitRun(job, { type: 'sync' });
		emitRun(job, { type: 'ended', reason });
		job.bus.removeAllListeners();
		if (activeRun === job) activeRun = null;
	})();

	return job.closePromise;
}
