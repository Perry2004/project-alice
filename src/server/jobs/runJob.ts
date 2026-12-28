import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { HTTPException } from 'hono/http-exception';
import {
	type PiJsonEvent,
	type RpcAgentSession,
	startRpcAgent,
} from '../../agent.ts';
import { createLogger } from '../../logger.ts';
import { type RunMeta, redactSecrets } from '../../runs/meta.ts';
import { countPersistedAssistantTurns } from '../../runs/sessionSync.ts';
import { bootWorldSession } from '../../vm/session.ts';
import type { WorldActivityEvent } from '../../world/index.ts';
import type { TurnTiming } from '../../world/schema.ts';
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
import {
	closeAndFinalizeRun,
	type PreparedRunLaunch,
	prepareFreshRun,
	prepareResumeRun,
	type ResumeRunInput,
	type StartRunInput,
} from './runPrepare.ts';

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
	runsDir: string;
	resume: boolean;
	ready: boolean;
	previousMeta?: RunMeta;
	redact: (text: string) => string;
	releaseLock: () => void;
	liveTurn: LiveTurnSnapshot;
	bus: EventEmitter;
	rpc?: RpcAgentSession;
	monitor?: { elapsed(): number; pausedMs(): number };
	getWorldNowMs?: () => number;
	setActiveTurnIndex?: (index: number | undefined) => void;
	recordTurnTiming?: (timing: TurnTiming) => void;
	turnCounter: number;
	activeTurnStart?: {
		turnIndex: number;
		wallMs: number;
		guestMs: number;
		pausedMs: number;
	};
	closeVm?: (opts?: { sync?: boolean }) => Promise<void>;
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
	launch: PreparedRunLaunch,
	repoRoot: string,
): Promise<void> {
	const {
		runId,
		bundlePath,
		bundle,
		startConfig,
		initialPrompt,
		runsDir,
		paths,
		resume,
		mergeNewSeeds,
		initialClockMs,
		piSessionFile,
		piSyncedBytes,
	} = launch;
	try {
		const session = await bootWorldSession({
			config: startConfig,
			bundle,
			bundlePath,
			runId,
			runsDir,
			hvfDir: resolve(repoRoot, '.alice/hvf'),
			diskPath: paths.diskPath,
			worldStatePath: paths.worldPath,
			resume,
			mergeNewSeeds,
			initialClockMs,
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
		job.getWorldNowMs = () => scene.now().getTime();
		job.setActiveTurnIndex = scene.setActiveTurnIndex;
		job.recordTurnTiming = scene.recordTurnTiming;
		job.closeScene = scene.close;
		if (resume) {
			job.turnCounter = Math.max(
				scene.lastTurnIndex,
				countPersistedAssistantTurns(paths.sessionPath),
			);
		}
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
			{
				sessionPath: paths.sessionPath,
				resume,
				piSessionFile,
				piSyncedBytes,
			},
		);
		job.rpc = rpc;

		if (job.closing) {
			await rpc.close().catch(() => {});
			await close().catch(() => {});
			return;
		}
		scene.commitState();
		job.ready = true;

		if (initialPrompt) {
			job.state.status = 'running';
			emitRun(job, { type: 'state', state: { ...job.state } });
			emitRun(job, {
				type: 'user_prompt',
				text: job.redact(initialPrompt),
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

function launchPreparedRun(
	launch: PreparedRunLaunch,
	repoRoot: string,
): ActiveRunState {
	const redact = (text: string) =>
		redactSecrets(text, [
			launch.startConfig.key,
			launch.startConfig.decisionApiKey,
		]);
	const job: InternalRunJob = {
		state: {
			runId: launch.runId,
			world: launch.worldName,
			bundlePath: launch.bundlePath,
			model: launch.startConfig.model,
			worldModel: launch.startConfig.worldModel,
			decisionModel: launch.startConfig.decisionModel,
			thinking: launch.startConfig.thinking,
			status: 'booting',
			startedAt: new Date().toISOString(),
			lastActivityAt: Date.now(),
			idleTimeoutMs: IDLE_TIMEOUT_MS,
		},
		runsDir: launch.runsDir,
		resume: launch.resume,
		ready: false,
		previousMeta: launch.previousMeta,
		redact,
		releaseLock: launch.releaseLock,
		liveTurn: createLiveTurn(
			launch.initialPrompt ? redact(launch.initialPrompt) : null,
		),
		bus: new EventEmitter(),
		turnCounter: 0,
		closing: false,
	};
	job.bus.setMaxListeners(50);
	activeRun = job;

	job.bootPromise = bootAndAttachRunJob(job, launch, repoRoot);
	return { ...job.state };
}

function assertNoActiveRun(): void {
	if (activeRun && activeRun.state.status !== 'ended') {
		throw new HTTPException(409, {
			message: `Another VM session (${activeRun.state.runId}) is already active. End it before starting a new run.`,
		});
	}
}

export function startRunJob(
	input: StartRunInput,
	repoRoot: string,
): ActiveRunState {
	assertNoActiveRun();
	return launchPreparedRun(prepareFreshRun(input, repoRoot), repoRoot);
}

export function resumeRunJob(
	runId: string,
	input: ResumeRunInput,
	repoRoot: string,
): ActiveRunState {
	assertNoActiveRun();
	return launchPreparedRun(prepareResumeRun(runId, input, repoRoot), repoRoot);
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
	const safeMessage = activeRun.redact(message);
	activeRun.state.status = 'running';
	activeRun.state.lastActivityAt = Date.now();
	activeRun.liveTurn = createLiveTurn(safeMessage);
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
		text: safeMessage,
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
		try {
			if (!options?.skipBootWait && !job.closeVm && job.bootPromise) {
				await job.bootPromise.catch(() => {});
			}
			finishTurnTiming(job);
			const finalized = await closeAndFinalizeRun({
				runId: job.state.runId,
				runsDir: job.runsDir,
				ready: job.ready,
				resume: job.resume,
				previousMeta: job.previousMeta,
				stateStatus: job.state.status,
				stateError: job.state.error,
				reason,
				getWorldNowMs: job.getWorldNowMs,
				rpc: job.rpc,
				closeVm: job.closeVm,
				closeScene: job.closeScene,
			});
			job.state.status = finalized.status;
			if (finalized.error) job.state.error = finalized.error;

			emitRun(job, { type: 'sync' });
			emitRun(job, { type: 'ended', reason: finalized.closeError ?? reason });
			job.bus.removeAllListeners();
			if (activeRun === job) activeRun = null;
		} finally {
			job.releaseLock();
		}
	})();

	return job.closePromise;
}
