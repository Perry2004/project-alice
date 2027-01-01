import { randomUUID } from 'node:crypto';
import { createLogger, sanitizeLogUrl } from '../../logger.ts';
import type { SearchStub } from '../schema.ts';
import type { WorldRuntime } from './request.ts';
import {
	checkSearchRoutingPreflight,
	formatPublicSearchResponse,
	formatSearchDecisionUrl,
	makeSearchCacheKey,
	NO_SEARCH_RESULTS,
	normalizeSearchDomain,
	normalizeSearchQuery,
	type PublicSearchResponse,
} from './search.ts';

const log = createLogger('world:search');

const EMPTY_SEARCH_RESPONSE: PublicSearchResponse = {
	summary: NO_SEARCH_RESULTS,
	sources: [],
};

export async function executeWorldSearch(
	rt: WorldRuntime,
	input: { query: string; domain?: string },
): Promise<PublicSearchResponse & { cacheHit: boolean }> {
	const startedAt = performance.now();
	const reqId = randomUUID().slice(0, 8);
	const query = normalizeSearchQuery(input.query);
	const domain = normalizeSearchDomain(input.domain);
	const decisionUrl = formatSearchDecisionUrl(query, domain);

	const recordSearchDecision = (
		action: 'generate' | 'unreachable',
		source: 'cache' | 'rule' | 'decision_model',
		reason: string,
		bodyText: string,
		responseSummary?: string,
		status = 200,
	) => {
		const durationMs = Math.round(performance.now() - startedAt);
		const at = rt.clock.now().toISOString();
		const turnIndex = rt.getActiveTurnIndex();
		rt.store.recordDecision({
			at,
			method: 'SEARCH',
			url: decisionUrl,
			action,
			source,
			reason,
			durationMs,
			...(turnIndex !== undefined ? { turnIndex } : {}),
			response: {
				status,
				contentType: 'application/json; charset=utf-8',
				title: query || 'web_search',
				body: bodyText,
				origin: 'generate',
				...(responseSummary ? { summary: responseSummary } : {}),
			},
		});
		rt.onActivity?.({
			phase: 'done',
			id: reqId,
			at,
			method: 'SEARCH',
			url: decisionUrl,
			action,
			source,
			durationMs,
			reason,
		});
		if (!rt.settings.interactive && source !== 'cache') {
			log.info(
				{
					action,
					source,
					method: 'SEARCH',
					url: sanitizeLogUrl(decisionUrl),
					durationMs,
				},
				'World search decision',
			);
		}
	};

	if (!query) {
		return { ...EMPTY_SEARCH_RESPONSE, cacheHit: false };
	}

	if (rt.bundle.routing.search === false) {
		recordSearchDecision(
			'unreachable',
			'rule',
			'Web search disabled by routing rules',
			JSON.stringify(EMPTY_SEARCH_RESPONSE, null, 2),
		);
		return { ...EMPTY_SEARCH_RESPONSE, cacheHit: false };
	}

	const preflight = checkSearchRoutingPreflight({
		domain,
		routing: rt.bundle.routing,
		worldHosts: rt.worldHosts,
		isPrivateHost: (h) => rt.store.isPrivateHost(h),
	});
	if (!preflight.allowed) {
		recordSearchDecision(
			'unreachable',
			'rule',
			preflight.reason,
			JSON.stringify(EMPTY_SEARCH_RESPONSE, null, 2),
		);
		return { ...EMPTY_SEARCH_RESPONSE, cacheHit: false };
	}

	const cacheKey = makeSearchCacheKey(query, domain);
	const cached = rt.store.getCachedSearch(cacheKey);
	if (cached) {
		const payload = formatPublicSearchResponse(cached);
		recordSearchDecision(
			'generate',
			'cache',
			'Search cache hit',
			JSON.stringify(payload, null, 2),
			`${payload.sources.length} source(s)`,
		);
		return { ...payload, cacheHit: true };
	}

	return rt.clock.wait(async () => {
		const invalidationBefore = rt.store.getSearchInvalidationToken();
		const now = rt.clock.now();
		rt.onActivity?.({
			phase: 'stage',
			id: reqId,
			method: 'SEARCH',
			url: decisionUrl,
			stage: 'searching',
		});
		try {
			const rendered = await rt.search({
				query,
				domain,
				now,
				worldHosts: rt.worldHosts,
			});
			const at = rt.clock.now().toISOString();
			const stubs: SearchStub[] = rendered.citations.map((citation) => ({
				url: citation.url,
				host: citation.host,
				title: citation.title,
				snippet: citation.snippet,
				...(citation.publishedDate
					? { publishedDate: citation.publishedDate }
					: {}),
				query,
				at,
			}));
			if (rt.store.getSearchInvalidationToken() === invalidationBefore) {
				rt.store.recordSearch(
					{
						key: cacheKey,
						query,
						...(domain ? { domain } : {}),
						summary: rendered.summary,
						citations: rendered.citations,
						at,
					},
					stubs,
				);
			}
			const payload = formatPublicSearchResponse(rendered);
			const detail = `${payload.sources.length} source(s)`;
			recordSearchDecision(
				'generate',
				'decision_model',
				detail,
				JSON.stringify(payload, null, 2),
				detail,
			);
			return { ...payload, cacheHit: false };
		} catch (err) {
			const rawReason = err instanceof Error ? err.message : String(err);
			const reason = rt.settings.world.apiKey
				? rawReason.replaceAll(rt.settings.world.apiKey, '[redacted]')
				: rawReason;
			recordSearchDecision(
				'unreachable',
				'decision_model',
				reason,
				JSON.stringify({ error: 'Search service temporarily unavailable.' }),
				undefined,
				503,
			);
			throw err;
		}
	});
}
