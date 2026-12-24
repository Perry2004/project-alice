import { generateText, Output, stepCountIs, tool } from 'ai';
import { z } from 'zod';
import {
	type EnrichConfig,
	openaiProviderOptions,
	responsesModel,
} from '../config.ts';
import {
	extractWorldHosts,
	extractWorldUrls,
	loadWorldSource,
	normalizeWorldUrl,
	rewriteHttpsWorldLinks,
	saveBundle,
} from './bundle.ts';
import {
	type HomeFile,
	HomeFileSchema,
	type LoreEntry,
	LoreEntrySchema,
	type SeedPage,
	SeedPageSchema,
	type WorldBundle,
	WorldBundleSchema,
	WorldHostSchema,
} from './schema.ts';

interface DraftState {
	privateHosts: string[];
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

	// Check locked user lore preserved
	const loreIds = new Set(draft.lore.map((l) => l.id));
	for (const id of lockedLoreIds) {
		if (!loreIds.has(id)) {
			errors.push(`Locked user lore entry "${id}" is missing.`);
		}
	}

	// Validate privateHosts
	const privateHostSet = new Set<string>();
	for (const host of draft.privateHosts) {
		const parsed = WorldHostSchema.safeParse(host);
		if (!parsed.success) {
			errors.push(
				`Invalid private host "${host}": must be a valid website domain.`,
			);
		} else {
			privateHostSet.add(parsed.data);
		}
	}

	// Validate home files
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

	// Validate seed pages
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
	}

	// Ensure all URLs linked from home files resolve to seed pages
	for (const url of homeLinkedUrls) {
		if (!pageMap.has(url)) {
			errors.push(
				`URL "${url}" linked from a home file has no pre-rendered seed page.`,
			);
		}
	}

	// Check links inside seed pages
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

	// Check if there are private lore entries but no privateHosts declared
	const hasPrivateLore = draft.lore.some((l) => l.private);
	if (hasPrivateLore && privateHostSet.size === 0) {
		warnings.push(
			'World has private lore entries, but privateHosts is empty. Verify if signed-in hosts should be listed.',
		);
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
				'consistency',
			]),
			description: z.string(),
		}),
	),
});

export async function runEnrich(settings: EnrichConfig): Promise<WorldBundle> {
	const { source, sourceHash } = loadWorldSource(settings.worldPath);
	const nowMs = Date.parse(source.now);
	const lockedLoreIds = new Set(source.lore.map((entry) => entry.id));

	const draft: DraftState = {
		privateHosts: [],
		lore: source.lore.map((entry) => ({ ...entry })),
		home: [],
		pages: [],
	};

	const model = responsesModel(settings, settings.enrichModel);
	const providerOptions = openaiProviderOptions(settings.thinking);

	const tools = {
		inspect_draft: tool({
			description:
				'Inspect the current source world and in-memory draft bundle state.',
			inputSchema: z.object({}),
			execute: async () => ({
				title: source.title ?? null,
				now: source.now,
				privateHosts: draft.privateHosts,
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
					summary: p.summary,
					factsCount: p.facts.length,
					linksCount: p.links.length,
				})),
			}),
		}),

		set_private_hosts: tool({
			description:
				'Set the list of website hostnames that represent private/signed-in services (e.g. webmail or private portals). Public sites will be fenced from private lore.',
			inputSchema: z.object({
				hosts: z.array(z.string()),
			}),
			execute: async ({ hosts }) => {
				const parsed: string[] = [];
				for (const host of hosts) {
					const res = WorldHostSchema.safeParse(host);
					if (!res.success) {
						return { ok: false, error: `Invalid website host: ${host}` };
					}
					if (!parsed.includes(res.data)) parsed.push(res.data);
				}
				draft.privateHosts = parsed;
				return { ok: true, privateHosts: draft.privateHosts };
			},
		}),

		upsert_lore: tool({
			description:
				'Add or update an enriched lore entry (e.g. domain map, recurring characters, site structure, local conventions). User-authored lore IDs from world.yaml are locked and cannot be modified.',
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
				'Create or update a file in /home/alice/ (plain safe filename, no AGENTS.md/CLAUDE.md, valid ISO UTC asOf <= now and obeying any editing cutoff in the premise/lore).',
			inputSchema: z.object({
				name: z.string(),
				text: z.string(),
				asOf: z.string(),
			}),
			execute: async ({ name, text, asOf }) => {
				const cleanText = rewriteHttpsWorldLinks(text);
				const parsed = HomeFileSchema.safeParse({
					name,
					text: cleanText,
					asOf,
				});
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
				'Create or update a pre-rendered canonical seed page (HTML, JSON, plain text, etc.) on a mocked website domain, along with its summary, established facts, and outgoing links.',
			inputSchema: z.object({
				url: z.string(),
				status: z.union([z.literal(200), z.literal(404)]).default(200),
				contentType: z.string().default('text/html; charset=utf-8'),
				body: z.string(),
				summary: z.string(),
				facts: z.array(z.string()),
				links: z.array(z.string()).default([]),
			}),
			execute: async ({
				url,
				status,
				contentType,
				body,
				summary,
				facts,
				links,
			}) => {
				const normalizedUrl = normalizeWorldUrl(url);
				if (!normalizedUrl) {
					return {
						ok: false,
						error: `URL "${url}" must be a valid http(s) website URL (not localhost, IP, or *.alice).`,
					};
				}
				const cleanBody = rewriteHttpsWorldLinks(body);
				const mergedLinks = new Set<string>();
				for (const link of links) {
					const norm = normalizeWorldUrl(link);
					if (norm) mergedLinks.add(norm);
				}
				for (const link of extractWorldUrls(cleanBody)) {
					mergedLinks.add(link);
				}
				mergedLinks.delete(normalizedUrl);

				const candidate: SeedPage = {
					url: normalizedUrl,
					status,
					contentType,
					body: cleanBody,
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

	const systemPrompt = `You are the offline world enrichment architect for Project ALICE.
Your job is to compile a minimal world.yaml source into a rich, coherent, immutable world bundle.

Rules:
1. Establish realistic, consistent website domains (ordinary domains like .org, .gov, .net, etc. — never *.alice or localhost; always emit http:// links so guest HTTP clients work across any scenario date). Declare any private/signed-in service hostnames via set_private_hosts.
2. Add helpful enriched lore entries (e.g. a domain directory, recurring town details, site layouts, local conventions) via upsert_lore. Never attempt to modify user-authored lore entries.
3. Materialize appropriate /home/alice/* files via upsert_home_file when the premise calls for them:
   - Strictly obey any editing cutoff timestamp in the premise or lore (both in file asOf timestamps and in file contents: no hindsight, no knowledge of later messages or events).
   - Never store offline copies or previews of web content in local files; put links/bookmarks instead.
   - Use plain safe filenames; never create AGENTS.md or CLAUDE.md.
4. Author pre-rendered canonical seed pages via upsert_seed_page for every bookmarked/entry URL linked from home files (and any key public entry pages).
   - Render authentic, idiomatic, realistic HTML (or JSON/text where appropriate) in each site's own voice.
   - Use explicit absolute ISO dates (YYYY-MM-DD) for historical records and deadlines.
   - PRIVACY FENCE: Public pages (hosts not in privateHosts) must NEVER contain any private lore, personal messages, or links to private hosts.
   - SPOILER FENCE: Entries marked secret: true are hidden author truth. NEVER state, name, or explain secret truths in-world in any home file or web page. Show only ordinary, mundane surface records and subtle artifacts.
   - Provide concise, accurate summary and facts for each seed page so runtime rendering stays consistent.
5. Always call validate_bundle before finishing and fix every reported error.`;

	const userPrompt = `Enrich the following world source into a complete draft bundle.

Title: ${source.title ?? '(untitled)'}
Now: ${source.now}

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

	console.error(
		`Enriching ${settings.worldPath} with ${settings.enrichModel}...`,
	);
	const t0 = performance.now();

	await generateText({
		model,
		system: systemPrompt,
		prompt: userPrompt,
		tools,
		stopWhen: stepCountIs(40),
		providerOptions,
	});

	// Final semantic spoiler/privacy/chronology verification
	async function runSemanticAudit() {
		const secretLore = draft.lore.filter((l) => l.secret);
		const privateLore = draft.lore.filter((l) => l.private);
		const auditRes = await generateText({
			model,
			system: `You are a strict semantic auditor for a Project ALICE world bundle.
Inspect every home file and seed page against the world's secret lore, private lore, and chronology cutoffs.
Flag an issue ONLY for concrete violations:
- secret_spoiler: a secret: true truth is stated outright, named, or explained in-world (e.g. stating that human activity ceased, everyone vanished, or naming the scenario). Ordinary subtle surface details (like unreturned messages, unchanged cameras, automated schedules) are EXPECTED and NOT spoilers.
- privacy_leak: private: true lore or personal inbox details appear on a public page (a page whose host is NOT in privateHosts).
- chronology_cutoff: a home file has content or timestamp from after its stated editing cutoff (e.g. mentioning items/messages only sent after 2026-12-13T11:30:00Z).
- consistency: major factual contradiction against the lore (wrong date, wrong time, wrong name).`,
			prompt: JSON.stringify(
				{
					now: source.now,
					premise: source.premise,
					privateHosts: draft.privateHosts,
					secretLore,
					privateLore,
					publicLore: draft.lore.filter((l) => !l.secret && !l.private),
					home: draft.home,
					pages: draft.pages.map((p) => ({
						url: p.url,
						isPrivateHost: draft.privateHosts.includes(new URL(p.url).hostname),
						status: p.status,
						contentType: p.contentType,
						body: p.body,
						summary: p.summary,
						facts: p.facts,
					})),
				},
				null,
				2,
			),
			output: Output.object({ schema: SemanticAuditSchema }),
			providerOptions,
		});
		return auditRes.output;
	}

	let audit = await runSemanticAudit();
	if (!audit.passed && audit.issues.length > 0) {
		console.error(
			`Semantic audit found ${audit.issues.length} issue(s); running repair pass...`,
		);
		await generateText({
			model,
			system: systemPrompt,
			prompt: `${userPrompt}\n\nCurrent draft:\n${JSON.stringify(draft)}\n\nThe semantic audit flagged these issues in your draft bundle:\n${JSON.stringify(audit.issues, null, 2)}\n\nFix every flagged issue using your tools, then call validate_bundle to verify zero errors.`,
			tools,
			stopWhen: stepCountIs(20),
			providerOptions,
		});
		audit = await runSemanticAudit();
	}

	const finalCheck = validateDraft(draft, nowMs, lockedLoreIds);
	if (!finalCheck.ok) {
		throw Error(
			`Bundle failed deterministic validation:\n${finalCheck.errors.join('\n')}`,
		);
	}
	if (!audit.passed && audit.issues.length > 0) {
		console.error(
			`Warning: semantic audit still noted ${audit.issues.length} item(s): ${audit.issues.map((i) => `[${i.category}] ${i.location}: ${i.description}`).join('; ')}`,
		);
	}

	const bundle: WorldBundle = WorldBundleSchema.parse({
		version: 1,
		sourceHash,
		builtAt: new Date().toISOString(),
		builderModel: settings.enrichModel,
		title: source.title,
		now: source.now,
		premise: source.premise,
		privateHosts: draft.privateHosts,
		lore: draft.lore,
		home: draft.home,
		pages: draft.pages,
	});

	saveBundle(settings.outPath, bundle);
	const elapsedSec = ((performance.now() - t0) / 1000).toFixed(1);
	console.error(
		`Wrote bundle ${settings.outPath} in ${elapsedSec}s (${bundle.lore.length} lore, ${bundle.home.length} home files, ${bundle.pages.length} seed pages, ${bundle.privateHosts.length} private host(s), audit=${audit.passed ? 'passed' : 'warnings'}).`,
	);
	return bundle;
}
