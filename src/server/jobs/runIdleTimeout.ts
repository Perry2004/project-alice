import { createLogger } from '../../logger.ts';

const log = createLogger('server:run');

export const VM_IDLE_TIMEOUT_ENV = 'ALICE_VM_IDLE_TIMEOUT_MS';
export const DEFAULT_VM_IDLE_TIMEOUT_MS = 15 * 60 * 1000;

export interface IdleTimerJob {
	state: {
		runId: string;
		status: string;
		lastActivityAt: number;
		idleTimeoutMs: number;
	};
	closing: boolean;
	timeJumpPromise?: Promise<unknown>;
	idleTimer?: ReturnType<typeof setTimeout>;
}

export function resolveVmIdleTimeoutMs(
	raw: string | undefined = process.env[VM_IDLE_TIMEOUT_ENV],
): number {
	if (raw === undefined) return DEFAULT_VM_IDLE_TIMEOUT_MS;
	const trimmed = raw.trim();
	if (!trimmed) return DEFAULT_VM_IDLE_TIMEOUT_MS;
	const parsed = Number(trimmed);
	if (!Number.isFinite(parsed)) {
		log.warn(
			{ env: VM_IDLE_TIMEOUT_ENV, value: raw },
			'Invalid VM idle timeout env value; using default',
		);
		return DEFAULT_VM_IDLE_TIMEOUT_MS;
	}
	if (parsed <= 0) return 0;
	return Math.floor(parsed);
}

export function formatIdleTimeoutDuration(ms: number): string {
	if (ms >= 60_000 && ms % 60_000 === 0) {
		const mins = ms / 60_000;
		return `${mins} minute${mins === 1 ? '' : 's'}`;
	}
	if (ms >= 1_000 && ms % 1_000 === 0) {
		const secs = ms / 1_000;
		return `${secs} second${secs === 1 ? '' : 's'}`;
	}
	return `${ms}ms`;
}

export function clearIdleShutdown(job: {
	idleTimer?: ReturnType<typeof setTimeout>;
}): void {
	if (job.idleTimer) {
		clearTimeout(job.idleTimer);
		job.idleTimer = undefined;
	}
}

export function armIdleShutdown(
	job: IdleTimerJob,
	options: {
		isActive: () => boolean;
		onTimeout: (reason: string) => void;
	},
): void {
	clearIdleShutdown(job);
	job.state.lastActivityAt = Date.now();
	if (job.closing) return;
	const timeoutMs = job.state.idleTimeoutMs;
	if (timeoutMs <= 0) return;

	job.idleTimer = setTimeout(() => {
		job.idleTimer = undefined;
		if (
			!options.isActive() ||
			job.closing ||
			job.state.status !== 'idle' ||
			job.timeJumpPromise !== undefined
		) {
			return;
		}
		options.onTimeout(`Idle timeout (${formatIdleTimeoutDuration(timeoutMs)})`);
	}, timeoutMs);
	job.idleTimer.unref();
}
