import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmdirSync,
	rmSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import YAML from 'yaml';
import { isFileLocked, LockError, writeFileAtomic } from '../../locks.ts';
import {
	acquireFlatAndFolderRunLock,
	acquireRunLock,
	deletePinnedRunStorage,
	type RunPaths,
	resolveRunPaths,
} from '../../runs/layout.ts';
import {
	findWorldYamlPath,
	hashSource,
	listWorlds,
} from '../../world/bundle.ts';
import {
	acquireWorldGuardLock,
	enchantLockPathForBundle,
} from '../../world/enchant/checkpoint.ts';
import { type WorldSource, WorldSourceSchema } from '../../world/schema.ts';
import type { ActiveEnchantState } from '../jobs/enchantJob.ts';
import type { ActiveRunState } from '../jobs/runJob.ts';
import { isFile, listIds, parseJsonlLines, REPO_ROOT } from './fs.ts';
import { listRunIds, summarizeRun } from './runs.ts';

interface ParsedWorldYaml {
	title?: unknown;
	premise?: unknown;
	now?: unknown;
	lore?: unknown;
}

interface ParsedBundleYaml extends ParsedWorldYaml {
	sourceHash?: unknown;
	builtAt?: unknown;
	builderModel?: unknown;
	audit?: { status?: unknown } | null;
	home?: unknown;
	pages?: unknown;
	sites?: unknown;
}

function readWorldSource(name: string, expectedHash?: unknown) {
	const worldYamlPath = findWorldYamlPath(name, resolve(REPO_ROOT, 'worlds'));
	if (!worldYamlPath || !isFile(worldYamlPath)) {
		return {
			hasWorldYaml: false,
			rawWorldYaml: null,
			parsedWorld: null as ParsedWorldYaml | null,
			sourceStatus: 'missing' as const,
		};
	}
	const rawWorldYaml = readFileSync(worldYamlPath, 'utf8');
	let parsedWorld: ParsedWorldYaml | null = null;
	try {
		const parsed = YAML.parse(rawWorldYaml);
		if (parsed && typeof parsed === 'object') {
			parsedWorld = parsed as ParsedWorldYaml;
		}
	} catch {
		// Keep null if YAML fails to parse
	}
	const currentHash = hashSource(rawWorldYaml);
	return {
		hasWorldYaml: true,
		rawWorldYaml,
		parsedWorld,
		sourceStatus:
			expectedHash === undefined
				? ('unenchanted' as const)
				: expectedHash === currentHash
					? ('fresh' as const)
					: ('stale' as const),
	};
}

function readEnchantTrace(name: string) {
	const enchantPath = resolve(
		REPO_ROOT,
		'.alice/bundles',
		`${name}.enchant.jsonl`,
	);
	if (!isFile(enchantPath)) {
		return {
			hasEnchantTrace: false,
			enchantEntries: null,
			rawEnchantJsonl: null,
		};
	}
	const rawEnchantJsonl = readFileSync(enchantPath, 'utf8');
	return {
		hasEnchantTrace: true,
		enchantEntries: parseJsonlLines(rawEnchantJsonl),
		rawEnchantJsonl,
	};
}

function readCheckpointSummary(name: string) {
	const cpPath = resolve(
		REPO_ROOT,
		'.alice/bundles',
		`${name}.checkpoint.json`,
	);
	if (!isFile(cpPath)) {
		return {
			hasCheckpoint: false,
			checkpointStage: null,
			checkpointAuditPass: null,
		};
	}
	try {
		const raw = JSON.parse(readFileSync(cpPath, 'utf8')) as {
			stage?: string;
			round?: number;
		};
		return {
			hasCheckpoint: true,
			checkpointStage: typeof raw.stage === 'string' ? raw.stage : null,
			checkpointAuditPass: typeof raw.round === 'number' ? raw.round : null,
		};
	} catch {
		return {
			hasCheckpoint: false,
			checkpointStage: null,
			checkpointAuditPass: null,
		};
	}
}

export function listWorldNames(): string[] {
	const worldDirs = listWorlds(resolve(REPO_ROOT, 'worlds'));
	const bundleNames = listIds(
		resolve(REPO_ROOT, '.alice/bundles'),
		'.bundle.yaml',
	);
	return [...new Set([...worldDirs, ...bundleNames])].sort();
}

export function summarizeWorld(
	name: string,
	activeEnchant: ActiveEnchantState | null,
) {
	const bundlePath = resolve(
		REPO_ROOT,
		'.alice/bundles',
		`${name}.bundle.yaml`,
	);
	const hasBundle = isFile(bundlePath);
	const hasEnchantTrace = isFile(
		resolve(REPO_ROOT, '.alice/bundles', `${name}.enchant.jsonl`),
	);
	const { hasCheckpoint, checkpointStage, checkpointAuditPass } =
		readCheckpointSummary(name);
	const isEnchanting =
		activeEnchant?.world === name && activeEnchant.status === 'running';
	const externalEnchanting =
		!isEnchanting && isFileLocked(enchantLockPathForBundle(bundlePath));

	if (!hasBundle) {
		const { hasWorldYaml, parsedWorld } = readWorldSource(name);
		const loreCount = Array.isArray(parsedWorld?.lore)
			? parsedWorld.lore.length
			: 0;
		return {
			name,
			title: typeof parsedWorld?.title === 'string' ? parsedWorld.title : name,
			premise:
				typeof parsedWorld?.premise === 'string' ? parsedWorld.premise : '',
			clock: typeof parsedWorld?.now === 'string' ? parsedWorld.now : '',
			builtAt: '',
			builderModel: '',
			hasWorldYaml,
			hasBundle: false,
			sourceStatus: 'unenchanted' as const,
			auditStatus: 'unenchanted',
			loreCount,
			homeFilesCount: 0,
			seedPagesCount: 0,
			privateHostsCount: 0,
			hasEnchantTrace,
			hasCheckpoint,
			checkpointStage,
			checkpointAuditPass,
			isEnchanting,
			externalEnchanting,
		};
	}

	const parsed = YAML.parse(
		readFileSync(bundlePath, 'utf8'),
	) as ParsedBundleYaml;
	const { hasWorldYaml, sourceStatus } = readWorldSource(
		name,
		parsed.sourceHash,
	);
	const audit =
		typeof parsed.audit === 'object' && parsed.audit !== null
			? parsed.audit
			: null;
	const count = (v: unknown) => (Array.isArray(v) ? v.length : 0);

	return {
		name,
		title: typeof parsed.title === 'string' ? parsed.title : name,
		premise: typeof parsed.premise === 'string' ? parsed.premise : '',
		clock: typeof parsed.now === 'string' ? parsed.now : '',
		builtAt: typeof parsed.builtAt === 'string' ? parsed.builtAt : '',
		builderModel:
			typeof parsed.builderModel === 'string' ? parsed.builderModel : 'unknown',
		hasWorldYaml,
		hasBundle: true,
		sourceStatus,
		auditStatus:
			audit && typeof audit.status === 'string' ? audit.status : sourceStatus,
		loreCount: count(parsed.lore),
		homeFilesCount: count(parsed.home),
		seedPagesCount: count(parsed.pages),
		privateHostsCount: Array.isArray(parsed.sites)
			? parsed.sites.filter(
					(s) =>
						typeof s === 'object' &&
						s !== null &&
						Boolean((s as { private?: boolean }).private),
				).length
			: 0,
		hasEnchantTrace,
		hasCheckpoint,
		checkpointStage,
		checkpointAuditPass,
		isEnchanting,
		externalEnchanting,
	};
}

export function readWorldDetail(
	name: string,
	activeEnchant: ActiveEnchantState | null,
) {
	const bundlePath = resolve(
		REPO_ROOT,
		'.alice/bundles',
		`${name}.bundle.yaml`,
	);
	const hasBundle = isFile(bundlePath);
	const rawBundleYaml = hasBundle ? readFileSync(bundlePath, 'utf8') : '';
	const parsedBundle = hasBundle
		? (YAML.parse(rawBundleYaml) as ParsedBundleYaml)
		: null;
	const { hasWorldYaml, rawWorldYaml, parsedWorld, sourceStatus } =
		readWorldSource(name, parsedBundle?.sourceHash);

	if (!hasBundle && !hasWorldYaml) return null;

	const { enchantEntries, rawEnchantJsonl } = readEnchantTrace(name);
	const checkpoint = readCheckpointSummary(name);
	const isServerEnchanting =
		activeEnchant?.world === name && activeEnchant.status === 'running';
	const externalEnchanting =
		!isServerEnchanting && isFileLocked(enchantLockPathForBundle(bundlePath));

	return {
		name,
		hasBundle,
		hasWorldYaml,
		bundle: parsedBundle ?? parsedWorld,
		worldSource: parsedWorld,
		sourceStatus,
		rawBundleYaml,
		rawWorldYaml,
		enchantEntries,
		rawEnchantJsonl,
		checkpoint,
		activeEnchant: isServerEnchanting ? activeEnchant : null,
		externalEnchanting,
	};
}

export function worldExists(name: string): boolean {
	return (
		findWorldYamlPath(name, resolve(REPO_ROOT, 'worlds')) !== null ||
		isFile(resolve(REPO_ROOT, '.alice/bundles', `${name}.bundle.yaml`))
	);
}

function formatWorldSourceForYaml(source: WorldSource) {
	const routing = source.routing
		? {
				...(source.routing.external !== undefined
					? { external: source.routing.external }
					: {}),
				...(source.routing.search !== undefined
					? { search: source.routing.search }
					: {}),
				...(source.routing.passthrough !== undefined
					? { passthrough: source.routing.passthrough }
					: {}),
				...(source.routing.augment !== undefined
					? { augment: source.routing.augment }
					: {}),
				...(source.routing.block !== undefined
					? { block: source.routing.block }
					: {}),
			}
		: null;

	return {
		...(source.title ? { title: source.title } : {}),
		now: source.now,
		premise: source.premise,
		...(source.vm ? { vm: source.vm } : {}),
		...(source.setup ? { setup: source.setup } : {}),
		...(routing && Object.keys(routing).length > 0 ? { routing } : {}),
		...(source.lore.length > 0
			? {
					lore: source.lore.map((entry) => ({
						id: entry.id,
						...(entry.private ? { private: true } : {}),
						...(entry.secret ? { secret: true } : {}),
						content: entry.content,
					})),
				}
			: {}),
	};
}

export function writeWorldSource(
	name: string,
	input: WorldSource,
): WorldSource {
	const parsed = WorldSourceSchema.parse(input);
	const existingPath = findWorldYamlPath(name, resolve(REPO_ROOT, 'worlds'));
	const worldDir = existingPath
		? dirname(existingPath)
		: resolve(REPO_ROOT, 'worlds', 'custom', name);
	mkdirSync(worldDir, { recursive: true });
	const worldPath = resolve(worldDir, 'world.yaml');
	const serialized = YAML.stringify(formatWorldSourceForYaml(parsed), {
		lineWidth: 80,
	});
	writeFileAtomic(worldPath, serialized);
	return parsed;
}

export function deleteWorldFiles(
	name: string,
	activeRun: ActiveRunState | null,
): { deleted: boolean; deletedRunIds: string[] } {
	const bundlePath = resolve(
		REPO_ROOT,
		'.alice/bundles',
		`${name}.bundle.yaml`,
	);
	const runsRoot = resolve(REPO_ROOT, '.alice/runs');
	const releaseWorldGuard = acquireWorldGuardLock(bundlePath);
	const pinnedRuns: { runId: string; paths: RunPaths }[] = [];
	const runLockReleases: (() => void)[] = [];

	const releaseAll = () => {
		for (const release of runLockReleases.reverse()) release();
		runLockReleases.length = 0;
		releaseWorldGuard();
	};

	try {
		for (const runId of listRunIds(activeRun)) {
			const summary = summarizeRun(runId, activeRun);
			if (summary.world !== name) continue;
			const paths = resolveRunPaths(runId, runsRoot);
			if (!paths) {
				throw new LockError(
					resolve(runsRoot, runId),
					`Cannot delete "${name}" while run "${runId}" is changing on disk.`,
				);
			}
			if (paths.layout === 'folder') {
				runLockReleases.push(acquireRunLock(runId, runsRoot));
			} else {
				runLockReleases.push(acquireFlatAndFolderRunLock(runId, runsRoot));
			}
			const rechecked = resolveRunPaths(runId, runsRoot);
			if (
				!rechecked ||
				rechecked.layout !== paths.layout ||
				rechecked.dir !== paths.dir ||
				rechecked.lockPath !== paths.lockPath
			) {
				throw new LockError(
					paths.lockPath,
					`Cannot delete "${name}" while run "${runId}" changed layout concurrently.`,
				);
			}
			pinnedRuns.push({ runId, paths: rechecked });
		}
	} catch (err) {
		releaseAll();
		if (err instanceof LockError) {
			throw new LockError(
				err.lockPath,
				`Cannot delete "${name}" while a run is locked by another process.`,
				err.holderPid,
			);
		}
		throw err;
	}

	try {
		const existingPath = findWorldYamlPath(name, resolve(REPO_ROOT, 'worlds'));
		const bundleFiles = [
			bundlePath,
			resolve(REPO_ROOT, '.alice/bundles', `${name}.enchant.jsonl`),
			resolve(REPO_ROOT, '.alice/bundles', `${name}.checkpoint.json`),
		];

		let deleted = false;
		if (existingPath && isFile(existingPath)) {
			rmSync(existingPath, { force: true });
			deleted = true;
			const worldDir = dirname(existingPath);
			try {
				if (existsSync(worldDir) && readdirSync(worldDir).length === 0) {
					rmdirSync(worldDir);
				}
			} catch {
				// Leave directory if non-empty or already removed
			}
		}
		for (const filePath of bundleFiles) {
			if (isFile(filePath)) {
				rmSync(filePath, { force: true });
				deleted = true;
			}
		}

		const deletedRunIds: string[] = [];
		for (const { runId, paths } of pinnedRuns) {
			if (deletePinnedRunStorage(paths)) {
				deletedRunIds.push(runId);
				deleted = true;
			}
		}

		return { deleted, deletedRunIds };
	} finally {
		releaseAll();
	}
}
