import {
	existsSync,
	lstatSync,
	mkdirSync,
	readdirSync,
	rmdirSync,
	rmSync,
} from 'node:fs';
import { resolve } from 'node:path';
import {
	acquireFileLock,
	isFileLocked,
	LockError,
	writeFileAtomic,
} from '../locks.ts';

export { LockError, writeFileAtomic };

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
		diskPath: resolve(dir, 'disk.qcow2'),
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
		diskPath: resolve(base, `${runId}.disk.qcow2`),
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

function cleanupEmptyDir(dir: string): void {
	try {
		if (existsSync(dir) && readdirSync(dir).length === 0) {
			rmdirSync(dir);
		}
	} catch {
		// Leave directory if non-empty or already removed
	}
}

export function isRunLocked(runId: string, runsDir = '.alice/runs'): boolean {
	const paths = resolveRunPaths(runId, runsDir);
	if (!paths) return false;
	if (isFileLocked(paths.lockPath)) return true;
	return (
		paths.layout === 'flat' &&
		isFileLocked(folderRunPaths(runId, runsDir).lockPath)
	);
}

export function acquireRunLock(
	runId: string,
	runsDir = '.alice/runs',
): () => void {
	const paths = ensureRunDir(runId, runsDir);
	return acquireFileLock(paths.lockPath, `Run "${runId}"`);
}

export function acquireFlatAndFolderRunLock(
	runId: string,
	runsDir = '.alice/runs',
): () => void {
	const folder = folderRunPaths(runId, runsDir);
	const flat = flatRunPaths(runId, runsDir);
	const folderExisted = existsSync(folder.dir);
	const releaseFolder = acquireRunLock(runId, runsDir);
	let releaseFlat: () => void;
	try {
		releaseFlat = acquireFileLock(flat.lockPath, `Run "${runId}"`);
	} catch (err) {
		releaseFolder();
		if (!folderExisted) cleanupEmptyDir(folder.dir);
		throw err;
	}
	let released = false;
	return () => {
		if (released) return;
		released = true;
		releaseFlat();
		releaseFolder();
		if (!folderExisted) cleanupEmptyDir(folder.dir);
	};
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
		return typeof st.blocks === 'number' ? st.blocks * 512 : st.size;
	} catch {
		return 0;
	}
}

export function deletePinnedRunStorage(paths: RunPaths): boolean {
	if (paths.layout === 'folder') {
		rmSync(paths.dir, { recursive: true, force: true });
		return true;
	}
	rmSync(paths.sessionPath, { force: true });
	rmSync(paths.worldPath, { force: true });
	return true;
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
			const rechecked = resolveRunPaths(runId, runsDir);
			if (rechecked?.layout !== 'folder') return false;
			rmSync(rechecked.dir, { recursive: true, force: true });
			return true;
		} finally {
			release();
		}
	}
	const release = acquireFlatAndFolderRunLock(runId, runsDir);
	try {
		const rechecked = resolveRunPaths(runId, runsDir);
		if (rechecked?.layout !== 'flat') {
			throw new LockError(
				paths.lockPath,
				`Run "${runId}" changed layout concurrently and cannot be deleted.`,
			);
		}
		rmSync(rechecked.sessionPath, { force: true });
		rmSync(rechecked.worldPath, { force: true });
		return true;
	} finally {
		release();
	}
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
	const release = acquireFlatAndFolderRunLock(runId, runsDir);
	try {
		const rechecked = resolveRunPaths(runId, runsDir);
		if (rechecked?.layout !== 'flat' || !isRegularFile(rechecked.diskPath)) {
			return false;
		}
		rmSync(rechecked.diskPath, { force: true });
		return true;
	} finally {
		release();
	}
}
