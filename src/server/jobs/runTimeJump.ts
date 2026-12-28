import { HTTPException } from 'hono/http-exception';
import type { RpcAgentSession } from '../../agent.ts';
import { readRunMeta, updateRunMeta } from '../../runs/meta.ts';
import {
	appendTimeJumpEntry,
	assertWritableSessionPath,
} from '../../runs/sessionSync.ts';
import {
	LIVE_TIME_JUMP_MIN_LEAD_MS,
	parseTimeJumpSpec,
	resolveTimeJumpTarget,
	type TimeJumpSpec,
	TimeJumpValidationError,
	validateTimeNote,
} from '../../world/runtime/time.ts';
import type { TimeJumpRecord } from '../../world/schema.ts';
import { clearIdleShutdown } from './runIdleTimeout.ts';
import type { ActiveRunState, RunStreamEvent } from './runLiveState.ts';

export interface TimeJumpJobHandle {
	state: ActiveRunState;
	runsDir: string;
	sessionPath: string;
	closing: boolean;
	timeJumpPromise?: Promise<unknown>;
	idleTimer?: ReturnType<typeof setTimeout>;
	rpc?: RpcAgentSession;
	getWorldNowMs?: () => number;
	advanceTime?: (input: {
		spec: TimeJumpSpec;
		note?: string;
		onBeforeMutate?: () => void;
	}) => Promise<TimeJumpRecord>;
}

export async function executeRunTimeJump(
	job: TimeJumpJobHandle,
	runId: string,
	input: { time: string; note?: string },
	hooks: {
		emit: (ev: RunStreamEvent) => void;
		scheduleIdleShutdown: () => void;
		failClosed: (reason: string) => void;
	},
): Promise<{ run: ActiveRunState; jump: TimeJumpRecord }> {
	if (
		job.closing ||
		job.timeJumpPromise !== undefined ||
		job.state.status !== 'idle' ||
		!job.advanceTime ||
		!job.rpc
	) {
		throw new HTTPException(409, {
			message:
				job.state.status === 'running'
					? 'Cannot change time while a turn is actively running. Wait until idle.'
					: `Session is currently ${job.closing ? 'closing' : job.timeJumpPromise !== undefined ? 'advancing time' : job.state.status}; wait until idle.`,
		});
	}

	let spec: TimeJumpSpec;
	let note: string | undefined;
	try {
		spec = parseTimeJumpSpec(input.time);
		note = validateTimeNote(input.note);
		const currentMs = job.getWorldNowMs?.();
		if (currentMs !== undefined) {
			resolveTimeJumpTarget(spec, currentMs, {
				minLeadMs: spec.kind === 'absolute' ? LIVE_TIME_JUMP_MIN_LEAD_MS : 0,
			});
		}
	} catch (err) {
		throw new HTTPException(400, {
			message: err instanceof Error ? err.message : String(err),
		});
	}

	const rpc = job.rpc;
	const advanceTime = job.advanceTime;
	clearIdleShutdown(job);

	const runJump = (async () => {
		let mutated = false;
		try {
			// Preflight writability, metadata presence, and strict transcript flush before mutating VM.
			assertWritableSessionPath(job.sessionPath);
			if (!readRunMeta(runId, job.runsDir)) {
				throw Error('Run metadata is missing or unreadable.');
			}
			await rpc.flushStrict();

			const jump = await advanceTime({
				spec,
				note,
				onBeforeMutate: () => {
					mutated = true;
				},
			});
			appendTimeJumpEntry(job.sessionPath, jump);
			const nextMs = Date.parse(jump.to);
			const updated = updateRunMeta(
				runId,
				{ lastWorldClockMs: nextMs },
				job.runsDir,
			);
			if (!updated) {
				throw Error('Failed to persist updated run metadata.');
			}
			job.state.worldClockMs = nextMs;
			job.state.worldClockSyncedAt = Date.now();
			hooks.scheduleIdleShutdown();
			const nextState = { ...job.state };
			hooks.emit({ type: 'state', state: nextState });
			hooks.emit({ type: 'sync' });
			return { run: nextState, jump };
		} catch (err) {
			if (
				!mutated &&
				(err instanceof HTTPException || err instanceof TimeJumpValidationError)
			) {
				if (!job.closing && job.state.status === 'idle') {
					hooks.scheduleIdleShutdown();
				}
				if (err instanceof HTTPException) throw err;
				throw new HTTPException(400, { message: err.message });
			}
			const msg = err instanceof Error ? err.message : String(err);
			if (mutated) {
				// Fail closed on uncertain VM or persistence state so retries cannot double-advance.
				job.state.status = 'error';
				job.state.error = `Time jump failed in uncertain state: ${msg}`;
				hooks.emit({ type: 'error', message: job.state.error });
				hooks.emit({ type: 'state', state: { ...job.state } });
				hooks.failClosed(job.state.error);
			} else if (!job.closing && job.state.status === 'idle') {
				hooks.scheduleIdleShutdown();
			}
			throw new HTTPException(500, { message: msg });
		}
	})();

	job.timeJumpPromise = runJump;
	try {
		return await runJump;
	} finally {
		if (job.timeJumpPromise === runJump) {
			job.timeJumpPromise = undefined;
		}
	}
}
