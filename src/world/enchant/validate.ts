import * as cheerio from 'cheerio';
import {
	extractWorldHosts,
	extractWorldUrls,
	matchesAnyDomain,
	normalizeWorldUrl,
} from '../bundle.ts';
import {
	HomeFileSchema,
	type SeedPage,
	SeedPageSchema,
	type SiteBlueprint,
	SiteBlueprintSchema,
	WorldRoutingSchema,
	type WorldSource,
} from '../schema.ts';
import type { DraftState } from './types.ts';

export function stripHtmlText(body: string, contentType: string): string {
	if (!contentType.toLowerCase().includes('html')) return body;
	const $ = cheerio.load(body);
	$('style, script, noscript, svg').remove();
	return $.root().text().replace(/\s+/g, ' ').trim();
}

export function buildDraftSnapshot(draft: DraftState) {
	return {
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
	};
}

export function buildMinimalManifest(source: WorldSource, draft: DraftState) {
	return {
		now: source.now,
		premise: source.premise,
		routing: draft.routing,
		sites: draft.sites.map((s) => ({
			host: s.host,
			private: Boolean(s.private),
		})),
		loreIds: draft.lore.map((l) => ({
			id: l.id,
			private: Boolean(l.private),
			secret: Boolean(l.secret),
		})),
		homeFiles: draft.home.map((f) => f.name),
		pageUrls: draft.pages.map((p) => p.url),
	};
}

export function validateDraft(
	draft: DraftState,
	nowMs: number,
): { ok: boolean; errors: string[]; warnings: string[] } {
	const errors: string[] = [];
	const warnings: string[] = [];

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
	const isExplicitExternal = (host: string) =>
		matchesAnyDomain(host, draft.routing.passthrough) ||
		matchesAnyDomain(host, draft.routing.augment) ||
		matchesAnyDomain(host, draft.routing.block);

	for (const host of siteByHost.keys()) {
		if (isExplicitExternal(host)) {
			errors.push(
				`SiteBlueprint host "${host}" conflicts with explicit external routing rules.`,
			);
		}
	}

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
		if (isExplicitExternal(host)) {
			errors.push(
				`Seed page "${normalized}" conflicts with explicit external routing rules for host "${host}".`,
			);
		} else if (!siteByHost.has(host)) {
			warnings.push(
				`Seed page host "${host}" has no SiteBlueprint; consider adding one with upsert_site.`,
			);
		}
	}

	for (const url of homeLinkedUrls) {
		const linkHost = new URL(url).hostname;
		if (isExplicitExternal(linkHost)) continue;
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
