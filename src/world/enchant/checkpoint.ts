import {
	appendFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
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

export function createEnchantSessionStore(
	outPath: string,
	redact: (text: string) => string,
	emit: (event: EnchantLiveEvent) => void,
): EnchantSessionStore {
	const tracePath = enchantTracePathForBundle(outPath);
	const checkpointPath = checkpointPathForBundle(outPath);
	mkdirSync(dirname(tracePath), { recursive: true, mode: 0o700 });

	return {
		tracePath,
		checkpointPath,

		writeTrace(entry) {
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
			const tmpPath = `${checkpointPath}.tmp`;
			writeFileSync(tmpPath, `${redact(JSON.stringify(payload, null, 2))}\n`, {
				encoding: 'utf8',
				mode: 0o600,
			});
			renameSync(tmpPath, checkpointPath);
		},

		clearCheckpoint() {
			rmSync(checkpointPath, { force: true });
		},
	};
}
