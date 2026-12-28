import { randomUUID } from 'node:crypto';
import {
	existsSync,
	lstatSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';

export interface RunPaths {
	layout: 'folder' | 'flat';
	dir: string;
	sessionPath: string;
	worldPath: string;
	bundlePath: string;
	metaPath: string;
	diskPath: string;
	lockPath: string;
}

const RUN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function isValidRunId(runId: string): boolean {
	return RUN_ID_RE.test(runId) && !runId.includes('..');
}

export function assertValidRunId(runId: string): string {
	if (!isValidRunId(runId)) {
		throw Error(`Invalid run ID: "${runId}"`);
	}
	return runId;
}

export function isRegularFile(path: string): boolean {
	try {
		const st = lstatSync(path);
		return st.isFile() && !st.isSymbolicLink();
	} catch {
		return false;
	}
}

function isRealDir(path: string): boolean {
	try {
		const st = lstatSync(path);
		return st.isDirectory() && !st.isSymbolicLink();
	} catch {
		return false;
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

export function folderRunPaths(
	runId: string,
	runsDir = '.alice/runs',
): RunPaths {
	assertValidRunId(runId);
	const dir = resolve(runsDir, runId);
	return {
		layout: 'folder',
		dir,
		sessionPath: resolve(dir, 'session.jsonl'),
		worldPath: resolve(dir, 'world.json'),
		bundlePath: resolve(dir, 'bundle.json'),
		metaPath: resolve(dir, 'meta.json'),
		diskPath: resolve(dir, 'disk.ext4'),
		lockPath: resolve(dir, '.lock'),
	};
}

export function flatRunPaths(runId: string, runsDir = '.alice/runs'): RunPaths {
	assertValidRunId(runId);
	const base = resolve(runsDir);
	return {
		layout: 'flat',
		dir: base,
		sessionPath: resolve(base, `${runId}.jsonl`),
		worldPath: resolve(base, `${runId}.world.json`),
		bundlePath: resolve(base, `${runId}.bundle.json`),
		metaPath: resolve(base, `${runId}.meta.json`),
		diskPath: resolve(base, `${runId}.disk.ext4`),
		lockPath: resolve(base, `${runId}.lock`),
	};
}

function isRecognizedRunDir(paths: RunPaths): boolean {
	return (
		isRegularFile(paths.metaPath) ||
		isRegularFile(paths.sessionPath) ||
		isRegularFile(paths.worldPath)
	);
}

export function ensureRunDir(runId: string, runsDir = '.alice/runs'): RunPaths {
	const paths = folderRunPaths(runId, runsDir);
	if (existsSync(paths.dir) && !isRealDir(paths.dir)) {
		throw Error(`Run directory is not a regular directory: ${paths.dir}`);
	}
	mkdirSync(paths.dir, { recursive: true, mode: 0o700 });
	return paths;
}

export function resolveRunPaths(
	runId: string,
	runsDir = '.alice/runs',
): RunPaths | null {
	if (!isValidRunId(runId)) return null;
	const folder = folderRunPaths(runId, runsDir);
	if (isRealDir(folder.dir) && isRecognizedRunDir(folder)) return folder;

	const flat = flatRunPaths(runId, runsDir);
	if (isRegularFile(flat.sessionPath) || isRegularFile(flat.worldPath)) {
		return flat;
	}

	return null;
}

function isPidAlive(pid: number): boolean {
	if (!Number.isInteger(pid) || pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (err) {
		return (err as NodeJS.ErrnoException).code === 'EPERM';
	}
}

export function isRunLocked(runId: string, runsDir = '.alice/runs'): boolean {
	const paths = resolveRunPaths(runId, runsDir);
	if (!paths || !isRegularFile(paths.lockPath)) return false;
	try {
		const st = lstatSync(paths.lockPath);
		const raw = JSON.parse(readFileSync(paths.lockPath, 'utf8')) as {
			pid?: unknown;
		};
		if (typeof raw.pid === 'number' && isPidAlive(raw.pid)) return true;
		if (Date.now() - st.mtimeMs < 2_000) return true;
	} catch {
		try {
			const st = lstatSync(paths.lockPath);
			if (Date.now() - st.mtimeMs < 2_000) return true;
		} catch {
			return false;
		}
	}
	return false;
}

export function acquireRunLock(
	runId: string,
	runsDir = '.alice/runs',
): () => void {
	const paths = ensureRunDir(runId, runsDir);
	const payload = `${JSON.stringify({ pid: process.pid, at: new Date().toISOString() })}\n`;
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			writeFileSync(paths.lockPath, payload, {
				encoding: 'utf8',
				mode: 0o600,
				flag: 'wx',
			});
			let released = false;
			return () => {
				if (released) return;
				released = true;
				rmSync(paths.lockPath, { force: true });
			};
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
			if (isRunLocked(runId, runsDir)) {
				throw Error(`Run "${runId}" is currently locked by another process.`);
			}
			rmSync(paths.lockPath, { force: true });
		}
	}
	throw Error(`Could not acquire lock for run "${runId}".`);
}

export function listAllRunIds(runsDir = '.alice/runs'): string[] {
	const dir = resolve(runsDir);
	if (!existsSync(dir)) return [];

	const ids = new Set<string>();
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (entry.isSymbolicLink()) continue;
		if (entry.isDirectory()) {
			if (!isValidRunId(entry.name)) continue;
			const sub = folderRunPaths(entry.name, runsDir);
			if (isRecognizedRunDir(sub)) ids.add(entry.name);
		} else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
			const id = entry.name.slice(0, -'.jsonl'.length);
			if (isValidRunId(id)) ids.add(id);
		}
	}
	return [...ids].sort((a, b) => b.localeCompare(a));
}

export function hasRunDisk(runId: string, runsDir = '.alice/runs'): boolean {
	const paths = resolveRunPaths(runId, runsDir);
	return Boolean(paths && isRegularFile(paths.diskPath));
}

export function getRunDiskSizeBytes(
	runId: string,
	runsDir = '.alice/runs',
): number {
	const paths = resolveRunPaths(runId, runsDir);
	if (!paths) return 0;
	try {
		const st = lstatSync(paths.diskPath);
		if (!st.isFile() || st.isSymbolicLink()) return 0;
		return st.blocks > 0 ? st.blocks * 512 : st.size;
	} catch {
		return 0;
	}
}

export function deleteRunStorage(
	runId: string,
	runsDir = '.alice/runs',
): boolean {
	const paths = resolveRunPaths(runId, runsDir);
	if (!paths) return false;
	if (paths.layout === 'folder') {
		const release = acquireRunLock(runId, runsDir);
		try {
			rmSync(paths.dir, { recursive: true, force: true });
			return true;
		} finally {
			release();
		}
	}
	if (isRunLocked(runId, runsDir)) {
		throw Error(`Run "${runId}" is currently active and cannot be deleted.`);
	}
	rmSync(paths.sessionPath, { force: true });
	rmSync(paths.worldPath, { force: true });
	return true;
}

export function deleteRunDisk(runId: string, runsDir = '.alice/runs'): boolean {
	const paths = resolveRunPaths(runId, runsDir);
	if (!paths || !isRegularFile(paths.diskPath)) return false;
	if (paths.layout === 'folder') {
		const release = acquireRunLock(runId, runsDir);
		try {
			if (!isRegularFile(paths.diskPath)) return false;
			rmSync(paths.diskPath, { force: true });
			return true;
		} finally {
			release();
		}
	}
	if (isRunLocked(runId, runsDir)) {
		throw Error(`Run "${runId}" is currently active; VM disk cannot be freed.`);
	}
	rmSync(paths.diskPath, { force: true });
	return true;
}
