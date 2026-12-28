import type { PiJsonEvent, RpcAgentSession } from '../../agent.ts';
import type { WorldActivityEvent } from '../../world/index.ts';
import type { TurnTiming } from '../../world/schema.ts';
import {
	type ActiveRunState,
	applyPiEventToLiveTurn,
	applyWorldActivityToLiveTurn,
	createLiveTurn,
	formatPauseDetail,
	type LiveTurnSnapshot,
	latestPauseDetail,
	type RunStreamEvent,
} from './runLiveState.ts';

export interface RunEventJob {
	state: ActiveRunState;
	closing: boolean;
	liveTurn: LiveTurnSnapshot;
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
}

export function finishTurnTiming(job: RunEventJob): void {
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

export function handleWorldActivity(
	job: RunEventJob,
	event: WorldActivityEvent,
	emit: (ev: RunStreamEvent) => void,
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
			emit({ type: 'state', state: { ...job.state } });
		}
	}
	emit({
		type: 'world',
		event: { ...event, toolCallId: resolvedToolCallId },
	});
}

export function handlePiEvent(
	job: RunEventJob,
	rpc: RpcAgentSession,
	event: PiJsonEvent,
	hooks: {
		emit: (ev: RunStreamEvent) => void;
		scheduleIdleShutdown: () => void;
		clearIdleShutdown: () => void;
	},
): void {
	job.state.lastActivityAt = Date.now();
	applyPiEventToLiveTurn(job.liveTurn, event);
	switch (event.type) {
		case 'response':
			if (event.command === 'prompt' && event.success === false) {
				job.liveTurn = createLiveTurn();
				if (!job.closing && job.state.status !== 'ended') {
					job.state.status = 'idle';
					hooks.scheduleIdleShutdown();
					hooks.emit({
						type: 'error',
						message: event.error || 'Agent rejected prompt.',
					});
					hooks.emit({ type: 'state', state: { ...job.state } });
				}
			}
			break;
		case 'agent_start':
			hooks.clearIdleShutdown();
			if (job.state.status !== 'running') {
				job.state.status = 'running';
				hooks.emit({ type: 'state', state: { ...job.state } });
			}
			break;
		case 'turn_start':
			hooks.clearIdleShutdown();
			if (job.state.status !== 'running') {
				job.state.status = 'running';
				hooks.emit({ type: 'state', state: { ...job.state } });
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
				try {
					const nowMs = job.getWorldNowMs?.();
					if (nowMs !== undefined) {
						job.state.worldClockMs = nowMs;
						job.state.worldClockSyncedAt = Date.now();
					}
				} catch {
					// ignore if clock unavailable
				}
				hooks.scheduleIdleShutdown();
				hooks.emit({ type: 'state', state: { ...job.state } });
				void rpc.flushSync().then(() => {
					hooks.emit({ type: 'sync' });
				});
			}
			break;
	}
	hooks.emit({ type: 'pi', event });
}
