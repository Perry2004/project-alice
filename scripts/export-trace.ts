import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { parseRunTrace } from '../packages/shared/src/lib/parsers/parseRun.ts';
import type {
	TraceArtifact,
	TraceRunEntry,
	TraceStory,
	TracesManifest,
} from '../packages/shared/src/lib/traceManifest.ts';
import type { RunMeta } from '../packages/shared/src/lib/types.ts';
import {
	isRegularFile,
	isValidRunId,
	resolveRunPaths,
	writeFileAtomic,
} from '../src/runs/layout.ts';
import { readRunWorld } from '../src/runs/worldSnapshot.ts';
import { parseJsonlLines, REPO_ROOT } from '../src/server/store/fs.ts';

const RUNS_DIR = join(REPO_ROOT, '.alice', 'runs');
const DEFAULT_OUT_DIR = join(REPO_ROOT, '.alice', 'web-export', 'traces');
const PUBLIC_TRACES_DIR = join(REPO_ROOT, 'web', 'public', 'traces');

const SANITIZE_RULES: Array<[RegExp, string]> = [
	// Specific project-alice checkout paths
	[
		/\/Users\/[^/\s"'\\]+\/Documents\/Codes\/project-alice/g,
		'/workspace/project-alice',
	],
	// Any remaining macOS /Users/<name> paths
	[/\/Users\/[^/\s"'\\]+/g, '/workspace'],
	// Private gateway domains
	[/https?:\/\/llm\.perryz\.net/gi, 'https://api.example.com'],
	[/\bllm\.perryz\.net\b/gi, 'api.example.com'],
	// Bearer tokens and auth headers
	[/\bBearer\s+[A-Za-z0-9._~+/-]{12,}\b/g, 'Bearer [REDACTED]'],
	[
		/(["']?(?:authorization|x-api-key|api[-_]?key)["']?\s*[:=]\s*["']?)(?!\[REDACTED\])[A-Za-z0-9._~+/-]{16,}(["']?)/gi,
		'$1[REDACTED]$2',
	],
	// Common provider API key prefixes (word-bounded to avoid prose slugs)
	[
		/\b(?:sk-(?:proj-|live-|test-|ant-|or-v1-)?[A-Za-z0-9_-]{20,})\b/g,
		'[REDACTED_API_KEY]',
	],
	[/\b(?:AIza[0-9A-Za-z_-]{35})\b/g, '[REDACTED_API_KEY]'],
	[
		/\b(?:ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{22,})\b/g,
		'[REDACTED_TOKEN]',
	],
];

function sanitizeText(input: string): string {
	let out = input;
	for (const [pattern, replacement] of SANITIZE_RULES) {
		out = out.replace(pattern, replacement);
	}
	return out;
}

interface ExportTarget {
	runId: string;
	slug: string;
}

interface ExportedRun {
	world: string;
	title: string;
	entry: TraceRunEntry;
	files: Record<string, string>;
}

function prepareRun({ runId, slug }: ExportTarget): ExportedRun {
	const paths = resolveRunPaths(runId, RUNS_DIR);
	if (
		!paths ||
		!isRegularFile(paths.metaPath) ||
		!isRegularFile(paths.sessionPath)
	) {
		throw new Error(`Missing metadata or session for run "${runId}"`);
	}
	const raw = JSON.parse(readFileSync(paths.metaPath, 'utf8'));
	if (raw.runId !== runId)
		throw new Error(`Metadata does not match run "${runId}"`);
	delete raw.piSessionFile;
	delete raw.piSyncedBytes;
	const metaText = sanitizeText(JSON.stringify(raw, null, 2));
	const meta = JSON.parse(metaText) as RunMeta;
	const session = sanitizeText(readFileSync(paths.sessionPath, 'utf8'));
	const files: Record<string, string> = {
		'meta.json': `${metaText}\n`,
		'session.jsonl': session,
	};
	const artifacts: TraceArtifact[] = [];
	const add = (filename: TraceArtifact, content: string) => {
		files[filename] = sanitizeText(content);
		artifacts.push(filename);
	};

	if (isRegularFile(paths.worldPath))
		add('world.json', readFileSync(paths.worldPath, 'utf8'));
	const { bundle, source, worldYaml } = readRunWorld(runId, REPO_ROOT);
	if (bundle) add('bundle.json', `${JSON.stringify(bundle, null, 2)}\n`);
	if (worldYaml) add('world.yaml', worldYaml);

	const trace = parseRunTrace({
		id: runId,
		meta,
		entries: parseJsonlLines(session),
		worldJson: files['world.json'] ? JSON.parse(files['world.json']) : null,
	});
	const world = trace.world || runId;
	return {
		world,
		title: sanitizeText(bundle?.title || source?.title || world),
		files,
		entry: {
			slug,
			runId,
			artifacts,
			model: trace.model,
			worldModel: meta.worldModel,
			decisionModel: meta.decisionModel,
			thinking: trace.thinkingLevel,
			createdAt: meta.createdAt,
			turnCount: trace.turns.length,
			userTurns: trace.timeline.filter((event) => event.kind === 'user').length,
			toolCallCount: trace.toolCallCount,
			worldPagesCount: trace.worldState?.pages.length ?? 0,
		},
	};
}

function readCatalog(dir: string): TraceStory[] {
	const path = join(dir, 'manifest.json');
	if (!existsSync(path)) return [];
	const manifest = JSON.parse(readFileSync(path, 'utf8')) as TracesManifest;
	if (manifest.version !== 1 || !Array.isArray(manifest.stories))
		throw new Error(`Unsupported trace manifest at ${path}`);
	return manifest.stories;
}

function writeCatalog(
	dir: string,
	previous: TraceStory[],
	updates: ExportedRun[],
) {
	const stories = new Map<string, TraceStory>();
	const byId = new Map(updates.map((update) => [update.entry.runId, update]));
	const upsert = (
		world: string,
		title: string,
		run: TraceRunEntry,
		date?: string,
		premise?: string,
	) => {
		const story = stories.get(world) ?? {
			id: world,
			world,
			title,
			date,
			premise,
			runs: [],
		};
		story.runs.push(run);
		stories.set(world, story);
	};
	for (const story of previous) {
		for (const run of story.runs) {
			const replacement = byId.get(run.runId);
			if (replacement) {
				upsert(replacement.world, replacement.title, replacement.entry);
				byId.delete(run.runId);
			} else {
				upsert(story.world, story.title, run, story.date, story.premise);
			}
		}
	}
	for (const { world, title, entry } of byId.values())
		upsert(world, title, entry);
	for (const { entry, files } of updates) {
		for (const [name, content] of Object.entries(files)) {
			writeFileAtomic(join(dir, entry.slug, name), content);
		}
	}
	const manifest: TracesManifest = {
		version: 1,
		generatedAt: new Date().toISOString(),
		stories: [...stories.values()],
	};
	writeFileAtomic(
		join(dir, 'manifest.json'),
		`${JSON.stringify(manifest, null, 2)}\n`,
	);
}

function main() {
	const { values } = parseArgs({
		options: {
			run: { type: 'string', multiple: true },
			slug: { type: 'string' },
			out: { type: 'string', default: DEFAULT_OUT_DIR },
			'no-public': { type: 'boolean' },
			help: { type: 'boolean', short: 'h' },
		},
	});
	if (values.help) {
		console.log(
			'pnpm web:export --run <id> [--run <id> ...] [--slug <single-run-alias>] [--out <dir>] [--no-public]',
		);
		console.log(
			'With no --run, refresh only the runs already selected in the output manifest.',
		);
		return;
	}
	if (values.slug !== undefined && values.run?.length !== 1)
		throw new Error('--slug requires one --run');
	const outDir = resolve(values.out);
	const dirs = new Set([outDir]);
	if (!values['no-public']) dirs.add(PUBLIC_TRACES_DIR);
	const catalogs = [...dirs].map((dir) => ({ dir, stories: readCatalog(dir) }));
	const selected = catalogs[0]?.stories.flatMap((story) => story.runs) ?? [];
	const requested = values.run ?? selected.map((run) => run.runId);
	if (requested.length === 0)
		throw new Error('Select at least one run with pnpm web:export --run <id>.');
	const targets = [...new Set(requested)].map((runId) => {
		const slug =
			values.slug ?? selected.find((run) => run.runId === runId)?.slug ?? runId;
		if (!isValidRunId(runId) || !isValidRunId(slug))
			throw new Error('Invalid run ID or slug.');
		return { runId, slug };
	});
	const taken = new Map<string, string>();
	for (const { stories } of catalogs) {
		for (const run of stories.flatMap((story) => story.runs))
			taken.set(run.slug, run.runId);
	}
	for (const { runId, slug } of targets) {
		if (taken.has(slug) && taken.get(slug) !== runId)
			throw new Error(`Slug "${slug}" is already in use.`);
		taken.set(slug, runId);
	}

	const updates = targets.map(prepareRun);
	for (const { dir, stories } of catalogs) writeCatalog(dir, stories, updates);
	for (const { entry } of updates) {
		console.log(
			`Exported ${entry.slug} · ${entry.model} · ${entry.turnCount} turns · ${entry.worldPagesCount} world pages`,
		);
	}
	console.log(`Trace catalog written to ${outDir}`);
}

try {
	main();
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
}
