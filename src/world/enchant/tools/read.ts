import { tool } from 'ai';
import { z } from 'zod';
import { normalizeWorldUrl } from '../../bundle.ts';
import type { WorldSource } from '../../schema.ts';
import type { DraftState } from '../types.ts';
import { stripHtmlText } from '../validate.ts';

export function createReadTools(deps: {
	source: WorldSource;
	draft: DraftState;
}) {
	const { source, draft } = deps;

	return {
		inspect_draft: tool({
			description:
				'Inspect the in-memory draft bundle. Use section="index" for the manifest, or section="sites"|"lore"|"home"|"pages" (optionally filtered by keys) to read full un-truncated contents.',
			inputSchema: z.object({
				section: z
					.enum(['index', 'sites', 'lore', 'home', 'pages'])
					.default('index'),
				keys: z
					.array(z.string())
					.optional()
					.describe(
						'Optional host(s), lore id(s), home filename(s), or seed page URL(s) to fetch. Omit to return all items in that section.',
					),
			}),
			execute: async ({ section, keys }) => {
				const keySet =
					keys && keys.length > 0 ? new Set(keys.map((k) => k.trim())) : null;
				const privateHosts = new Set(
					draft.sites.filter((s) => s.private).map((s) => s.host),
				);
				switch (section) {
					case 'sites': {
						const items = keySet
							? draft.sites.filter((s) => keySet.has(s.host))
							: draft.sites;
						return {
							sites: items.map((s) => ({
								host: s.host,
								title: s.title,
								description: s.description,
								voice: s.voice,
								private: Boolean(s.private),
								urlPatterns: s.urlPatterns,
								hasShell: Boolean(s.shell),
							})),
						};
					}
					case 'lore': {
						const items = keySet
							? draft.lore.filter((l) => keySet.has(l.id))
							: draft.lore;
						return {
							lore: items.map((l) => ({
								id: l.id,
								private: Boolean(l.private),
								secret: Boolean(l.secret),
								content: l.content,
							})),
						};
					}
					case 'home': {
						const items = keySet
							? draft.home.filter((f) => keySet.has(f.name))
							: draft.home;
						return { home: items };
					}
					case 'pages': {
						const normalizedKeys = keySet
							? new Set([...keySet].map((k) => normalizeWorldUrl(k) ?? k))
							: null;
						const items = normalizedKeys
							? draft.pages.filter((p) => normalizedKeys.has(p.url))
							: draft.pages;
						return {
							pages: items.map((p) => ({
								url: p.url,
								isPrivateHost: privateHosts.has(new URL(p.url).hostname),
								status: p.status,
								contentType: p.contentType,
								title: p.title ?? null,
								summary: p.summary,
								facts: p.facts,
								links: p.links,
								text: stripHtmlText(p.body, p.contentType),
							})),
						};
					}
					default:
						return {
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
								isPrivateHost: privateHosts.has(new URL(p.url).hostname),
								status: p.status,
								contentType: p.contentType,
								title: p.title ?? null,
								summary: p.summary,
								factsCount: p.facts.length,
								linksCount: p.links.length,
							})),
						};
				}
			},
		}),

		search_draft: tool({
			description:
				'Case-insensitive search across all lore entries, home files, and seed pages (text, titles, summaries, facts). Useful for cross-checking dates, names, policy numbers, and thread IDs.',
			inputSchema: z.object({
				query: z.string().min(1),
			}),
			execute: async ({ query }) => {
				const q = query.trim().toLowerCase();
				const matches: Array<{ location: string; snippet: string }> = [];
				const pushMatch = (location: string, text: string) => {
					const idx = text.toLowerCase().indexOf(q);
					if (idx < 0 || matches.length >= 40) return;
					const start = Math.max(0, idx - 80);
					const end = Math.min(text.length, idx + q.length + 120);
					matches.push({
						location,
						snippet: text.slice(start, end).replace(/\s+/g, ' ').trim(),
					});
				};
				for (const l of draft.lore) {
					pushMatch(`lore:${l.id}`, l.content);
				}
				for (const f of draft.home) {
					pushMatch(`home:${f.name}`, `${f.asOf}\n${f.text}`);
				}
				for (const p of draft.pages) {
					const bodyText = stripHtmlText(p.body, p.contentType);
					const combined = [
						p.title ?? '',
						p.summary,
						...p.facts,
						bodyText,
					].join(' | ');
					pushMatch(`page:${p.url}`, combined);
				}
				return { query, matchCount: matches.length, matches };
			},
		}),
	};
}
