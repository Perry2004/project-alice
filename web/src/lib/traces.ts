import {
	formatUtcTimestamp,
	parseRunTrace,
	parseWorldSnapshot,
	type RunMeta,
	type RunTrace,
	type TraceArtifact,
	type TraceStory,
	type TracesManifest,
	type WorldSnapshot,
} from '@alice/shared';

export async function fetchTracesManifest(): Promise<TracesManifest> {
	const res = await fetch('/traces/manifest.json');
	if (!res.ok) throw new Error(`Failed to load trace manifest (${res.status})`);
	const manifest = (await res.json()) as TracesManifest;
	if (!Array.isArray(manifest?.stories))
		throw new Error('Invalid trace manifest');
	return manifest;
}

export function traceRows(story: TraceStory) {
	const totals = new Map<string, number>();
	for (const run of story.runs)
		totals.set(run.model, (totals.get(run.model) ?? 0) + 1);
	const seen = new Map<string, number>();
	return story.runs.map((run) => {
		const index = (seen.get(run.model) ?? 0) + 1;
		seen.set(run.model, index);
		const model = run.model || 'Unknown model';
		return {
			run,
			world: story.world,
			title: story.title || story.world,
			modelLabel:
				(totals.get(run.model) ?? 0) > 1 ? `${model} · Run ${index}` : model,
			date: run.createdAt ? formatUtcTimestamp(run.createdAt) : story.date,
			turns: `${run.turnCount} ${run.turnCount === 1 ? 'turn' : 'turns'}`,
		};
	});
}

export interface StaticRunPayload {
	trace: RunTrace;
	story: TraceStory | null;
	world: WorldSnapshot | null;
	worldYaml: string | null;
	downloads: Array<{ filename: string; url: string }>;
}

function parseSession(text: string): unknown[] {
	const entries: unknown[] = [];
	for (const line of text.split('\n')) {
		if (!line.trim()) continue;
		try {
			entries.push(JSON.parse(line));
		} catch {
			// A partial last line should not hide the rest of a session.
		}
	}
	return entries;
}

function jsonObject(text: string | null): Record<string, unknown> | null {
	if (!text) return null;
	try {
		const data = JSON.parse(text);
		return data && typeof data === 'object' && !Array.isArray(data)
			? data
			: null;
	} catch {
		return null;
	}
}

async function readWorld(
	bundle: Record<string, unknown> | null,
	worldYaml: string | null,
	meta: RunMeta,
	story: TraceStory | null,
) {
	let source: Record<string, unknown> | null = null;
	if (worldYaml && (!bundle?.premise || !Array.isArray(bundle.lore))) {
		try {
			const { parse } = await import('yaml');
			const parsed = parse(worldYaml);
			if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
				source = parsed;
		} catch {
			// Keep the original source readable even if the archive contains invalid YAML.
		}
	}
	if (!bundle && !worldYaml && !story?.premise && !meta.vm) return null;
	const raw = { ...source, ...bundle };
	return parseWorldSnapshot(
		{
			...raw,
			premise: raw.premise || source?.premise || story?.premise,
			lore: Array.isArray(raw.lore) ? raw.lore : source?.lore,
			vm: raw.vm ?? meta.vm,
		},
		story?.title || meta.world || 'World',
	);
}

export async function fetchStaticRun(slug: string): Promise<StaticRunPayload> {
	const base = `/traces/${encodeURIComponent(slug)}`;
	const storyRequest = fetchTracesManifest()
		.then(
			(manifest) =>
				manifest.stories.find((s) => s.runs.some((r) => r.slug === slug)) ??
				null,
		)
		.catch(() => null);
	const [metaRes, sessionRes, story] = await Promise.all([
		fetch(`${base}/meta.json`),
		fetch(`${base}/session.jsonl`),
		storyRequest,
	]);
	if (!metaRes.ok || !sessionRes.ok)
		throw new Error(`Trace "${slug}" not found`);

	const files = story?.runs.find((r) => r.slug === slug)?.artifacts;
	const readOptional = async (file: TraceArtifact) => {
		if (files && !files.includes(file)) return null;
		try {
			const res = await fetch(`${base}/${file}`);
			if (!res.ok) return null;
			const text = await res.text();
			return text.trim() && !/^\s*<!doctype html/i.test(text) ? text : null;
		} catch {
			return null;
		}
	};
	const [meta, session, worldState, bundle, worldYaml] = await Promise.all([
		metaRes.json() as Promise<RunMeta>,
		sessionRes.text(),
		readOptional('world.json'),
		readOptional('bundle.json'),
		readOptional('world.yaml'),
	]);
	const worldJson = jsonObject(worldState);
	const trace = parseRunTrace({
		id: meta.runId || slug,
		entries: parseSession(session),
		worldJson,
		meta,
	});
	const world = await readWorld(jsonObject(bundle), worldYaml, meta, story);
	const filenames = [
		'session.jsonl',
		...(worldJson ? ['world.json'] : []),
		'meta.json',
	];
	return {
		trace,
		story,
		world,
		worldYaml,
		downloads: filenames.map((filename) => ({
			filename,
			url: `${base}/${filename}`,
		})),
	};
}
