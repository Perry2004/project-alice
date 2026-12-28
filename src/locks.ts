import { randomUUID } from 'node:crypto';
import {
	lstatSync,
	mkdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';

const FRESH_LOCK_GUARD_MS = 2_000;
const DEFAULT_WAIT_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_WAIT_POLL_MS = 500;

export class LockError extends Error {
	readonly lockPath: string;
	readonly holderPid?: number;

	constructor(lockPath: string, message: string, holderPid?: number) {
		super(message);
		this.name = 'LockError';
		this.lockPath = lockPath;
		this.holderPid = holderPid;
	}
}

export function isPidAlive(pid: number): boolean {
	if (!Number.isInteger(pid) || pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (err) {
		return (err as NodeJS.ErrnoException).code === 'EPERM';
	}
}

export function writeFileAtomic(filePath: string, content: string): void {
	const dir = dirname(filePath);
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const tmpPath = `${filePath}.tmp.${process.pid}.${randomUUID().slice(0, 6)}`;
	try {
		writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
		renameSync(tmpPath, filePath);
	} catch (err) {
		rmSync(tmpPath, { force: true });
		throw err;
	}
}

interface LockInspection {
	exists: boolean;
	locked: boolean;
	holderPid?: number;
}

function inspectLockFile(lockPath: string): LockInspection {
	let st: ReturnType<typeof lstatSync>;
	try {
		st = lstatSync(lockPath);
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
			return { exists: false, locked: false };
		}
		throw err;
	}
	if (!st.isFile() || st.isSymbolicLink()) {
		throw Error(`Lock path is not a regular file: ${lockPath}`);
	}
	let rawText: string;
	try {
		rawText = readFileSync(lockPath, 'utf8');
	} catch (err) {
		const code = (err as NodeJS.ErrnoException).code;
		if (code === 'ENOENT') return { exists: false, locked: false };
		if (code === 'EACCES' || code === 'EPERM') {
			return { exists: true, locked: true };
		}
		throw err;
	}
	try {
		const raw = JSON.parse(rawText) as { pid?: unknown };
		if (typeof raw.pid === 'number') {
			return isPidAlive(raw.pid)
				? { exists: true, locked: true, holderPid: raw.pid }
				: { exists: true, locked: false, holderPid: raw.pid };
		}
		return {
			exists: true,
			locked: Date.now() - st.mtimeMs < FRESH_LOCK_GUARD_MS,
		};
	} catch {
		return {
			exists: true,
			locked: Date.now() - st.mtimeMs < FRESH_LOCK_GUARD_MS,
		};
	}
}

function makeRelease(lockPath: string, token: string): () => void {
	let released = false;
	return () => {
		if (released) return;
		released = true;
		try {
			const st = lstatSync(lockPath);
			if (!st.isFile() || st.isSymbolicLink()) return;
			const raw = JSON.parse(readFileSync(lockPath, 'utf8')) as {
				token?: unknown;
			};
			if (raw.token === token) {
				rmSync(lockPath, { force: true });
			}
		} catch {
			// Lock file already removed or inaccessible.
		}
	};
}

function tryReapAndAcquire(
	lockPath: string,
	payload: string,
	token: string,
): (() => void) | null {
	const reapPath = `${lockPath}.reap`;
	const reapToken = randomUUID();
	const reapPayload = `${JSON.stringify({
		pid: process.pid,
		token: reapToken,
		at: new Date().toISOString(),
	})}\n`;
	try {
		writeFileSync(reapPath, reapPayload, {
			encoding: 'utf8',
			mode: 0o600,
			flag: 'wx',
		});
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
		const reapInfo = inspectLockFile(reapPath);
		if (!reapInfo.locked && reapInfo.exists) {
			try {
				const st = lstatSync(reapPath);
				if (Date.now() - st.mtimeMs >= FRESH_LOCK_GUARD_MS) {
					const trash = `${reapPath}.stale.${process.pid}.${randomUUID().slice(0, 6)}`;
					renameSync(reapPath, trash);
					rmSync(trash, { force: true });
				}
			} catch {
				// Another process already cleaned or replaced the reap lock.
			}
		}
		return null;
	}
	const releaseReap = makeRelease(reapPath, reapToken);
	try {
		const info = inspectLockFile(lockPath);
		if (info.locked) return null;
		if (info.exists) {
			rmSync(lockPath, { force: true });
		}
		writeFileSync(lockPath, payload, {
			encoding: 'utf8',
			mode: 0o600,
			flag: 'wx',
		});
		return makeRelease(lockPath, token);
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === 'EEXIST') return null;
		throw err;
	} finally {
		releaseReap();
	}
}

export function isFileLocked(lockPath: string): boolean {
	try {
		return inspectLockFile(lockPath).locked;
	} catch {
		return false;
	}
}

export function acquireFileLock(lockPath: string, label?: string): () => void {
	mkdirSync(dirname(lockPath), { recursive: true, mode: 0o700 });
	const token = randomUUID();
	const payload = `${JSON.stringify({
		pid: process.pid,
		token,
		at: new Date().toISOString(),
	})}\n`;
	const name = label ?? lockPath;

	for (let attempt = 0; attempt < 3; attempt++) {
		try {
			writeFileSync(lockPath, payload, {
				encoding: 'utf8',
				mode: 0o600,
				flag: 'wx',
			});
			return makeRelease(lockPath, token);
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
			const info = inspectLockFile(lockPath);
			if (info.locked) {
				const holder =
					info.holderPid !== undefined ? ` (PID ${info.holderPid})` : '';
				throw new LockError(
					lockPath,
					`${name} is currently locked by another process${holder}.`,
					info.holderPid,
				);
			}
			if (info.exists) {
				const reaped = tryReapAndAcquire(lockPath, payload, token);
				if (reaped) return reaped;
			}
		}
	}

	const finalInfo = inspectLockFile(lockPath);
	const holder =
		finalInfo.holderPid !== undefined ? ` (PID ${finalInfo.holderPid})` : '';
	throw new LockError(
		lockPath,
		`${name} is currently locked by another process${holder}.`,
		finalInfo.holderPid,
	);
}

function sleepMs(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function acquireFileLockWithWait(
	lockPath: string,
	options?: {
		label?: string;
		timeoutMs?: number;
		pollMs?: number;
		isCancelled?: () => boolean;
		onWait?: (holderPid?: number) => void;
	},
): Promise<() => void> {
	const timeoutMs = options?.timeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS;
	const pollMs = options?.pollMs ?? DEFAULT_WAIT_POLL_MS;
	const label = options?.label ?? lockPath;
	const deadline = Date.now() + timeoutMs;
	let notified = false;

	for (;;) {
		if (options?.isCancelled?.()) {
			throw Error(`Cancelled while waiting for ${label}.`);
		}
		try {
			return acquireFileLock(lockPath, label);
		} catch (err) {
			if (!(err instanceof LockError)) throw err;
			if (!notified) {
				notified = true;
				options?.onWait?.(err.holderPid);
			}
			const remaining = deadline - Date.now();
			if (remaining <= 0) {
				throw new LockError(
					lockPath,
					`Timed out waiting for ${label} after ${Math.round(timeoutMs / 1000)}s.`,
					err.holderPid,
				);
			}
			await sleepMs(Math.min(pollMs, remaining));
		}
	}
}
