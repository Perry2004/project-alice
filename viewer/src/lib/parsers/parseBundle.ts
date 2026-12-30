import type {
	ActiveEnchantState,
	BundleHomeFile,
	BundleLoreEntry,
	BundleSeedPage,
	CheckpointSummary,
	EnchantTrace,
	LoreEntry,
	ParsedBundle,
	SiteBlueprint,
	WorldRouting,
	WorldSource,
	WorldSourceStatus,
} from '@alice/shared';
import { parseEnchantTrace } from './parseEnchant.ts';

function safeHost(url: string): string {
	try {
		return new URL(url).hostname.toLowerCase();
	} catch {
		return '';
	}
}

function strList(v: unknown): string[] {
	return Array.isArray(v)
		? v.filter((x): x is string => typeof x === 'string')
		: [];
}

function parseSites(rawSites: unknown): SiteBlueprint[] {
	if (!Array.isArray(rawSites)) return [];
	return rawSites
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
		}));
}

function parseSeedPages(
	rawPages: unknown,
	privateHostSet: Set<string>,
): BundleSeedPage[] {
	if (!Array.isArray(rawPages)) return [];
	return rawPages
		.filter(
			(p): p is Record<string, unknown> => typeof p === 'object' && p !== null,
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
				facts: strList(p.facts),
				links: strList(p.links),
			};
		});
}

function parseLoreEntries(rawLore: unknown): BundleLoreEntry[] {
	if (!Array.isArray(rawLore)) return [];
	return rawLore
		.filter(
			(l): l is Record<string, unknown> => typeof l === 'object' && l !== null,
		)
		.map((l, idx) => ({
			id: typeof l.id === 'string' ? l.id : `lore-${idx + 1}`,
			content: typeof l.content === 'string' ? l.content : '',
			isPrivate: Boolean(l.private),
			isSecret: Boolean(l.secret),
			tags: [
				...new Set([
					...strList(l.tags),
					...strList(l.keywords),
					...strList(l.triggers),
				]),
			],
		}));
}

function parseWorldVmConfig(rawVm: unknown): WorldSource['vm'] | undefined {
	if (typeof rawVm !== 'object' || rawVm === null) return undefined;
	const vm = rawVm as Record<string, unknown>;
	const parsed: NonNullable<WorldSource['vm']> = {
		...(typeof vm.username === 'string' && vm.username.trim()
			? { username: vm.username }
			: {}),
		...(typeof vm.hostname === 'string' && vm.hostname.trim()
			? { hostname: vm.hostname }
			: {}),
		...(typeof vm.inferenceUrl === 'string' && vm.inferenceUrl.trim()
			? { inferenceUrl: vm.inferenceUrl }
			: {}),
		...(typeof vm.modelAlias === 'string' && vm.modelAlias.trim()
			? { modelAlias: vm.modelAlias }
			: {}),
	};
	return Object.keys(parsed).length > 0 ? parsed : undefined;
}

function parseWorldSetup(rawSetup: unknown): WorldSource['setup'] | undefined {
	if (typeof rawSetup === 'string') {
		return rawSetup.trim() ? rawSetup : undefined;
	}
	if (typeof rawSetup !== 'object' || rawSetup === null) return undefined;
	const obj = rawSetup as Record<string, unknown>;
	if (typeof obj.script !== 'string' || !obj.script.trim()) return undefined;
	const allowHosts = Array.isArray(obj.allowHosts)
		? obj.allowHosts
				.filter((host): host is string => typeof host === 'string')
				.map((host) => host.trim())
				.filter(Boolean)
		: undefined;
	return {
		script: obj.script,
		...(allowHosts && allowHosts.length > 0 ? { allowHosts } : {}),
	};
}

function parseWorldSource(rawWorldSource: unknown): WorldSource | null {
	if (typeof rawWorldSource !== 'object' || rawWorldSource === null) {
		return null;
	}
	const ws = rawWorldSource as Record<string, unknown>;
	const wsVm = parseWorldVmConfig(ws.vm);
	const wsSetup = parseWorldSetup(ws.setup);
	const wsRouting =
		typeof ws.routing === 'object' && ws.routing !== null
			? (ws.routing as Record<string, unknown>)
			: null;
	const wsLore: LoreEntry[] = Array.isArray(ws.lore)
		? ws.lore
				.filter(
					(l): l is Record<string, unknown> =>
						typeof l === 'object' && l !== null && typeof l.id === 'string',
				)
				.map((l) => ({
					id: l.id as string,
					content: typeof l.content === 'string' ? l.content : '',
					...(l.private ? { private: true } : {}),
					...(l.secret ? { secret: true } : {}),
				}))
		: [];
	return {
		...(typeof ws.title === 'string' && ws.title.trim()
			? { title: ws.title }
			: {}),
		now: typeof ws.now === 'string' ? ws.now : '',
		premise: typeof ws.premise === 'string' ? ws.premise : '',
		...(wsVm ? { vm: wsVm } : {}),
		...(wsSetup ? { setup: wsSetup } : {}),
		...(wsRouting
			? {
					routing: {
						...(wsRouting.external === 'unreachable' ||
						wsRouting.external === 'decide'
							? { external: wsRouting.external }
							: {}),
						...(Array.isArray(wsRouting.passthrough)
							? { passthrough: strList(wsRouting.passthrough) }
							: {}),
						...(Array.isArray(wsRouting.augment)
							? { augment: strList(wsRouting.augment) }
							: {}),
						...(Array.isArray(wsRouting.block)
							? { block: strList(wsRouting.block) }
							: {}),
					},
				}
			: {}),
		lore: wsLore,
	};
}

export function parseBundleData(input: {
	name: string;
	hasBundle?: boolean;
	hasWorldYaml?: boolean;
	bundle: unknown;
	worldSource?: unknown;
	sourceStatus?: WorldSourceStatus;
	rawBundleYaml: string;
	rawWorldYaml?: string | null;
	enchantEntries?: unknown[] | null;
	rawEnchantJsonl?: string | null;
	checkpoint?: CheckpointSummary;
	activeEnchant?: ActiveEnchantState | null;
	externalEnchanting?: boolean;
}): ParsedBundle {
	const raw =
		typeof input.bundle === 'object' && input.bundle !== null
			? (input.bundle as Record<string, unknown>)
			: {};

	const rawRouting =
		typeof raw.routing === 'object' && raw.routing !== null
			? (raw.routing as Record<string, unknown>)
			: {};
	const routing: WorldRouting = {
		external: rawRouting.external === 'unreachable' ? 'unreachable' : 'decide',
		passthrough: strList(rawRouting.passthrough),
		augment: strList(rawRouting.augment),
		block: strList(rawRouting.block),
	};

	const sites = parseSites(raw.sites);
	const privateHosts = sites.filter((s) => s.private).map((s) => s.host);
	const privateHostSet = new Set(privateHosts);
	const seedPages = parseSeedPages(raw.pages, privateHostSet);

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

	const rawVm =
		typeof raw.vm === 'object' && raw.vm !== null
			? (raw.vm as Record<string, unknown>)
			: {};
	const vmUsername =
		typeof rawVm.username === 'string' && rawVm.username.trim()
			? rawVm.username.trim()
			: 'user';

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
						path: `/home/${vmUsername}/${name}`,
						text: typeof f.text === 'string' ? f.text : '',
						asOf: typeof f.asOf === 'string' ? f.asOf : '',
					};
				})
		: [];

	const hasBundle = input.hasBundle ?? Boolean(input.rawBundleYaml);
	const hasWorldYaml = input.hasWorldYaml ?? Boolean(input.rawWorldYaml);
	const sourceStatus: WorldSourceStatus =
		input.sourceStatus ?? (hasBundle ? 'missing' : 'unenchanted');
	const auditObj =
		typeof raw.audit === 'object' && raw.audit !== null
			? (raw.audit as Record<string, unknown>)
			: null;
	const auditStatus = !hasBundle
		? 'unenchanted'
		: auditObj && typeof auditObj.status === 'string'
			? auditObj.status
			: sourceStatus;

	const enchantTrace: EnchantTrace | null =
		input.enchantEntries && input.rawEnchantJsonl
			? parseEnchantTrace({
					id: input.name,
					entries: input.enchantEntries,
					rawJsonl: input.rawEnchantJsonl,
				})
			: null;

	const bundleVm = parseWorldVmConfig(raw.vm);
	const bundleSetup = parseWorldSetup(raw.setup);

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
		...(bundleVm ? { vm: bundleVm } : {}),
		...(bundleSetup ? { setup: bundleSetup } : {}),
		routing,
		sites,
		allowedHosts,
		privateHosts,
		lore: parseLoreEntries(raw.lore),
		homeFiles,
		seedPages,
		rawBundleYaml: input.rawBundleYaml,
		rawWorldYaml: input.rawWorldYaml ?? null,
		worldSource: parseWorldSource(input.worldSource),
		enchantTrace,
		checkpoint: input.checkpoint ?? {
			hasCheckpoint: false,
			checkpointStage: null,
			checkpointAuditPass: null,
		},
		activeEnchant: input.activeEnchant ?? null,
		externalEnchanting: Boolean(input.externalEnchanting),
	};
}
