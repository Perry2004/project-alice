import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { HTTPException } from 'hono/http-exception';
import { type RpcAgentSession, startRpcAgent } from '../../agent.ts';
import { collectRoleApiKeys } from '../../llm/provider.ts';
import { createLogger } from '../../logger.ts';
import { type RunMeta, redactSecrets } from '../../runs/meta.ts';
import { countPersistedAssistantTurns } from '../../runs/sessionSync.ts';
import { bootWorldSession } from '../../vm/session.ts';
import type { TimeJumpSpec } from '../../world/runtime/time.ts';
import type { TimeJumpRecord, TurnTiming } from '../../world/schema.ts';
import { handlePiEvent, handleWorldActivity } from './runEvents.ts';
import {
	armIdleShutdown,
	clearIdleShutdown,
	resolveVmIdleTimeoutMs,
} from './runIdleTimeout.ts';
import {
	type ActiveRunState,
	cloneLiveTurn,
	createLiveTurn,
	type LiveTurnSnapshot,
	latestPauseDetail,
	type RunStreamEvent,
} from './runLiveState.ts';
import {
	type PreparedRunLaunch,
	prepareFreshRun,
	prepareResumeRun,
	type ResumeRunInput,
	type StartRunInput,
} from './runPrepare.ts';
import { executeRunShutdown } from './runShutdown.ts';
import { executeRunTimeJump } from './runTimeJump.ts';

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

interface InternalRunJob {
	state: ActiveRunState;
	runsDir: string;
	sessionPath: string;
	resume: boolean;
	ready: boolean;
	timeJumpPromise?: Promise<unknown>;
	previousMeta?: RunMeta;
	redact: (text: string) => string;
	releaseLock: () => void;
	liveTurn: LiveTurnSnapshot;
	bus: EventEmitter;
	rpc?: RpcAgentSession;
	monitor?: { elapsed(): number; pausedMs(): number };
	getWorldNowMs?: () => number;
	advanceTime?: (input: {
		spec: TimeJumpSpec;
		note?: string;
		onBeforeMutate?: () => void;
	}) => Promise<TimeJumpRecord>;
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

function endActiveRunDetached(runId: string, reason: string) {
	void endActiveRun(runId, reason).catch((err) => {
		log.error({ err, runId, reason }, 'Background run shutdown failed');
	});
}

function scheduleIdleShutdown(job: InternalRunJob) {
	armIdleShutdown(job, {
		isActive: () => activeRun === job,
		onTimeout: (reason) => {
			log.info(
				{
					runId: job.state.runId,
					idleTimeoutMs: job.state.idleTimeoutMs,
					reason,
				},
				'Auto-shutting down idle VM session',
			);
			endActiveRunDetached(job.state.runId, reason);
		},
	});
}

function syncWorldClockSnapshot(job: InternalRunJob) {
	try {
		const nowMs = job.getWorldNowMs?.();
		if (nowMs !== undefined) {
			job.state.worldClockMs = nowMs;
			job.state.worldClockSyncedAt = Date.now();
		}
	} catch {
		// ignore if clock not started
	}
}

export function getActiveRunState(): ActiveRunState | null {
	if (!activeRun) return null;
	syncWorldClockSnapshot(activeRun);
	return { ...activeRun.state };
}

export function subscribeRun(
	runId: string,
	listener: (ev: RunStreamEvent) => void,
): (() => void) | null {
	if (!activeRun || activeRun.state.runId !== runId) return null;
	const job = activeRun;
	syncWorldClockSnapshot(job);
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
			onActivity: (event) =>
				handleWorldActivity(job, event, (ev) => emitRun(job, ev)),
			onPauseChange: (paused) => {
				if (job.closing) return;
				syncWorldClockSnapshot(job);
				job.state.vmPaused = paused;
				job.state.vmPausedSince = paused ? Date.now() : undefined;
				job.state.vmPauseDetail = paused
					? latestPauseDetail(job.liveTurn)
					: undefined;
				emitRun(job, { type: 'state', state: { ...job.state } });
			},
		});
		if (!session) return;

		const { scene, vm, monitor, close, advanceTime } = session;
		job.monitor = monitor;
		job.getWorldNowMs = () => scene.now().getTime();
		job.advanceTime = advanceTime;
		job.setActiveTurnIndex = scene.setActiveTurnIndex;
		job.recordTurnTiming = scene.recordTurnTiming;
		job.closeScene = scene.close;
		job.state.worldClockMs = scene.now().getTime();
		job.state.worldClockSyncedAt = Date.now();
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
					handlePiEvent(job, rpc, event, {
						emit: (ev) => emitRun(job, ev),
						scheduleIdleShutdown: () => scheduleIdleShutdown(job),
						clearIdleShutdown: () => clearIdleShutdown(job),
					});
				},
				onExit(err) {
					if (job.closing) return;
					if (err) {
						job.state.status = 'error';
						job.state.error = err.message;
						emitRun(job, { type: 'error', message: err.message });
					}
					endActiveRunDetached(runId, err ? err.message : 'Guest Pi exited');
				},
			},
			runsDir,
			{
				sessionPath: paths.sessionPath,
				resume,
				searchEnabled: scene.routing.search !== false,
				gatewayApiKey: session.gatewayApiKey,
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
		await endActiveRun(runId, msg, { skipBootWait: true }).catch((closeErr) => {
			log.error(
				{ err: closeErr, runId },
				'Failed to clean up after run boot failure',
			);
		});
	}
}

function launchPreparedRun(
	launch: PreparedRunLaunch,
	repoRoot: string,
): ActiveRunState {
	const redact = (text: string) =>
		redactSecrets(
			text,
			collectRoleApiKeys({
				agent: launch.startConfig.agent,
				world: launch.startConfig.world,
				decision: launch.startConfig.decision,
			}),
		);
	const job: InternalRunJob = {
		state: {
			runId: launch.runId,
			world: launch.worldName,
			bundlePath: launch.bundlePath,
			model: launch.startConfig.agent.model,
			worldModel: launch.startConfig.world.model,
			decisionModel: launch.startConfig.decision.model,
			thinking: launch.startConfig.agent.thinking,
			status: 'booting',
			startedAt: new Date().toISOString(),
			lastActivityAt: Date.now(),
			idleTimeoutMs: resolveVmIdleTimeoutMs(),
			worldClockMs: launch.initialClockMs ?? Date.parse(launch.bundle.now),
			worldClockSyncedAt: Date.now(),
		},
		runsDir: launch.runsDir,
		sessionPath: launch.paths.sessionPath,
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

export function sendRunMessage(runId: string, message: string): ActiveRunState {
	if (!activeRun || activeRun.state.runId !== runId) {
		throw new HTTPException(404, {
			message: 'No active VM session for this run.',
		});
	}
	if (
		activeRun.closing ||
		activeRun.timeJumpPromise !== undefined ||
		activeRun.state.status !== 'idle' ||
		!activeRun.rpc
	) {
		throw new HTTPException(409, {
			message: `Session is currently ${activeRun.closing ? 'closing' : activeRun.timeJumpPromise !== undefined ? 'advancing time' : activeRun.state.status}; wait until idle.`,
		});
	}
	clearIdleShutdown(activeRun);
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

export async function advanceRunTime(
	runId: string,
	input: { time: string; note?: string },
): Promise<{ run: ActiveRunState; jump: TimeJumpRecord }> {
	if (!activeRun || activeRun.state.runId !== runId) {
		throw new HTTPException(404, {
			message: 'No active VM session for this run.',
		});
	}
	const job = activeRun;
	return executeRunTimeJump(job, runId, input, {
		emit: (ev) => emitRun(job, ev),
		scheduleIdleShutdown: () => scheduleIdleShutdown(job),
		failClosed: (reason) => endActiveRunDetached(runId, reason),
	});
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
	syncWorldClockSnapshot(activeRun);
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
	options?: { skipBootWait?: boolean; rejectDuringTimeJump?: boolean },
): Promise<void> {
	if (!activeRun) return;
	if (runId && activeRun.state.runId !== runId) return;
	const job = activeRun;
	if (job.closePromise) return job.closePromise;
	if (options?.rejectDuringTimeJump && job.timeJumpPromise !== undefined) {
		throw new HTTPException(409, {
			message:
				'Cannot end session while a time jump is in progress. Wait a moment and try again.',
		});
	}
	job.closing = true;
	clearIdleShutdown(job);

	job.closePromise = executeRunShutdown(job, {
		reason,
		skipBootWait: options?.skipBootWait,
		emit: (ev) => emitRun(job, ev),
		onDetach: () => {
			if (activeRun === job) activeRun = null;
		},
	});

	return job.closePromise;
}
