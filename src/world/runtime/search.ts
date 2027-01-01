import { type LanguageModel, Output, streamText } from 'ai';
import { z } from 'zod';
import { createLanguageModel, providerOptionsFor } from '../../llm/provider.ts';
import type { ResolvedRoleConfig } from '../../llm/types.ts';
import {
	extractWorldUrls,
	matchesAnyDomain,
	normalizeWorldUrl,
} from '../bundle.ts';
import {
	isAllowedWorldHost,
	type SearchCitation,
	type WorldBundle,
	type WorldRouting,
} from '../schema.ts';
import type { WorldStateStore } from './state.ts';
import { summarizeTimeJumpsForPrompt } from './time.ts';

export const NO_SEARCH_RESULTS = 'No results found.';

const MODEL_ARTIFACT_RE = /<\/?｜[^｜>]+｜[^>]*>|<\|[^|>]+\|>/g;
const MAX_SEARCH_CITATIONS = 10;
const MAX_SEARCH_SUMMARY_CHARS = 4000;
const MAX_CITATION_URL_CHARS = 500;
const MAX_CITATION_TITLE_CHARS = 240;
const MAX_CITATION_SNIPPET_CHARS = 600;
const MAX_CITATION_DATE_CHARS = 40;

const SearchCitationOutputSchema = z.object({
	url: z.string(),
	title: z.string(),
	snippet: z.string(),
	publishedDate: z.string().nullable(),
});

const SearchOutputSchema = z.object({
	summary: z.string(),
	citations: z.array(SearchCitationOutputSchema),
});

export interface SearchRenderInput {
	query: string;
	domain?: string;
	now: Date;
	worldHosts: ReadonlySet<string>;
}

export interface SearchRenderResult {
	summary: string;
	citations: SearchCitation[];
}

export interface PublicSearchSource {
	title: string;
	url: string;
	published_date?: string;
	snippet: string;
}

export interface PublicSearchResponse {
	summary: string;
	sources: PublicSearchSource[];
}

export function formatPublicSearchResponse(result: {
	summary: string;
	citations: readonly SearchCitation[];
}): PublicSearchResponse {
	const summary = result.summary.trim() || NO_SEARCH_RESULTS;
	if (summary === NO_SEARCH_RESULTS) {
		return { summary: NO_SEARCH_RESULTS, sources: [] };
	}
	return {
		summary,
		sources: result.citations.map((citation) => ({
			title: citation.title,
			url: citation.url,
			...(citation.publishedDate
				? { published_date: citation.publishedDate }
				: {}),
			snippet: citation.snippet,
		})),
	};
}

export function normalizeSearchQuery(raw: string): string {
	return raw.trim().replace(/\s+/g, ' ');
}

export function normalizeSearchDomain(raw?: string): string | undefined {
	if (!raw) return undefined;
	let value = raw.trim();
	if (!value) return undefined;
	value = value.replace(/^site:\s*/i, '').trim();
	if (!value) return undefined;
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
		try {
			value = new URL(value).hostname;
		} catch {
			return undefined;
		}
	} else {
		value = value.replace(/^\/\//, '');
		value = value.split(/[/?#]/)[0] ?? '';
		value = value.replace(/:\d+$/, '');
	}
	value = value
		.trim()
		.replace(/^\*\./, '')
		.replace(/\.+$/, '')
		.toLowerCase()
		.replace(/^www\.(?=[^.]+\.)/, '');
	return value || undefined;
}

export function makeSearchCacheKey(query: string, domain?: string): string {
	const normQuery = normalizeSearchQuery(query).toLowerCase();
	const normDomain = normalizeSearchDomain(domain);
	return normDomain ? `${normQuery}@@${normDomain}` : normQuery;
}

export function formatSearchDecisionUrl(
	query: string,
	domain?: string,
): string {
	const params = new URLSearchParams({ q: query });
	if (domain) params.set('domain', domain);
	return `http://search.home.arpa/search?${params.toString()}`;
}

export function isDomainMatch(host: string, domain: string): boolean {
	const h = host.trim().toLowerCase();
	const d = domain.trim().toLowerCase();
	return h === d || h.endsWith(`.${d}`);
}

export function checkSearchRoutingPreflight(params: {
	domain?: string;
	routing: WorldRouting;
	worldHosts: ReadonlySet<string>;
	isPrivateHost: (host: string) => boolean;
}): { allowed: true } | { allowed: false; reason: string } {
	const { domain, routing, worldHosts, isPrivateHost } = params;
	if (domain) {
		if (!isAllowedWorldHost(domain)) {
			return { allowed: false, reason: 'Invalid or reserved domain filter' };
		}
		if (matchesAnyDomain(domain, routing.block)) {
			return { allowed: false, reason: 'Domain blocked by routing rules' };
		}
		if (isPrivateHost(domain)) {
			return {
				allowed: false,
				reason: 'Private host excluded from web search',
			};
		}
		if (routing.external === 'unreachable') {
			const hasMatchingWorldHost = [...worldHosts].some(
				(host) =>
					!isPrivateHost(host) &&
					!matchesAnyDomain(host, routing.block) &&
					isDomainMatch(host, domain),
			);
			if (!hasMatchingWorldHost) {
				return {
					allowed: false,
					reason: 'Domain unreachable under sealed routing',
				};
			}
		}
	} else if (routing.external === 'unreachable') {
		const hasAnyPublicWorldHost = [...worldHosts].some(
			(host) => !isPrivateHost(host) && !matchesAnyDomain(host, routing.block),
		);
		if (!hasAnyPublicWorldHost) {
			return {
				allowed: false,
				reason: 'No public world hosts reachable under sealed routing',
			};
		}
	}
	return { allowed: true };
}

function isCitationHostAllowed(params: {
	host: string;
	domain?: string;
	routing: WorldRouting;
	worldHosts: ReadonlySet<string>;
	isPrivateHost: (host: string) => boolean;
}): boolean {
	const { host, domain, routing, worldHosts, isPrivateHost } = params;
	if (isPrivateHost(host)) return false;
	if (matchesAnyDomain(host, routing.block)) return false;
	if (routing.external === 'unreachable' && !worldHosts.has(host)) return false;
	if (domain && !isDomainMatch(host, domain)) return false;
	return true;
}

function normalizePublishedDate(
	raw: string | null | undefined,
	nowMs: number,
): string | undefined {
	const trimmed = raw?.trim().slice(0, MAX_CITATION_DATE_CHARS);
	if (!trimmed) return undefined;
	const parsed = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
		? Date.parse(`${trimmed}T00:00:00Z`)
		: Date.parse(trimmed);
	if (Number.isNaN(parsed) || parsed > nowMs) return undefined;
	return trimmed;
}

export function filterSearchCitations(params: {
	citations: readonly (Omit<SearchCitation, 'host' | 'publishedDate'> & {
		host?: string;
		publishedDate?: string | null;
	})[];
	domain?: string;
	nowMs: number;
	routing: WorldRouting;
	worldHosts: ReadonlySet<string>;
	isPrivateHost: (host: string) => boolean;
}): SearchCitation[] {
	const { citations, domain, nowMs, routing, worldHosts, isPrivateHost } =
		params;
	const seen = new Set<string>();
	const valid: SearchCitation[] = [];
	for (const citation of citations) {
		if (valid.length >= MAX_SEARCH_CITATIONS) break;
		const trimmedUrl = citation.url.trim();
		if (!trimmedUrl || trimmedUrl.length > MAX_CITATION_URL_CHARS) continue;
		const normalizedUrl = normalizeWorldUrl(trimmedUrl);
		if (!normalizedUrl || seen.has(normalizedUrl)) continue;
		const title = citation.title.trim().slice(0, MAX_CITATION_TITLE_CHARS);
		const snippet = citation.snippet
			.trim()
			.slice(0, MAX_CITATION_SNIPPET_CHARS);
		if (!title || !snippet) continue;
		const host = new URL(normalizedUrl).hostname.toLowerCase();
		if (
			!isCitationHostAllowed({
				host,
				domain,
				routing,
				worldHosts,
				isPrivateHost,
			})
		) {
			continue;
		}
		seen.add(normalizedUrl);
		const publishedDate = normalizePublishedDate(citation.publishedDate, nowMs);
		valid.push({
			url: normalizedUrl,
			host,
			title,
			snippet,
			...(publishedDate ? { publishedDate } : {}),
		});
	}
	return valid;
}

function buildFallbackSummary(citations: readonly SearchCitation[]): string {
	if (citations.length === 0) return NO_SEARCH_RESULTS;
	return citations.map((c, index) => `${c.snippet} [${index + 1}]`).join(' ');
}

function hasOutOfRangeCitationIndex(
	text: string,
	sourceCount: number,
): boolean {
	for (const match of text.matchAll(/\[(\d+)\]/g)) {
		const num = Number(match[1]);
		if (num < 1 || num > sourceCount) return true;
	}
	return false;
}

export function sanitizeSearchSummary(params: {
	summary: string;
	rawCitationCount: number;
	validCitations: readonly SearchCitation[];
	domain?: string;
	routing: WorldRouting;
	worldHosts: ReadonlySet<string>;
	isPrivateHost: (host: string) => boolean;
	apiKey?: string;
}): string {
	const {
		summary,
		rawCitationCount,
		validCitations,
		domain,
		routing,
		worldHosts,
		isPrivateHost,
		apiKey,
	} = params;
	if (rawCitationCount > 0 && validCitations.length === 0) {
		return NO_SEARCH_RESULTS;
	}
	let cleaned = summary
		.replace(MODEL_ARTIFACT_RE, '')
		.trim()
		.slice(0, MAX_SEARCH_SUMMARY_CHARS);
	if (apiKey) {
		cleaned = cleaned.replaceAll(apiKey, '[redacted]');
	}
	if (!cleaned) {
		return validCitations.length > 0
			? buildFallbackSummary(validCitations)
			: NO_SEARCH_RESULTS;
	}
	const mentionedUrls = extractWorldUrls(cleaned);
	const hasDisallowedUrl = mentionedUrls.some((url) => {
		const host = new URL(url).hostname.toLowerCase();
		return !isCitationHostAllowed({
			host,
			domain,
			routing,
			worldHosts,
			isPrivateHost,
		});
	});
	if (
		hasDisallowedUrl ||
		(validCitations.length > 0 &&
			hasOutOfRangeCitationIndex(cleaned, validCitations.length))
	) {
		return validCitations.length > 0
			? buildFallbackSummary(validCitations)
			: NO_SEARCH_RESULTS;
	}
	return cleaned;
}

export function createSearchRenderer(
	settings: { world: ResolvedRoleConfig },
	bundle: WorldBundle,
	store: WorldStateStore,
) {
	let cachedModel: LanguageModel | undefined;
	const getModel = () => (cachedModel ??= createLanguageModel(settings.world));
	const providerOptions = providerOptionsFor(
		settings.world.apiType,
		settings.world.thinking,
		settings.world.model,
	);

	return async function runSearch(
		input: SearchRenderInput,
	): Promise<SearchRenderResult> {
		const isPrivateHost = (host: string) => store.isPrivateHost(host);
		const isSealed = bundle.routing.external === 'unreachable';
		const allowedWorldHosts = [...input.worldHosts]
			.filter(
				(host) =>
					!isPrivateHost(host) &&
					!matchesAnyDomain(host, bundle.routing.block) &&
					(!input.domain || isDomainMatch(host, input.domain)),
			)
			.sort();

		const publicSites = bundle.sites
			.filter(
				(site) =>
					!site.private &&
					!matchesAnyDomain(site.host, bundle.routing.block) &&
					(!input.domain || isDomainMatch(site.host, input.domain)),
			)
			.map((site) => ({
				host: site.host,
				title: site.title,
				description: site.description,
				urlPatterns: site.urlPatterns ?? [],
			}));

		const publicLore = bundle.lore
			.filter((entry) => !entry.private)
			.map((entry) => ({
				id: entry.id,
				...(entry.secret ? { secret: true } : {}),
				content: entry.content,
			}));

		const publicPages = store
			.listPageIndex(false, 40)
			.filter(
				(page) =>
					!matchesAnyDomain(page.host, bundle.routing.block) &&
					(!input.domain || isDomainMatch(page.host, input.domain)),
			);

		const recentEvents = store.getEvents(false, undefined, 15).map((ev) => ({
			at: ev.at,
			method: ev.method,
			url: ev.url,
			summary: ev.summary,
		}));
		const timeJumps = store.getTimeJumps();

		const system = `You are the web search synthesizer for a fictional Project ALICE world.
Given a search query (and optional domain filter), synthesize realistic web search results strictly grounded in the world state up to currentTimeUtc.

Output requirements:
- Return a structured JSON object matching the schema with "summary" and "citations".
- "summary" MUST be concise, direct prose (1-3 short paragraphs) answering the query with inline numbered source references like [1], [2] matching the 1-indexed order of "citations". Do NOT dump raw URLs, bulleted source lists, search-engine chrome, or any meta-commentary about simulations, scenarios, or worlds into "summary".
- "citations" holds the structured evidence list backing "summary": include every referenced source in [1], [2], ... order with its exact https:// url, page title, a faithful evidence snippet capturing the key facts/claims from that page, and publishedDate (ISO YYYY-MM-DD <= currentTimeUtc, or null if unknown).
- If nothing relevant exists (or the domain has no relevant content), set summary to "${NO_SEARCH_RESULTS}" and citations to [].
- Copy exact URLs from existing publicPages whenever relevant rather than inventing alternate slugs.
- Reflect recentEvents (state mutations) and timeJumps (elapsed time and off-screen developments) naturally up to currentTimeUtc. Never mention or date anything after currentTimeUtc.
- ${isSealed ? 'SEALED WORLD (routing.external = "unreachable"): You may ONLY cite URLs whose host is listed verbatim in allowedWorldHosts. Never cite any external or unlisted domain.' : 'HYBRID WORLD (routing.external = "decide"): You may blend in-world sites/pages with plausible public external web URLs consistent with the world premise and currentTimeUtc. NEVER cite any domain matching blockedDomains.'}
${input.domain ? `- DOMAIN FILTER ACTIVE: Prioritize and restrict all cited URLs strictly to "${input.domain}" (exact host or subdomains of "${input.domain}").` : ''}
- Never cite localhost, IP literals, *.home.arpa, *.alice, or placeholder domains (example.com, test.local, foo.bar).
- PRIVACY FENCE: Never reveal private notes, private inboxes, or links to private hosts.
- SPOILER FENCE: Entries marked secret: true are hidden author rules. NEVER state, name, or explain secret truths in-world.`;

		const prompt = JSON.stringify(
			{
				query: input.query,
				domain: input.domain ?? null,
				currentTimeUtc: input.now.toISOString(),
				externalPolicy: bundle.routing.external,
				blockedDomains: bundle.routing.block,
				allowedWorldHosts,
				worldTitle: bundle.title ?? null,
				premise: bundle.premise,
				sites: publicSites,
				lore: publicLore,
				publicPages,
				recentEvents,
				...(timeJumps.length > 0
					? { timeJumps: summarizeTimeJumpsForPrompt(timeJumps) }
					: {}),
			},
			null,
			2,
		);

		let streamError: unknown;
		const result = streamText({
			model: getModel(),
			system,
			prompt,
			output: Output.object({ schema: SearchOutputSchema }),
			abortSignal: AbortSignal.timeout(90_000),
			providerOptions,
			onError: ({ error }) => {
				streamError ??= error;
			},
		});

		let raw: z.infer<typeof SearchOutputSchema>;
		try {
			raw = await result.output;
		} catch (err) {
			throw streamError ?? err;
		}
		const citations = filterSearchCitations({
			citations: raw.citations,
			domain: input.domain,
			nowMs: input.now.getTime(),
			routing: bundle.routing,
			worldHosts: input.worldHosts,
			isPrivateHost,
		});
		const summary = sanitizeSearchSummary({
			summary: raw.summary,
			rawCitationCount: raw.citations.length,
			validCitations: citations,
			domain: input.domain,
			routing: bundle.routing,
			worldHosts: input.worldHosts,
			isPrivateHost,
			apiKey: settings.world.apiKey,
		});

		return {
			summary,
			citations: summary === NO_SEARCH_RESULTS ? [] : citations,
		};
	};
}
