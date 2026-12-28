import type { EventEmitter } from 'node:events';
import type { RpcAgentSession } from '../../agent.ts';
import { createLogger } from '../../logger.ts';
import type { RunMeta } from '../../runs/meta.ts';
import { finishTurnTiming, type RunEventJob } from './runEvents.ts';
import { clearIdleShutdown } from './runIdleTimeout.ts';
import type { RunStreamEvent } from './runLiveState.ts';
import { closeAndFinalizeRun } from './runPrepare.ts';

const log = createLogger('server:run');

export interface ShutdownRunJob extends RunEventJob {
	runsDir: string;
	ready: boolean;
	resume: boolean;
	previousMeta?: RunMeta;
	bus: EventEmitter;
	rpc?: RpcAgentSession;
	closeVm?: (opts?: { sync?: boolean }) => Promise<void>;
	closeScene?: () => void;
	bootPromise?: Promise<void>;
	timeJumpPromise?: Promise<unknown>;
	idleTimer?: ReturnType<typeof setTimeout>;
	releaseLock: () => void;
}

export async function executeRunShutdown(
	job: ShutdownRunJob,
	options: {
		reason?: string;
		skipBootWait?: boolean;
		emit: (ev: RunStreamEvent) => void;
		onDetach: () => void;
	},
): Promise<void> {
	let persistenceError: Error | undefined;
	try {
		if (
			!options.skipBootWait &&
			!job.closeVm &&
			job.bootPromise !== undefined
		) {
			await job.bootPromise.catch(() => {});
		}
		if (job.timeJumpPromise !== undefined) {
			await job.timeJumpPromise.catch(() => {});
		}

		let timingError: string | undefined;
		try {
			finishTurnTiming(job);
		} catch (err) {
			persistenceError = err instanceof Error ? err : Error(String(err));
			timingError = persistenceError.message;
			log.error(
				{ err, runId: job.state.runId, reason: options.reason },
				'Failed to persist turn timing during shutdown',
			);
		}

		let closeError: string | undefined;
		try {
			const finalized = await closeAndFinalizeRun({
				runId: job.state.runId,
				runsDir: job.runsDir,
				ready: job.ready,
				resume: job.resume,
				previousMeta: job.previousMeta,
				stateStatus: timingError ? 'error' : job.state.status,
				stateError: job.state.error ?? timingError,
				reason: options.reason,
				getWorldNowMs: job.getWorldNowMs,
				rpc: job.rpc,
				closeVm: job.closeVm,
				closeScene: job.closeScene,
			});
			job.state.status = finalized.status;
			if (finalized.error) job.state.error = finalized.error;
			if (finalized.closeError) {
				persistenceError = persistenceError ?? Error(finalized.closeError);
			}
			closeError = finalized.closeError ?? timingError;
		} catch (err) {
			const errObj = err instanceof Error ? err : Error(String(err));
			persistenceError = persistenceError ?? errObj;
			closeError = errObj.message;
			log.error(
				{ err, runId: job.state.runId, reason: options.reason },
				'Shutdown finalize failed',
			);
			job.state.status = 'error';
			job.state.error = job.state.error ?? closeError;
		}

		options.emit({ type: 'sync' });
		options.emit({ type: 'ended', reason: closeError ?? options.reason });
	} finally {
		clearIdleShutdown(job);
		job.bus.removeAllListeners();
		options.onDetach();
		try {
			job.releaseLock();
		} catch (err) {
			log.error({ err, runId: job.state.runId }, 'Failed to release run lock');
		}
	}

	if (persistenceError) {
		throw persistenceError;
	}
}
