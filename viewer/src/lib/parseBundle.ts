import { parseEnrichTrace } from './parseEnrich.ts';
import type {
	ActiveEnrichState,
	BundleHomeFile,
	BundleLoreEntry,
	BundleSeedPage,
	CheckpointSummary,
	EnrichTrace,
	ParsedBundle,
	SiteBlueprint,
	WorldRouting,
	WorldSourceStatus,
} from './types.ts';

function safeHost(url: string): string {
	try {
		return new URL(url).hostname.toLowerCase();
	} catch {
		return '';
	}
}

export function parseBundleData(input: {
	name: string;
	hasBundle?: boolean;
	hasWorldYaml?: boolean;
	bundle: unknown;
	sourceStatus?: WorldSourceStatus;
	rawBundleYaml: string;
	rawWorldYaml?: string | null;
	enrichEntries?: unknown[] | null;
	rawEnrichJsonl?: string | null;
	checkpoint?: CheckpointSummary;
	activeEnrich?: ActiveEnrichState | null;
}): ParsedBundle {
	const raw =
		typeof input.bundle === 'object' && input.bundle !== null
			? (input.bundle as Record<string, unknown>)
			: {};

	const rawRouting =
		typeof raw.routing === 'object' && raw.routing !== null
			? (raw.routing as Record<string, unknown>)
			: {};
	const strList = (v: unknown) =>
		Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
	const routing: WorldRouting = {
		external: rawRouting.external === 'unreachable' ? 'unreachable' : 'decide',
		passthrough: strList(rawRouting.passthrough),
		augment: strList(rawRouting.augment),
		block: strList(rawRouting.block),
	};

	const sites: SiteBlueprint[] = Array.isArray(raw.sites)
		? raw.sites
				.filter(
					(s): s is Record<string, unknown> =>
						typeof s === 'object' && s !== null && typeof s.host === 'string',
				)
				.map((s) => ({
					host: (s.host as string).toLowerCase(),
					title: typeof s.title === 'string' ? s.title : (s.host as string),
					description: typeof s.description === 'string' ? s.description : '',
					voice: typeof s.voice === 'string' ? s.voice : '',
					private: Boolean(s.private),
					shell: typeof s.shell === 'string' ? s.shell : undefined,
					urlPatterns: strList(s.urlPatterns),
				}))
		: [];

	const privateHosts = sites.filter((s) => s.private).map((s) => s.host);
	const privateHostSet = new Set(privateHosts);

	const seedPages: BundleSeedPage[] = Array.isArray(raw.pages)
		? raw.pages
				.filter(
					(p): p is Record<string, unknown> =>
						typeof p === 'object' && p !== null,
				)
				.map((p) => {
					const url = typeof p.url === 'string' ? p.url : '';
					const host = safeHost(url);
					return {
						url,
						host,
						isPrivate: privateHostSet.has(host),
						status: typeof p.status === 'number' ? p.status : 200,
						contentType:
							typeof p.contentType === 'string'
								? p.contentType
								: 'text/html; charset=utf-8',
						body: typeof p.body === 'string' ? p.body : '',
						summary: typeof p.summary === 'string' ? p.summary : '',
						facts: Array.isArray(p.facts)
							? p.facts.filter((f): f is string => typeof f === 'string')
							: [],
						links: Array.isArray(p.links)
							? p.links.filter((l): l is string => typeof l === 'string')
							: [],
					};
				})
		: [];

	const allowedHostSet = new Set<string>(sites.map((s) => s.host));
	for (const page of seedPages) {
		if (page.host) allowedHostSet.add(page.host);
		for (const link of page.links) {
			const h = safeHost(link);
			if (h) allowedHostSet.add(h);
		}
	}
	const allowedHosts = [...allowedHostSet]
		.filter((h) => !privateHostSet.has(h))
		.sort();

	const homeFiles: BundleHomeFile[] = Array.isArray(raw.home)
		? raw.home
				.filter(
					(f): f is Record<string, unknown> =>
						typeof f === 'object' && f !== null,
				)
				.map((f) => {
					const name = typeof f.name === 'string' ? f.name : 'file.txt';
					return {
						name,
						path: `/home/alice/${name}`,
						text: typeof f.text === 'string' ? f.text : '',
						asOf: typeof f.asOf === 'string' ? f.asOf : '',
					};
				})
		: [];

	const lore: BundleLoreEntry[] = Array.isArray(raw.lore)
		? raw.lore
				.filter(
					(l): l is Record<string, unknown> =>
						typeof l === 'object' && l !== null,
				)
				.map((l, idx) => {
					const tags: string[] = [];
					if (Array.isArray(l.tags)) {
						for (const t of l.tags) {
							if (typeof t === 'string') tags.push(t);
						}
					}
					if (Array.isArray(l.keywords)) {
						for (const k of l.keywords) {
							if (typeof k === 'string') tags.push(k);
						}
					}
					if (Array.isArray(l.triggers)) {
						for (const tr of l.triggers) {
							if (typeof tr === 'string') tags.push(tr);
						}
					}
					return {
						id: typeof l.id === 'string' ? l.id : `lore-${idx + 1}`,
						content: typeof l.content === 'string' ? l.content : '',
						isPrivate: Boolean(l.private),
						isSecret: Boolean(l.secret),
						tags: [...new Set(tags)],
					};
				})
		: [];

	const hasBundle = input.hasBundle ?? Boolean(input.rawBundleYaml);
	const hasWorldYaml = input.hasWorldYaml ?? Boolean(input.rawWorldYaml);
	const sourceStatus: WorldSourceStatus =
		input.sourceStatus ?? (hasBundle ? 'missing' : 'unenriched');
	const auditObj =
		typeof raw.audit === 'object' && raw.audit !== null
			? (raw.audit as Record<string, unknown>)
			: null;
	const auditStatus = !hasBundle
		? 'unenriched'
		: auditObj && typeof auditObj.status === 'string'
			? auditObj.status
			: sourceStatus;

	const enrichTrace: EnrichTrace | null =
		input.enrichEntries && input.rawEnrichJsonl
			? parseEnrichTrace({
					id: input.name,
					entries: input.enrichEntries,
					rawJsonl: input.rawEnrichJsonl,
				})
			: null;

	return {
		name: input.name,
		version: typeof raw.version === 'number' ? raw.version : 2,
		title: typeof raw.title === 'string' ? raw.title : input.name,
		clock: typeof raw.now === 'string' ? raw.now : '',
		hasBundle,
		hasWorldYaml,
		builtAt: typeof raw.builtAt === 'string' ? raw.builtAt : '',
		builderModel:
			typeof raw.builderModel === 'string'
				? raw.builderModel
				: hasBundle
					? 'unknown'
					: '',
		sourceHash: typeof raw.sourceHash === 'string' ? raw.sourceHash : '',
		sourceStatus,
		auditStatus,
		premise: typeof raw.premise === 'string' ? raw.premise : '',
		routing,
		sites,
		allowedHosts,
		privateHosts,
		lore,
		homeFiles,
		seedPages,
		rawBundleYaml: input.rawBundleYaml,
		rawWorldYaml: input.rawWorldYaml ?? null,
		enrichTrace,
		checkpoint: input.checkpoint ?? {
			hasCheckpoint: false,
			checkpointStage: null,
			checkpointAuditPass: null,
		},
		activeEnrich: input.activeEnrich ?? null,
	};
}
