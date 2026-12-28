import {
	appendFileSync,
	existsSync,
	lstatSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { acquireFileLock, writeFileAtomic } from '../../locks.ts';
import type { EnchantPrinter } from './stream.ts';
import {
	type DraftState,
	type EnchantCheckpoint,
	EnchantCheckpointSchema,
	type EnchantLiveEvent,
	type EnchantStage,
	type ReviewHistoryEntry,
	type ReviewIssue,
} from './types.ts';

function replaceBundleSuffix(bundlePath: string, suffix: string): string {
	if (/\.bundle\.ya?ml$/i.test(bundlePath)) {
		return bundlePath.replace(/\.bundle\.ya?ml$/i, suffix);
	}
	if (/\.ya?ml$/i.test(bundlePath)) {
		return bundlePath.replace(/\.ya?ml$/i, suffix);
	}
	return `${bundlePath}${suffix}`;
}

export function enchantTracePathForBundle(bundlePath: string): string {
	return replaceBundleSuffix(bundlePath, '.enchant.jsonl');
}

export function checkpointPathForBundle(bundlePath: string): string {
	return replaceBundleSuffix(bundlePath, '.checkpoint.json');
}

export function enchantLockPathForBundle(bundlePath: string): string {
	return replaceBundleSuffix(resolve(bundlePath), '.enchant.lock');
}

export function acquireEnchantLock(outPath: string): () => void {
	const lockPath = enchantLockPathForBundle(outPath);
	return acquireFileLock(lockPath, `World enchant "${outPath}"`);
}

export function worldGuardLockPathForBundle(bundlePath: string): string {
	return replaceBundleSuffix(resolve(bundlePath), '.world.lock');
}

export function acquireWorldGuardLock(bundlePath: string): () => void {
	const lockPath = worldGuardLockPathForBundle(bundlePath);
	return acquireFileLock(lockPath, `World "${bundlePath}"`);
}

export interface EnchantSessionStore {
	readonly tracePath: string;
	readonly checkpointPath: string;
	writeTrace(entry: Record<string, unknown>): void;
	resetTrace(): void;
	loadCheckpoint(
		sourceHash: string,
		force: boolean,
		printer: EnchantPrinter,
	): EnchantCheckpoint | null;
	saveCheckpoint(data: {
		sourceHash: string;
		stage: EnchantStage;
		round: number;
		draft: DraftState;
		reviewHistory: ReviewHistoryEntry[];
		openIssues: ReviewIssue[];
	}): void;
	clearCheckpoint(): void;
}

function assertRegularOrAbsent(filePath: string): void {
	try {
		const st = lstatSync(filePath);
		if (!st.isFile() || st.isSymbolicLink()) {
			throw Error(`Refusing to write to non-regular file: ${filePath}`);
		}
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
		throw err;
	}
}

export function createEnchantSessionStore(
	outPath: string,
	redact: (text: string) => string,
	emit: (event: EnchantLiveEvent) => void,
): EnchantSessionStore {
	const tracePath = enchantTracePathForBundle(outPath);
	const checkpointPath = checkpointPathForBundle(outPath);
	mkdirSync(dirname(tracePath), { recursive: true, mode: 0o700 });
	assertRegularOrAbsent(tracePath);
	assertRegularOrAbsent(checkpointPath);

	return {
		tracePath,
		checkpointPath,

		writeTrace(entry) {
			assertRegularOrAbsent(tracePath);
			const record = { at: new Date().toISOString(), ...entry };
			const serialized = redact(JSON.stringify(record));
			appendFileSync(tracePath, `${serialized}\n`, { mode: 0o600 });
			try {
				emit({
					type: 'trace',
					entry: JSON.parse(serialized) as Record<string, unknown>,
				});
			} catch {
				// Ignore parse failure
			}
		},

		resetTrace() {
			assertRegularOrAbsent(tracePath);
			writeFileSync(tracePath, '', { encoding: 'utf8', mode: 0o600 });
		},

		loadCheckpoint(sourceHash, force, printer) {
			if (force) {
				if (existsSync(checkpointPath)) {
					rmSync(checkpointPath, { force: true });
					printer.status('Ignoring saved checkpoint (--force)');
				}
				return null;
			}
			if (!existsSync(checkpointPath)) return null;

			try {
				const parsed = EnchantCheckpointSchema.safeParse(
					JSON.parse(readFileSync(checkpointPath, 'utf8')),
				);
				if (parsed.success && parsed.data.sourceHash === sourceHash) {
					return parsed.data;
				}
				rmSync(checkpointPath, { force: true });
				printer.warn(
					parsed.success
						? 'Source world.yaml changed since last checkpoint; starting fresh.'
						: 'Ignored invalid checkpoint; starting fresh.',
				);
			} catch {
				rmSync(checkpointPath, { force: true });
				printer.warn('Ignored unreadable checkpoint; starting fresh.');
			}
			return null;
		},

		saveCheckpoint({
			sourceHash,
			stage,
			round,
			draft,
			reviewHistory,
			openIssues,
		}) {
			const payload = EnchantCheckpointSchema.parse({
				version: 3,
				sourceHash,
				stage,
				round,
				draft,
				reviewHistory,
				openIssues,
				updatedAt: new Date().toISOString(),
			});
			writeFileAtomic(
				checkpointPath,
				`${redact(JSON.stringify(payload, null, 2))}\n`,
			);
		},

		clearCheckpoint() {
			rmSync(checkpointPath, { force: true });
		},
	};
}
