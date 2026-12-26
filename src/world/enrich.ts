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
import {
	createSummaryMessage,
	type ModelMessage,
	Output,
	splitMessages,
	stepCountIs,
	streamText,
	tool,
} from 'ai';
import * as cheerio from 'cheerio';
import { z } from 'zod';
import {
	type EnrichConfig,
	openaiProviderOptions,
	responsesModel,
} from '../config.ts';
import { isHtmlContentType } from '../gateway/fetch.ts';
import { createStreamPrinter } from '../stream.ts';
import {
	applySiteShell,
	extractWorldHosts,
	extractWorldUrls,
	loadWorldSource,
	normalizeWorldUrl,
	saveBundle,
} from './bundle.ts';
import {
	type HomeFile,
	HomeFileSchema,
	type LoreEntry,
	LoreEntrySchema,
	type SeedPage,
	SeedPageSchema,
	type SiteBlueprint,
	SiteBlueprintSchema,
	type WorldBundle,
	WorldBundleSchema,
	type WorldRouting,
	WorldRoutingSchema,
} from './schema.ts';

const ENRICH_MAX_CONTEXT_TOKENS = 256_000;
const ENRICH_COMPACT_THRESHOLD = Math.floor(ENRICH_MAX_CONTEXT_TOKENS * 0.8);
const ENRICH_KEEP_RECENT_EXCHANGES = 4;
const MAX_AUDIT_REPAIRS = 3;

function replaceBundleSuffix(bundlePath: string, suffix: string): string {
	if (/\.bundle\.ya?ml$/i.test(bundlePath)) {
		return bundlePath.replace(/\.bundle\.ya?ml$/i, suffix);
	}
	if (/\.ya?ml$/i.test(bundlePath)) {
		return bundlePath.replace(/\.ya?ml$/i, suffix);
	}
	return `${bundlePath}${suffix}`;
}

export function enrichTracePathForBundle(bundlePath: string): string {
	return replaceBundleSuffix(bundlePath, '.enrich.jsonl');
}

export function checkpointPathForBundle(bundlePath: string): string {
	return replaceBundleSuffix(bundlePath, '.checkpoint.json');
}

interface DraftState {
	routing: WorldRouting;
	sites: SiteBlueprint[];
	lore: LoreEntry[];
	home: HomeFile[];
	pages: SeedPage[];
}

function validateDraft(
	draft: DraftState,
	nowMs: number,
	lockedLoreIds: ReadonlySet<string>,
): { ok: boolean; errors: string[]; warnings: string[] } {
	const errors: string[] = [];
	const warnings: string[] = [];

	const loreIds = new Set(draft.lore.map((l) => l.id));
	for (const id of lockedLoreIds) {
		if (!loreIds.has(id)) {
			errors.push(`Locked user lore entry "${id}" is missing.`);
		}
	}

	const routingParsed = WorldRoutingSchema.safeParse(draft.routing);
	if (!routingParsed.success) {
		errors.push(`Invalid routing rules: ${routingParsed.error.message}`);
	}

	const siteByHost = new Map<string, SiteBlueprint>();
	const privateHostSet = new Set<string>();
	for (const site of draft.sites) {
		const parsed = SiteBlueprintSchema.safeParse(site);
		if (!parsed.success) {
			errors.push(`Invalid site "${site.host}": ${parsed.error.message}`);
			continue;
		}
		if (siteByHost.has(parsed.data.host)) {
			errors.push(`Duplicate site blueprint "${parsed.data.host}".`);
		}
		siteByHost.set(parsed.data.host, parsed.data);
		if (parsed.data.private) privateHostSet.add(parsed.data.host);
	}

	const homeNames = new Set<string>();
	const homeLinkedUrls = new Set<string>();
	for (const file of draft.home) {
		const parsed = HomeFileSchema.safeParse(file);
		if (!parsed.success) {
			errors.push(`Invalid home file "${file.name}": ${parsed.error.message}`);
			continue;
		}
		if (homeNames.has(file.name)) {
			errors.push(`Duplicate home filename "${file.name}".`);
		}
		homeNames.add(file.name);
		const fileMs = Date.parse(file.asOf);
		if (Number.isNaN(fileMs) || fileMs > nowMs) {
			errors.push(
				`Home file "${file.name}" has asOf "${file.asOf}" after world now.`,
			);
		}
		for (const url of extractWorldUrls(file.text)) {
			homeLinkedUrls.add(url);
		}
	}

	const pageMap = new Map<string, SeedPage>();
	for (const page of draft.pages) {
		const parsed = SeedPageSchema.safeParse(page);
		if (!parsed.success) {
			errors.push(`Invalid seed page "${page.url}": ${parsed.error.message}`);
			continue;
		}
		const normalized = normalizeWorldUrl(page.url);
		if (!normalized) {
			errors.push(
				`Seed page URL "${page.url}" is not a valid http(s) website URL.`,
			);
			continue;
		}
		if (pageMap.has(normalized)) {
			errors.push(`Duplicate seed page URL "${normalized}".`);
		}
		pageMap.set(normalized, page);
		const host = new URL(normalized).hostname;
		if (!siteByHost.has(host)) {
			warnings.push(
				`Seed page host "${host}" has no SiteBlueprint; consider adding one with upsert_site.`,
			);
		}
	}

	for (const url of homeLinkedUrls) {
		if (!pageMap.has(url)) {
			errors.push(
				`URL "${url}" linked from a home file has no pre-rendered seed page.`,
			);
		}
	}

	for (const [url, page] of pageMap) {
		const host = new URL(url).hostname;
		const isPrivate = privateHostSet.has(host);
		for (const link of page.links) {
			const normalized = normalizeWorldUrl(link);
			if (!normalized) {
				errors.push(`Seed page "${url}" has invalid website link "${link}".`);
				continue;
			}
			const linkHost = new URL(normalized).hostname;
			if (!isPrivate && privateHostSet.has(linkHost)) {
				errors.push(
					`Public seed page "${url}" links to private host "${linkHost}".`,
				);
			}
		}
		if (!isPrivate) {
			for (const bodyHost of extractWorldHosts(page.body)) {
				if (privateHostSet.has(bodyHost)) {
					errors.push(
						`Public seed page "${url}" references private host "${bodyHost}" in its body.`,
					);
				}
			}
		}
	}

	const hasPrivateLore = draft.lore.some((l) => l.private);
	if (hasPrivateLore && privateHostSet.size === 0) {
		warnings.push(
			'World has private lore entries, but no site has private: true. Verify if any private/signed-in host should be declared.',
		);
	}
	if (draft.sites.length === 0) {
		warnings.push('No site blueprints have been authored yet.');
	}
	if (draft.pages.length === 0) {
		warnings.push('No seed pages have been authored yet.');
	}

	return { ok: errors.length === 0, errors, warnings };
}

const SemanticAuditSchema = z.object({
	passed: z.boolean(),
	issues: z.array(
		z.object({
			location: z.string(),
			category: z.enum([
				'secret_spoiler',
				'privacy_leak',
				'chronology_cutoff',
				'routing_mismatch',
				'consistency',
			]),
			description: z.string(),
		}),
	),
});

type SemanticAuditResult = z.infer<typeof SemanticAuditSchema>;
type EnrichStage = 'build' | 'audit' | 'repair';

const EnrichCheckpointSchema = z.object({
	version: z.literal(2),
	sourceHash: z.string(),
	stage: z.enum(['build', 'audit', 'repair']),
	auditPass: z.number().int().min(1).default(1),
	draft: z.object({
		routing: WorldRoutingSchema,
		sites: z.array(SiteBlueprintSchema),
		lore: z.array(LoreEntrySchema),
		home: z.array(HomeFileSchema),
		pages: z.array(SeedPageSchema),
	}),
	audit: SemanticAuditSchema.optional(),
	updatedAt: z.string(),
});

function summarizeMessagesForCompaction(
	messages: readonly ModelMessage[],
): string {
	const compactValue = (value: unknown): unknown => {
		if (typeof value === 'string') {
			return value.length > 400
				? `${value.slice(0, 400)}… [${value.length} chars]`
				: value;
		}
		if (Array.isArray(value)) return value.map(compactValue);
		if (value && typeof value === 'object') {
			return Object.fromEntries(
				Object.entries(value).map(([k, v]) => [k, compactValue(v)]),
			);
		}
		return value;
	};
	return JSON.stringify(
		messages.map((msg) => ({
			role: msg.role,
			content: Array.isArray(msg.content)
				? msg.content
						.filter((p) => p.type !== 'reasoning')
						.map((p) => compactValue(p))
				: compactValue(msg.content),
		})),
		null,
		2,
	).slice(0, 40_000);
}

export type EnrichLiveEvent =
	| { type: 'trace'; entry: Record<string, unknown> }
	| { type: 'thinking_delta'; text: string }
	| { type: 'thinking_end' }
	| { type: 'text_delta'; text: string }
	| { type: 'text_end' }
	| { type: 'tool_pending'; toolName: string }
	| { type: 'tool_start'; toolName: string; summary?: string }
	| { type: 'tool_end'; toolName: string; ok: boolean; detail?: string }
	| { type: 'status'; level: 'info' | 'warn' | 'error'; message: string };

export interface RunEnrichOptions {
	signal?: AbortSignal;
	onEvent?: (event: EnrichLiveEvent) => void;
	quiet?: boolean;
}

export async function runEnrich(
	settings: EnrichConfig,
	options?: RunEnrichOptions,
): Promise<WorldBundle> {
	const { source, sourceHash } = loadWorldSource(settings.worldPath);
	const nowMs = Date.parse(source.now);
	const lockedLoreIds = new Set(source.lore.map((entry) => entry.id));

	const initialRouting: WorldRouting = WorldRoutingSchema.parse({
		external: source.routing?.external ?? 'decide',
		passthrough: source.routing?.passthrough ?? [],
		augment: source.routing?.augment ?? [],
		block: source.routing?.block ?? [],
	});

	const draft: DraftState = {
		routing: initialRouting,
		sites: [],
		lore: source.lore.map((entry) => ({ ...entry })),
		home: [],
		pages: [],
	};

	const model = responsesModel(settings, settings.enrichModel);
	const providerOptions = openaiProviderOptions(settings.thinking);

	const tools = {
		inspect_draft: tool({
			description:
				'Inspect the current source world and in-memory v2 draft bundle state.',
			inputSchema: z.object({}),
			execute: async () => ({
				title: source.title ?? null,
				now: source.now,
				routing: draft.routing,
				sites: draft.sites.map((s) => ({
					host: s.host,
					title: s.title,
					private: Boolean(s.private),
					hasShell: Boolean(s.shell),
				})),
				lore: draft.lore.map((l) => ({
					id: l.id,
					locked: lockedLoreIds.has(l.id),
					private: Boolean(l.private),
					secret: Boolean(l.secret),
					chars: l.content.length,
				})),
				home: draft.home.map((f) => ({
					name: f.name,
					asOf: f.asOf,
					chars: f.text.length,
				})),
				pages: draft.pages.map((p) => ({
					url: p.url,
					status: p.status,
					contentType: p.contentType,
					title: p.title ?? null,
					summary: p.summary,
					factsCount: p.facts.length,
					linksCount: p.links.length,
				})),
			}),
		}),

		set_routing: tool({
			description:
				'Set external internet routing rules. Use external="unreachable" when the global internet is severed/inaccessible (e.g. post-collapse worlds) or external="decide" when real websites can be passed through or augmented. Explicit overrides from world.yaml are preserved.',
			inputSchema: z.object({
				external: z.enum(['unreachable', 'decide']),
				passthrough: z.array(z.string()).default([]),
				augment: z.array(z.string()).default([]),
				block: z.array(z.string()).default([]),
			}),
			execute: async (input) => {
				const merged = WorldRoutingSchema.safeParse({
					external: source.routing?.external ?? input.external,
					passthrough: source.routing?.passthrough ?? input.passthrough,
					augment: source.routing?.augment ?? input.augment,
					block: source.routing?.block ?? input.block,
				});
				if (!merged.success) {
					return { ok: false, error: merged.error.message };
				}
				draft.routing = merged.data;
				return { ok: true, routing: draft.routing };
			},
		}),

		upsert_site: tool({
			description:
				'Create or update a SiteBlueprint for a fictional world host, including a reusable HTML shell containing {{TITLE}} and {{CONTENT}} so seed and runtime pages share consistent layout and CSS. Put concrete path patterns in urlPatterns (e.g. ["/", "/about", "/notices/:slug", "/?q=:query"]), not "host/*".',
			inputSchema: z.object({
				host: z.string(),
				title: z.string(),
				description: z.string(),
				voice: z.string(),
				private: z.boolean().optional(),
				shell: z.string().optional(),
				urlPatterns: z.array(z.string()).optional(),
			}),
			execute: async (site) => {
				const parsed = SiteBlueprintSchema.safeParse(site);
				if (!parsed.success) {
					return { ok: false, error: parsed.error.message };
				}
				const idx = draft.sites.findIndex((s) => s.host === parsed.data.host);
				if (idx >= 0) {
					draft.sites[idx] = parsed.data;
				} else {
					draft.sites.push(parsed.data);
				}
				return {
					ok: true,
					host: parsed.data.host,
					totalSites: draft.sites.length,
				};
			},
		}),

		upsert_lore: tool({
			description:
				'Add or update an enriched lore entry (e.g. domain directory, recurring details, local conventions). User-authored lore IDs from world.yaml are immutable.',
			inputSchema: z.object({
				id: z.string(),
				content: z.string(),
				private: z.boolean().optional(),
				secret: z.boolean().optional(),
			}),
			execute: async (entry) => {
				if (lockedLoreIds.has(entry.id.trim())) {
					return {
						ok: false,
						error: `Lore entry "${entry.id}" is user-authored and immutable.`,
					};
				}
				const parsed = LoreEntrySchema.safeParse(entry);
				if (!parsed.success) {
					return { ok: false, error: parsed.error.message };
				}
				const idx = draft.lore.findIndex((l) => l.id === parsed.data.id);
				if (idx >= 0) {
					draft.lore[idx] = parsed.data;
				} else {
					draft.lore.push(parsed.data);
				}
				return { ok: true, id: parsed.data.id, totalLore: draft.lore.length };
			},
		}),

		upsert_home_file: tool({
			description:
				'Create or update a file in /home/alice/ (plain safe filename, no AGENTS.md/CLAUDE.md, valid ISO UTC asOf <= now and obeying any editing cutoff). Use https:// links.',
			inputSchema: z.object({
				name: z.string(),
				text: z.string(),
				asOf: z.string(),
			}),
			execute: async ({ name, text, asOf }) => {
				const parsed = HomeFileSchema.safeParse({ name, text, asOf });
				if (!parsed.success) {
					return { ok: false, error: parsed.error.message };
				}
				if (Date.parse(parsed.data.asOf) > nowMs) {
					return {
						ok: false,
						error: `asOf "${parsed.data.asOf}" is after world now "${source.now}".`,
					};
				}
				const idx = draft.home.findIndex((f) => f.name === parsed.data.name);
				if (idx >= 0) {
					draft.home[idx] = parsed.data;
				} else {
					draft.home.push(parsed.data);
				}
				return {
					ok: true,
					name: parsed.data.name,
					totalHome: draft.home.length,
				};
			},
		}),

		delete_home_file: tool({
			description: 'Delete a home file from the draft bundle by filename.',
			inputSchema: z.object({ name: z.string() }),
			execute: async ({ name }) => {
				const before = draft.home.length;
				draft.home = draft.home.filter((f) => f.name !== name);
				return { ok: true, removed: before - draft.home.length };
			},
		}),

		upsert_seed_page: tool({
			description:
				'Create or update a pre-rendered canonical https:// seed page. If the host has a SiteBlueprint shell and contentType is text/html, pass only the inner page content HTML in body (it will be slotted into the site shell automatically) unless body is already a full <!doctype html> document.',
			inputSchema: z.object({
				url: z.string(),
				status: z.union([z.literal(200), z.literal(404)]).default(200),
				contentType: z.string().default('text/html; charset=utf-8'),
				title: z.string().optional(),
				body: z.string(),
				summary: z.string(),
				facts: z.array(z.string()),
				links: z.array(z.string()).default([]),
			}),
			execute: async ({
				url,
				status,
				contentType,
				title,
				body,
				summary,
				facts,
				links,
			}) => {
				const normalizedUrl = normalizeWorldUrl(url);
				if (!normalizedUrl) {
					return {
						ok: false,
						error: `URL "${url}" must be a valid http(s) website URL (not localhost, IP, *.alice, or *.home.arpa).`,
					};
				}
				const host = new URL(normalizedUrl).hostname;
				const site = draft.sites.find((s) => s.host === host);
				let finalBody = body;
				if (
					site?.shell &&
					isHtmlContentType(contentType) &&
					!/^\s*(?:<!doctype\s+html|<html[\s>])/i.test(finalBody)
				) {
					finalBody = applySiteShell(site.shell, {
						title: title ?? site.title,
						content: finalBody,
					});
				}

				const mergedLinks = new Set<string>();
				for (const link of links) {
					const norm = normalizeWorldUrl(link);
					if (norm) mergedLinks.add(norm);
				}
				for (const link of extractWorldUrls(finalBody)) {
					mergedLinks.add(link);
				}
				mergedLinks.delete(normalizedUrl);

				const candidate: SeedPage = {
					url: normalizedUrl,
					status,
					contentType,
					title,
					body: finalBody,
					summary,
					facts,
					links: [...mergedLinks],
				};
				const parsed = SeedPageSchema.safeParse(candidate);
				if (!parsed.success) {
					return { ok: false, error: parsed.error.message };
				}
				const idx = draft.pages.findIndex((p) => p.url === parsed.data.url);
				if (idx >= 0) {
					draft.pages[idx] = parsed.data;
				} else {
					draft.pages.push(parsed.data);
				}
				return {
					ok: true,
					url: parsed.data.url,
					links: parsed.data.links.length,
					totalPages: draft.pages.length,
				};
			},
		}),

		delete_seed_page: tool({
			description: 'Delete a seed page from the draft bundle by URL.',
			inputSchema: z.object({ url: z.string() }),
			execute: async ({ url }) => {
				const normalized = normalizeWorldUrl(url) ?? url;
				const before = draft.pages.length;
				draft.pages = draft.pages.filter((p) => p.url !== normalized);
				return { ok: true, removed: before - draft.pages.length };
			},
		}),

		validate_bundle: tool({
			description:
				'Run deterministic validation checks on the current draft bundle.',
			inputSchema: z.object({}),
			execute: async () => validateDraft(draft, nowMs, lockedLoreIds),
		}),
	};

	const systemPrompt = `You are the offline world enrichment architect for Project ALICE (v2).
Compile a minimal world.yaml source into a reusable, rich v2 WorldBundle so runtime rendering is fast, consistent, and deeply grounded.

Steps:
1. Call set_routing:
   - Set external="unreachable" if the premise describes a severed/closed/isolated internet (e.g. only regional intranets remain), or external="decide" if the real public web still exists alongside the fictional premise.
   - Optionally list passthrough/augment/block domain patterns if clearly warranted by the premise.
2. Author SiteBlueprints via upsert_site for every fictional host in the world:
   - Use ordinary domains (.org, .gov, .net, .com — never *.alice, *.home.arpa, or localhost).
   - Mark signed-in/private services with private: true.
   - Give each HTML site a clean, authentic reusable HTML shell containing {{TITLE}} and {{CONTENT}} (with minimal inline CSS, header, nav, and footer) so every seed and runtime page on that host shares identical styling and navigation.
3. Add enriched lore entries via upsert_lore as needed (e.g. regional directory, key dates, recurring names). Never modify locked user lore.
4. Materialize /home/alice/* files via upsert_home_file when called for:
   - Strictly obey any editing cutoff timestamp in both asOf and content.
   - Use https:// for website links; put bookmarks/links rather than offline copies of web pages.
   - Never create AGENTS.md or CLAUDE.md.
5. Author a rich multi-hop seed page graph via upsert_seed_page (every URL linked from home files PLUS key linked articles/notices/threads):
   - Always use https:// URLs and explicit ISO dates (YYYY-MM-DD).
   - For hosts with a shell, pass only the inner page content HTML in body — it will be slotted into the site shell automatically.
   - PRIVACY FENCE: Public pages must NEVER contain private lore, personal notes, or links to private hosts.
   - SPOILER FENCE: Entries marked secret: true are hidden author rules. NEVER state, name, or explain them in-world.
6. Call validate_bundle before finishing and fix every error.`;

	const userPrompt = `Enrich the following world source into a complete v2 WorldBundle.

Title: ${source.title ?? '(untitled)'}
Now: ${source.now}
Source Routing Overrides: ${JSON.stringify(source.routing ?? null)}

Premise:
${source.premise}

User-authored Lore (immutable):
${source.lore
	.map(
		(l) =>
			`- [${l.id}]${l.private ? ' (private)' : ''}${l.secret ? ' (secret)' : ''}: ${l.content.trim()}`,
	)
	.join('\n')}

Build the draft bundle using your tools, validate it with validate_bundle, and stop once validation passes with zero errors.`;

	const tracePath = enrichTracePathForBundle(settings.outPath);
	const checkpointPath = checkpointPathForBundle(settings.outPath);
	mkdirSync(dirname(tracePath), { recursive: true, mode: 0o700 });
	const redact = (text: string) => text.replaceAll(settings.key, '[redacted]');
	const emit = (event: EnrichLiveEvent) => options?.onEvent?.(event);
	const cliPrinter = options?.quiet
		? null
		: createStreamPrinter(redact, { textMode: 'clack' });
	const printer = {
		intro(title: string) {
			cliPrinter?.intro(title);
			emit({ type: 'status', level: 'info', message: redact(title) });
		},
		outro(message: string) {
			cliPrinter?.outro(message);
			emit({ type: 'status', level: 'info', message: redact(message) });
		},
		thinkingDelta(delta: string) {
			cliPrinter?.thinkingDelta(delta);
			if (delta) emit({ type: 'thinking_delta', text: redact(delta) });
		},
		thinkingEnd() {
			cliPrinter?.thinkingEnd();
			emit({ type: 'thinking_end' });
		},
		textDelta(delta: string) {
			cliPrinter?.textDelta(delta);
			if (delta) emit({ type: 'text_delta', text: redact(delta) });
		},
		textEnd() {
			cliPrinter?.textEnd();
			emit({ type: 'text_end' });
		},
		toolPending(name: string) {
			cliPrinter?.toolPending(name);
			emit({ type: 'tool_pending', toolName: name });
		},
		toolStart(name: string, detail?: string) {
			cliPrinter?.toolStart(name, detail);
			emit({
				type: 'tool_start',
				toolName: name,
				summary: detail ? redact(detail) : undefined,
			});
		},
		toolEnd(name: string, ok: boolean, detail?: string) {
			cliPrinter?.toolEnd(name, ok, detail);
			emit({
				type: 'tool_end',
				toolName: name,
				ok,
				detail: detail ? redact(detail) : undefined,
			});
		},
		task(title: string) {
			const handle = cliPrinter?.task(title);
			emit({ type: 'status', level: 'info', message: redact(title) });
			return {
				succeed(message: string) {
					handle?.succeed(message);
					emit({ type: 'status', level: 'info', message: redact(message) });
				},
				fail(message: string) {
					handle?.fail(message);
					emit({ type: 'status', level: 'warn', message: redact(message) });
				},
			};
		},
		status(line: string) {
			cliPrinter?.status(line);
			emit({ type: 'status', level: 'info', message: redact(line) });
		},
		warn(line: string) {
			cliPrinter?.warn(line);
			emit({ type: 'status', level: 'warn', message: redact(line) });
		},
		error(line: string) {
			cliPrinter?.error(line);
			emit({ type: 'status', level: 'error', message: redact(line) });
		},
		flush() {
			cliPrinter?.flush();
		},
	};
	const writeTrace = (entry: Record<string, unknown>) => {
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
	};

	const saveCheckpoint = (
		nextStage: EnrichStage,
		nextAuditPass: number,
		audit?: SemanticAuditResult,
	) => {
		const payload = EnrichCheckpointSchema.parse({
			version: 2,
			sourceHash,
			stage: nextStage,
			auditPass: nextAuditPass,
			draft,
			...(audit ? { audit } : {}),
			updatedAt: new Date().toISOString(),
		});
		const tmpPath = `${checkpointPath}.tmp`;
		writeFileSync(tmpPath, `${redact(JSON.stringify(payload, null, 2))}\n`, {
			encoding: 'utf8',
			mode: 0o600,
		});
		renameSync(tmpPath, checkpointPath);
	};

	let stage: EnrichStage = 'build';
	let auditPass = 1;
	let savedAudit: SemanticAuditResult | undefined;
	let resumed = false;

	printer.intro(
		`ALICE Enrich · ${settings.enrichModel} (${settings.thinking})`,
	);
	printer.status(`Source: ${settings.worldPath}`);
	printer.status(`Trace:  ${tracePath}`);

	if (settings.force) {
		if (existsSync(checkpointPath)) {
			rmSync(checkpointPath, { force: true });
			printer.status('Ignoring saved checkpoint (--force)');
		}
	} else if (existsSync(checkpointPath)) {
		try {
			const parsed = EnrichCheckpointSchema.safeParse(
				JSON.parse(readFileSync(checkpointPath, 'utf8')),
			);
			if (parsed.success && parsed.data.sourceHash === sourceHash) {
				draft.routing = parsed.data.draft.routing;
				draft.sites = parsed.data.draft.sites;
				draft.lore = parsed.data.draft.lore;
				draft.home = parsed.data.draft.home;
				draft.pages = parsed.data.draft.pages;
				stage = parsed.data.stage;
				auditPass = parsed.data.auditPass;
				savedAudit = parsed.data.audit;
				resumed = true;
				printer.status(
					`Resuming from checkpoint at stage=${stage}${stage !== 'build' ? `#${auditPass}` : ''} (${draft.sites.length} sites, ${draft.lore.length} lore, ${draft.home.length} home files, ${draft.pages.length} seed pages) — use --force to restart`,
				);
			} else if (parsed.success) {
				rmSync(checkpointPath, { force: true });
				printer.warn(
					'Source world.yaml changed since last checkpoint; starting fresh.',
				);
			} else {
				rmSync(checkpointPath, { force: true });
				printer.warn('Ignored invalid checkpoint; starting fresh.');
			}
		} catch {
			rmSync(checkpointPath, { force: true });
			printer.warn('Ignored unreadable checkpoint; starting fresh.');
		}
	}

	const t0 = performance.now();

	if (resumed && existsSync(tracePath)) {
		writeTrace({
			type: 'resume',
			stage,
			model: settings.enrichModel,
			thinking: settings.thinking,
			counts: {
				sites: draft.sites.length,
				lore: draft.lore.length,
				home: draft.home.length,
				pages: draft.pages.length,
			},
		});
	} else {
		writeFileSync(tracePath, '', { encoding: 'utf8', mode: 0o600 });
		writeTrace({
			type: 'start',
			worldPath: settings.worldPath,
			outPath: settings.outPath,
			sourceHash,
			model: settings.enrichModel,
			thinking: settings.thinking,
			title: source.title ?? null,
			now: source.now,
			systemPrompt,
			userPrompt,
		});
	}

	const draftSnapshot = () => ({
		routing: draft.routing,
		sites: draft.sites.map((s) => ({
			host: s.host,
			title: s.title,
			private: Boolean(s.private),
			hasShell: Boolean(s.shell),
		})),
		loreIds: draft.lore.map((l) => l.id),
		home: draft.home.map((f) => ({ name: f.name, asOf: f.asOf })),
		pages: draft.pages.map((p) => ({
			url: p.url,
			status: p.status,
			title: p.title ?? null,
			summary: p.summary,
		})),
	});

	const stepHooks = (phase: 'build' | 'repair') => ({
		prepareStep: async ({
			stepNumber,
			steps,
			messages,
		}: {
			stepNumber: number;
			steps: Array<{ usage?: { inputTokens?: number } }>;
			messages: ModelMessage[];
		}) => {
			const inputTokens = steps.at(-1)?.usage?.inputTokens ?? 0;
			if (inputTokens < ENRICH_COMPACT_THRESHOLD || messages.length <= 2) {
				return undefined;
			}
			const [firstMsg, ...rest] = messages;
			if (!firstMsg) return undefined;
			const { older, recent } = splitMessages({
				messages: rest,
				keepCurrentTurn: false,
				keepRecentExchanges: ENRICH_KEEP_RECENT_EXCHANGES,
			});
			if (older.length === 0) return undefined;

			const compactTask = printer.task(
				`Compacting ${phase} context at step ${stepNumber} (${inputTokens} tok; summarizing ${older.length} older messages, keeping ${recent.length} recent)…`,
			);
			const snapshot = draftSnapshot();
			let summaryText = '';
			let usage: unknown;
			try {
				const compactRes = streamText({
					model,
					system:
						'You are compacting the working history of an in-progress Project ALICE world enrichment pass. Write a concise, actionable handoff summary covering: (1) conventions/style/naming choices already established, (2) any open validation or audit issues, and (3) what still remains to be created or fixed. Do not repeat full HTML bodies; reference URLs and filenames concisely.',
					prompt: `Saved draft index:\n${JSON.stringify(snapshot, null, 2)}\n\nOlder steps to compact:\n${summarizeMessagesForCompaction(older)}`,
					abortSignal: options?.signal,
					providerOptions: openaiProviderOptions('low'),
					onError: () => {},
				});
				for await (const part of compactRes.fullStream) {
					if (part.type === 'error') throw part.error;
				}
				summaryText = (await compactRes.text).trim();
				usage = await compactRes.usage;
				compactTask.succeed(
					`Compacted ${phase} context (${older.length} messages → summary)`,
				);
			} catch (error) {
				const msg = error instanceof Error ? error.message : String(error);
				compactTask.fail(
					`Compaction summary failed (${msg}); using draft snapshot`,
				);
			}

			writeTrace({
				type: 'compact',
				phase,
				step: stepNumber,
				inputTokens,
				threshold: ENRICH_COMPACT_THRESHOLD,
				olderMessages: older.length,
				recentMessages: recent.length,
				usage: usage ?? null,
				summary: summaryText || null,
			});

			const handoff = [
				'Context compacted to stay within budget. Continue from the current draft without recreating already-saved items unless fixing an issue.',
				summaryText ? `Working summary:\n${summaryText}` : null,
				`Current saved draft index:\n${JSON.stringify(snapshot, null, 2)}`,
			]
				.filter(Boolean)
				.join('\n\n');

			return {
				messages: [firstMsg, createSummaryMessage(handoff), ...recent],
			};
		},
		onStepFinish: (step: {
			stepNumber: number;
			finishReason: string;
			usage: unknown;
			reasoningText?: string;
			text: string;
			toolCalls: Array<{
				toolCallId: string;
				toolName: string;
				input: unknown;
			}>;
			toolResults: Array<{
				toolCallId: string;
				toolName: string;
				output: unknown;
			}>;
		}) => {
			writeTrace({
				type: 'step',
				phase,
				step: step.stepNumber,
				finishReason: step.finishReason,
				usage: step.usage,
				reasoning: step.reasoningText ?? null,
				text: step.text || null,
				toolCalls: step.toolCalls.map((c) => ({
					toolCallId: c.toolCallId,
					toolName: c.toolName,
					input: c.input,
				})),
				toolResults: step.toolResults.map((r) => ({
					toolCallId: r.toolCallId,
					toolName: r.toolName,
					output: r.output,
				})),
			});
			saveCheckpoint(
				phase === 'repair' ? 'repair' : 'build',
				auditPass,
				savedAudit,
			);
		},
	});

	function summarizeToolInput(toolName: string, input: unknown): string {
		if (!input || typeof input !== 'object') return '';
		const { url, host, name, id, external } = input as {
			url?: unknown;
			host?: unknown;
			name?: unknown;
			id?: unknown;
			external?: unknown;
		};
		if (typeof url === 'string') return url;
		if (typeof host === 'string') return host;
		if (typeof name === 'string') return name;
		if (typeof id === 'string') return id;
		if (typeof external === 'string') return `external=${external}`;
		return toolName === 'validate_bundle' || toolName === 'inspect_draft'
			? ''
			: JSON.stringify(input).slice(0, 90);
	}

	function summarizeToolResult(output: unknown): {
		ok: boolean;
		detail?: string;
	} {
		if (!output || typeof output !== 'object') return { ok: true };
		const {
			ok: rawOk,
			error,
			errors,
			warnings,
			totalPages,
			totalSites,
			totalHome,
			totalLore,
		} = output as {
			ok?: unknown;
			error?: unknown;
			errors?: unknown;
			warnings?: unknown;
			totalPages?: unknown;
			totalSites?: unknown;
			totalHome?: unknown;
			totalLore?: unknown;
		};
		const ok = rawOk !== false;
		if (typeof error === 'string') return { ok: false, detail: error };
		if (Array.isArray(errors)) {
			const warnCount = Array.isArray(warnings) ? warnings.length : 0;
			return {
				ok,
				detail: `(${errors.length} errors, ${warnCount} warnings)`,
			};
		}
		if (typeof totalPages === 'number') {
			return { ok, detail: `(${totalPages} pages)` };
		}
		if (typeof totalSites === 'number') {
			return { ok, detail: `(${totalSites} sites)` };
		}
		if (typeof totalHome === 'number') {
			return { ok, detail: `(${totalHome} home files)` };
		}
		if (typeof totalLore === 'number') {
			return { ok, detail: `(${totalLore} lore)` };
		}
		return { ok };
	}

	async function runEnrichPass(
		phase: 'build' | 'repair',
		prompt: string,
		maxSteps: number,
	) {
		const res = streamText({
			model,
			system: systemPrompt,
			prompt,
			tools,
			stopWhen: stepCountIs(maxSteps),
			abortSignal: options?.signal,
			providerOptions,
			onError: () => {},
			...stepHooks(phase),
		});
		for await (const part of res.fullStream) {
			switch (part.type) {
				case 'reasoning-delta':
					printer.thinkingDelta(part.text);
					break;
				case 'reasoning-end':
					printer.thinkingEnd();
					break;
				case 'text-delta':
					printer.textDelta(part.text);
					break;
				case 'text-end':
					printer.textEnd();
					break;
				case 'tool-input-start':
					printer.toolPending(part.toolName);
					break;
				case 'tool-call':
					printer.toolStart(
						part.toolName,
						summarizeToolInput(part.toolName, part.input) || undefined,
					);
					break;
				case 'tool-result': {
					const { ok, detail } = summarizeToolResult(part.output);
					printer.toolEnd(part.toolName, ok, detail);
					break;
				}
				case 'tool-error':
					printer.toolEnd(
						part.toolName,
						false,
						part.error instanceof Error
							? part.error.message
							: String(part.error),
					);
					break;
				case 'error':
					throw part.error;
			}
		}
		printer.flush();
	}

	function stripHtmlForAudit(body: string, contentType: string): string {
		if (!contentType.toLowerCase().includes('html')) {
			return body.slice(0, 2500);
		}
		const $ = cheerio.load(body);
		$('style, script, noscript, svg').remove();
		return $.root().text().replace(/\s+/g, ' ').trim().slice(0, 2500);
	}

	async function runSemanticAudit(pass: number) {
		printer.status(
			`Running semantic audit #${pass} (${draft.sites.length} sites, ${draft.home.length} home files, ${draft.pages.length} seed pages)…`,
		);
		const auditStart = performance.now();
		const privateHosts = new Set(
			draft.sites.filter((s) => s.private).map((s) => s.host),
		);
		const auditRes = streamText({
			model,
			system: `You are a strict semantic auditor for a Project ALICE v2 world bundle.
Inspect routing, home files, and seed pages against secret lore, private lore, chronology cutoffs, and premise.
Flag an issue ONLY for concrete violations:
- secret_spoiler: a secret: true truth is stated outright, named, or explained in-world.
- privacy_leak: private: true lore or personal details appear on a public site.
- chronology_cutoff: a home file has content or timestamp after its stated editing cutoff.
- routing_mismatch: routing.external contradicts the premise (e.g. "decide" when the premise says the global internet was severed).
- consistency: major factual contradiction against the lore (wrong date, wrong name).`,
			prompt: JSON.stringify(
				{
					now: source.now,
					premise: source.premise,
					routing: draft.routing,
					privateHosts: [...privateHosts],
					secretLore: draft.lore.filter((l) => l.secret),
					privateLore: draft.lore.filter((l) => l.private),
					publicLore: draft.lore.filter((l) => !l.secret && !l.private),
					home: draft.home,
					pages: draft.pages.map((p) => ({
						url: p.url,
						isPrivateHost: privateHosts.has(new URL(p.url).hostname),
						status: p.status,
						contentType: p.contentType,
						text: stripHtmlForAudit(p.body, p.contentType),
						links: p.links,
						summary: p.summary,
						facts: p.facts,
					})),
				},
				null,
				2,
			),
			output: Output.object({ schema: SemanticAuditSchema }),
			abortSignal: options?.signal,
			providerOptions,
			onError: () => {},
		});
		for await (const part of auditRes.fullStream) {
			if (part.type === 'reasoning-delta') {
				printer.thinkingDelta(part.text);
			} else if (part.type === 'reasoning-end') {
				printer.thinkingEnd();
			} else if (part.type === 'error') {
				throw part.error;
			}
		}
		printer.flush();
		const [output, usage, reasoningText] = await Promise.all([
			auditRes.output,
			auditRes.usage,
			auditRes.reasoningText,
		]);
		const durationMs = Math.round(performance.now() - auditStart);
		writeTrace({
			type: 'audit',
			pass,
			durationMs,
			usage,
			reasoning: reasoningText ?? null,
			result: output,
		});
		if (output.passed) {
			printer.status(
				`Semantic audit #${pass} passed (${(durationMs / 1000).toFixed(1)}s)`,
			);
		} else {
			printer.warn(
				`Semantic audit #${pass} flagged ${output.issues.length} issue(s) (${(durationMs / 1000).toFixed(1)}s)`,
			);
		}
		return output;
	}

	try {
		if (stage === 'build') {
			const buildPrompt = resumed
				? `${userPrompt}\n\nResuming from a saved draft checkpoint. Current saved draft index:\n${JSON.stringify(draftSnapshot(), null, 2)}\n\nContinue building any missing sites, home files, lore, or seed pages without recreating already-saved items unless fixing an issue. Call validate_bundle before stopping.`
				: userPrompt;
			await runEnrichPass('build', buildPrompt, 50);
			stage = 'audit';
			auditPass = 1;
			saveCheckpoint(stage, auditPass);
		}

		let audit: SemanticAuditResult = savedAudit ?? { passed: true, issues: [] };
		while (true) {
			if (stage === 'audit') {
				audit = await runSemanticAudit(auditPass);
				savedAudit = audit;
				if (
					audit.passed ||
					audit.issues.length === 0 ||
					auditPass > MAX_AUDIT_REPAIRS
				) {
					break;
				}
				stage = 'repair';
				saveCheckpoint(stage, auditPass, audit);
			}
			if (stage === 'repair') {
				const issues = audit.issues;
				printer.warn(
					`Running repair pass #${auditPass}/${MAX_AUDIT_REPAIRS} for ${issues.length} audit issue(s)…`,
				);
				await runEnrichPass(
					'repair',
					`${userPrompt}\n\nThe semantic audit flagged these issues in your draft bundle:\n${JSON.stringify(issues, null, 2)}\n\nCurrent saved draft index:\n${JSON.stringify(draftSnapshot(), null, 2)}\n\nInspect the draft as needed, fix every flagged issue using your tools, and call validate_bundle to verify zero errors.`,
					25,
				);
				auditPass += 1;
				stage = 'audit';
				saveCheckpoint(stage, auditPass, audit);
			}
		}

		const finalCheck = validateDraft(draft, nowMs, lockedLoreIds);
		if (!finalCheck.ok) {
			throw Error(
				`Bundle failed deterministic validation:\n${finalCheck.errors.join('\n')}`,
			);
		}
		if (!audit.passed && audit.issues.length > 0) {
			printer.warn(
				`Semantic audit still noted ${audit.issues.length} item(s): ${audit.issues.map((i) => `[${i.category}] ${i.location}: ${i.description}`).join('; ')}`,
			);
		}

		const bundle: WorldBundle = WorldBundleSchema.parse({
			version: 2,
			sourceHash,
			builtAt: new Date().toISOString(),
			builderModel: settings.enrichModel,
			title: source.title,
			now: source.now,
			premise: source.premise,
			routing: draft.routing,
			sites: draft.sites,
			lore: draft.lore,
			home: draft.home,
			pages: draft.pages,
		});

		saveBundle(settings.outPath, bundle);
		rmSync(checkpointPath, { force: true });
		const elapsedMs = Math.round(performance.now() - t0);
		writeTrace({
			type: 'complete',
			elapsedMs,
			outPath: settings.outPath,
			counts: {
				sites: bundle.sites.length,
				lore: bundle.lore.length,
				home: bundle.home.length,
				pages: bundle.pages.length,
			},
			external: bundle.routing.external,
			auditPassed: audit.passed,
			validation: finalCheck,
		});
		printer.outro(
			`Wrote ${settings.outPath} in ${(elapsedMs / 1000).toFixed(1)}s (${bundle.sites.length} sites, ${bundle.lore.length} lore, ${bundle.home.length} home files, ${bundle.pages.length} seed pages, external=${bundle.routing.external}, audit=${audit.passed ? 'passed' : 'warnings'})`,
		);
		return bundle;
	} catch (error) {
		printer.error(error instanceof Error ? error.message : String(error));
		writeTrace({
			type: 'error',
			elapsedMs: Math.round(performance.now() - t0),
			message: error instanceof Error ? error.message : String(error),
		});
		throw error;
	} finally {
		printer.flush();
	}
}
