import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import { findWorldYamlPath, hashSource } from '../world/bundle.ts';
import { WorldSourceSchema } from '../world/schema.ts';
import { isRegularFile, isValidRunId, resolveRunPaths } from './layout.ts';
import { loadBundleSnapshot, readRunMeta } from './meta.ts';

function savedSourceHash(runId: string, runsDir: string): string | null {
	const paths = resolveRunPaths(runId, runsDir);
	if (!paths || !isRegularFile(paths.worldPath)) return null;
	try {
		const state = JSON.parse(readFileSync(paths.worldPath, 'utf8'));
		return state.runId === runId && typeof state.sourceHash === 'string'
			? state.sourceHash
			: null;
	} catch {
		return null;
	}
}

// Local worlds can change after a run. Only show source matching the
// saved bundle or, for older runs without one, the recorded world state.
export function readRunWorld(runId: string, root: string) {
	const runsDir = resolve(root, '.alice/runs');
	const bundle = loadBundleSnapshot(runId, runsDir);
	const sourceHash = bundle?.sourceHash ?? savedSourceHash(runId, runsDir);
	const meta = readRunMeta(runId, runsDir);
	const fallback = { bundle, source: null, worldYaml: null };
	if (!meta || !sourceHash) return fallback;
	const candidates = [
		meta.worldPath && resolve(root, meta.worldPath),
		isValidRunId(meta.world) &&
			findWorldYamlPath(meta.world, resolve(root, 'worlds')),
	];
	for (const path of new Set(candidates)) {
		if (!path || !isRegularFile(path)) continue;
		try {
			const worldYaml = readFileSync(path, 'utf8');
			if (hashSource(worldYaml) !== sourceHash) continue;
			const source = bundle ? null : WorldSourceSchema.parse(parse(worldYaml));
			return { bundle, source, worldYaml };
		} catch {
			// Failure to read an optional source must not hide a saved bundle.
		}
	}
	return fallback;
}
