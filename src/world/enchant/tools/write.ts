import { tool } from 'ai';
import { z } from 'zod';
import { isHtmlContentType } from '../../../gateway/fetch.ts';
import {
	applySiteShell,
	extractWorldUrls,
	matchesAnyDomain,
	normalizeWorldUrl,
} from '../../bundle.ts';
import {
	findHomePathConflicts,
	HomeFileSchema,
	LoreEntrySchema,
	type SeedPage,
	SeedPageSchema,
	SiteBlueprintSchema,
	WorldRoutingSchema,
	type WorldSource,
} from '../../schema.ts';
import type { DraftState } from '../types.ts';
import { validateDraft } from '../validate.ts';

interface WriteToolDeps {
	source: WorldSource;
	nowMs: number;
	draft: DraftState;
	recordChange: (item: string) => void;
}

function isExplicitExternalHost(draft: DraftState, host: string): boolean {
	return (
		matchesAnyDomain(host, draft.routing.passthrough) ||
		matchesAnyDomain(host, draft.routing.augment) ||
		matchesAnyDomain(host, draft.routing.block)
	);
}

function upsertByKey<T>(list: T[], item: T, match: (other: T) => boolean) {
	const idx = list.findIndex(match);
	if (idx >= 0) list[idx] = item;
	else list.push(item);
}

function createSeedPageTools({ draft, recordChange }: WriteToolDeps) {
	return {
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
				if (isExplicitExternalHost(draft, host)) {
					return {
						ok: false,
						error: `Host "${host}" is governed by explicit external routing rules and cannot have a seed page.`,
					};
				}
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
				upsertByKey(draft.pages, parsed.data, (p) => p.url === parsed.data.url);
				recordChange(`upsert_seed_page ${parsed.data.url}`);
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
				if (before !== draft.pages.length) {
					recordChange(`delete_seed_page ${normalized}`);
				}
				return { ok: true, removed: before - draft.pages.length };
			},
		}),
	};
}

export function createWriteTools(deps: WriteToolDeps) {
	const { source, nowMs, draft, recordChange } = deps;

	return {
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
					search: source.routing?.search ?? draft.routing.search,
					passthrough: source.routing?.passthrough ?? input.passthrough,
					augment: source.routing?.augment ?? input.augment,
					block: source.routing?.block ?? input.block,
				});
				if (!merged.success) {
					return { ok: false, error: merged.error.message };
				}
				draft.routing = merged.data;
				recordChange(`set_routing external=${draft.routing.external}`);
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
				if (isExplicitExternalHost(draft, parsed.data.host)) {
					return {
						ok: false,
						error: `Host "${parsed.data.host}" is governed by explicit external routing rules and cannot have a SiteBlueprint.`,
					};
				}
				upsertByKey(
					draft.sites,
					parsed.data,
					(s) => s.host === parsed.data.host,
				);
				recordChange(`upsert_site ${parsed.data.host}`);
				return {
					ok: true,
					host: parsed.data.host,
					totalSites: draft.sites.length,
				};
			},
		}),

		upsert_lore: tool({
			description:
				'Add or update a lore entry (e.g. domain directory, recurring details, local conventions, or refining/expanding user-authored lore while preserving its core intent).',
			inputSchema: z.object({
				id: z.string(),
				content: z.string(),
				private: z.boolean().optional(),
				secret: z.boolean().optional(),
			}),
			execute: async (entry) => {
				const parsed = LoreEntrySchema.safeParse(entry);
				if (!parsed.success) {
					return { ok: false, error: parsed.error.message };
				}
				upsertByKey(draft.lore, parsed.data, (l) => l.id === parsed.data.id);
				recordChange(`upsert_lore ${parsed.data.id}`);
				return { ok: true, id: parsed.data.id, totalLore: draft.lore.length };
			},
		}),

		upsert_home_file: tool({
			description:
				'Create or update a file or empty directory in the guest home directory ($HOME-relative path; subdirectories like "notes/journal.md" and dotfiles like ".bashrc" or ".pi/agent/AGENTS.md" are allowed; end name with "/" and pass empty text "" to create an empty directory; ".pi/agent/models.json", ".pi/agent/extensions/web-search.ts", and ".pi/sessions/*" are reserved by ALICE; valid ISO UTC asOf <= now obeying any editing cutoff). Use https:// links.',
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
				const candidateHome = [
					...draft.home.filter((f) => f.name !== parsed.data.name),
					parsed.data,
				];
				const conflicts = findHomePathConflicts(candidateHome);
				if (conflicts.length > 0) {
					return { ok: false, error: conflicts.join(' ') };
				}
				upsertByKey(
					draft.home,
					parsed.data,
					(f) => f.name === parsed.data.name,
				);
				recordChange(`upsert_home_file ${parsed.data.name}`);
				return {
					ok: true,
					name: parsed.data.name,
					totalHome: draft.home.length,
				};
			},
		}),

		delete_home_file: tool({
			description:
				'Delete a home file or directory entry from the draft bundle by its $HOME-relative path.',
			inputSchema: z.object({ name: z.string() }),
			execute: async ({ name }) => {
				const before = draft.home.length;
				draft.home = draft.home.filter((f) => f.name !== name);
				if (before !== draft.home.length) {
					recordChange(`delete_home_file ${name}`);
				}
				return { ok: true, removed: before - draft.home.length };
			},
		}),

		...createSeedPageTools(deps),

		validate_bundle: tool({
			description:
				'Run deterministic validation checks on the current draft bundle.',
			inputSchema: z.object({}),
			execute: async () => validateDraft(draft, nowMs),
		}),
	};
}
