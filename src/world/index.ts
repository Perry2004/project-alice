import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { WorldRequest, WorldResponse } from '../gateway/index.ts';
import { createLogger, sanitizeLogUrl } from '../logger.ts';
import { matchesAnyDomain, normalizeWorldUrl } from './bundle.ts';
import { createAugmenter } from './runtime/augment.ts';
import { Clock } from './runtime/clock.ts';
import { MutationLock } from './runtime/lock.ts';
import { createRenderer } from './runtime/renderer.ts';
import {
	addDiscoveredWorldHosts,
	executeRoutedRequest,
	isExternalRuleHost,
	type RequestOutcomeFns,
	toHttpResponse,
	type WorldActivityEvent,
	type WorldRuntime,
} from './runtime/request.ts';
import { createDecisionRouter } from './runtime/router.ts';
import {
	createSearchRenderer,
	makeSearchCacheKey,
	NO_SEARCH_RESULTS,
	normalizeSearchDomain,
	normalizeSearchQuery,
	type PublicSearchResponse,
} from './runtime/search.ts';
import { executeWorldSearch } from './runtime/searchExecutor.ts';
import { WorldStateStore } from './runtime/state.ts';
import type {
	SiteBlueprint,
	TimeJumpRecord,
	TurnTiming,
	WorldBundle,
} from './schema.ts';

export type {
	WorldActivityEvent,
	WorldActivityStage,
} from './runtime/request.ts';

const log = createLogger('world');

function randomInt(min: number, max: number): number {
	return min + Math.floor(Math.random() * (max - min + 1));
}

function collectInitialWorldHosts(
	bundle: WorldBundle,
	sitesByHost: Map<string, SiteBlueprint>,
): Set<string> {
	const worldHosts = new Set<string>(sitesByHost.keys());
	addDiscoveredWorldHosts(bundle, worldHosts, bundle.premise);
	for (const entry of bundle.lore) {
		addDiscoveredWorldHosts(bundle, worldHosts, entry.content);
	}
	for (const file of bundle.home) {
		addDiscoveredWorldHosts(bundle, worldHosts, file.text);
	}
	for (const page of bundle.pages) {
		const norm = normalizeWorldUrl(page.url);
		if (norm) {
			const pageHost = new URL(norm).hostname;
			if (!isExternalRuleHost(bundle, pageHost)) worldHosts.add(pageHost);
		}
		addDiscoveredWorldHosts(bundle, worldHosts, page.body);
		if (bundle.routing.external === 'unreachable') {
			for (const link of page.links) {
				const normLink = normalizeWorldUrl(link);
				if (normLink) {
					const linkHost = new URL(normLink).hostname;
					if (!isExternalRuleHost(bundle, linkHost)) worldHosts.add(linkHost);
				}
			}
		}
	}
	return worldHosts;
}

function restoreVisitedState(
	store: WorldStateStore,
	bundle: WorldBundle,
	worldHosts: Set<string>,
	seenInRun: Set<string>,
): void {
	for (const url of store.listVisitedUrls()) {
		seenInRun.add(url);
	}
	for (const host of store.getDiscoveredHosts()) {
		if (!isExternalRuleHost(bundle, host)) {
			worldHosts.add(host);
		}
	}
	const backfilled: string[] = [];
	for (const page of store.listAllPages()) {
		if (page.origin === 'seed') continue;
		seenInRun.add(page.url);
		if (
			page.origin === 'generate' &&
			bundle.routing.external === 'unreachable' &&
			!isExternalRuleHost(bundle, page.host) &&
			!worldHosts.has(page.host)
		) {
			worldHosts.add(page.host);
			backfilled.push(page.host);
		}
		if (page.origin === 'generate') {
			backfilled.push(
				...addDiscoveredWorldHosts(bundle, worldHosts, page.body),
			);
		}
	}
	if (backfilled.length > 0) {
		store.addDiscoveredHosts(backfilled);
	}
}

async function waitSyntheticLatency(
	clock: Clock,
	isRepeatHit: boolean,
): Promise<void> {
	const latencyMs = isRepeatHit ? randomInt(50, 150) : randomInt(150, 600);
	const deadline = clock.now().getTime() + latencyMs;
	let remaining = latencyMs;
	while (remaining > 0) {
		await delay(remaining);
		remaining = deadline - clock.now().getTime();
	}
}

async function executeWorldRequest(
	rt: WorldRuntime,
	req: WorldRequest,
	href: string,
): Promise<WorldResponse | undefined> {
	const startedAt = performance.now();
	const reqId = randomUUID().slice(0, 8);
	const method = req.method.toUpperCase();
	const isGet = method === 'GET' || method === 'HEAD';
	const host = new URL(href).hostname.toLowerCase();
	const hostEpoch = rt.mutationEpoch.get(host) ?? 0;
	const cacheEpoch = rt.getCacheEpoch();

	const outcome: RequestOutcomeFns = {
		emitStage: (stage) => {
			rt.onActivity?.({ phase: 'stage', id: reqId, method, url: href, stage });
		},
		finish: (action, source, reason, response) => {
			const durationMs = Math.round(performance.now() - startedAt);
			const at = rt.clock.now().toISOString();
			const turnIndex = rt.getActiveTurnIndex();
			rt.store.recordDecision({
				at,
				method,
				url: href,
				action,
				source,
				reason,
				durationMs,
				...(turnIndex !== undefined ? { turnIndex } : {}),
				...(response ? { response } : {}),
			});
			rt.onActivity?.({
				phase: 'done',
				id: reqId,
				at,
				method,
				url: href,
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
						method,
						url: sanitizeLogUrl(href),
						durationMs,
					},
					'World routing decision',
				);
			}
		},
	};

	if (
		!rt.worldHosts.has(host) &&
		(rt.bundle.routing.external === 'unreachable' ||
			matchesAnyDomain(host, rt.bundle.routing.block))
	) {
		outcome.finish('unreachable', 'rule', 'Blocked by routing rules');
		return undefined;
	}

	if (isGet) {
		const cached = rt.store.getPage(href);
		if (cached) {
			outcome.finish('passthrough', 'cache');
			return toHttpResponse(cached);
		}
		const cachedStatic = rt.staticCache.get(href);
		if (cachedStatic) {
			outcome.finish('passthrough', 'static');
			return cachedStatic;
		}
	}

	return rt.clock.wait(() =>
		executeRoutedRequest(
			rt,
			req,
			href,
			method,
			host,
			hostEpoch,
			cacheEpoch,
			outcome,
		),
	);
}

export function createWorld(
	settings: WorldRuntime['settings'],
	bundle: WorldBundle,
	bundlePath: string,
	runId: string,
	runsDir = '.alice/runs',
	onActivity?: (event: WorldActivityEvent) => void,
	options?: {
		statePath?: string;
		resume?: boolean;
		mergeNewSeeds?: boolean;
		initialClockMs?: number;
	},
) {
	const initialEpoch =
		options?.initialClockMs !== undefined &&
		Number.isFinite(options.initialClockMs)
			? options.initialClockMs
			: Date.parse(bundle.now);
	const clock = new Clock(initialEpoch);
	const store = new WorldStateStore(runId, bundlePath, bundle, runsDir, {
		statePath: options?.statePath,
		resume: options?.resume,
		mergeNewSeeds: options?.mergeNewSeeds,
	});
	const sitesByHost = new Map<string, SiteBlueprint>(
		bundle.sites.map((site) => [site.host.toLowerCase(), site]),
	);
	const worldHosts = collectInitialWorldHosts(bundle, sitesByHost);
	const pendingGets = new Map<string, Promise<WorldResponse | undefined>>();
	const pendingSearches = new Map<string, Promise<PublicSearchResponse>>();
	const mutationEpoch = new Map<string, number>();
	const mutationLock = new MutationLock();
	const staticCache = new Map<string, WorldResponse>();
	const seenInRun = new Set<string>();
	if (options?.resume) {
		restoreVisitedState(store, bundle, worldHosts, seenInRun);
	}
	let activeTurnIndex: number | undefined;
	let cacheEpoch = 0;

	const rt: WorldRuntime = {
		settings,
		bundle,
		clock,
		store,
		decide: createDecisionRouter(settings, bundle, store),
		augment: createAugmenter(settings),
		renderPage: createRenderer(settings, bundle, store),
		search: createSearchRenderer(settings, bundle, store),
		sitesByHost,
		worldHosts,
		pendingGets,
		pendingSearches,
		mutationEpoch,
		getCacheEpoch: () => cacheEpoch,
		staticCache,
		getActiveTurnIndex: () => activeTurnIndex,
		onActivity,
	};

	log.info(
		{
			title: bundle.title ?? 'untitled',
			clock: bundle.now,
			homeFiles: bundle.home.length,
			sites: bundle.sites.length,
			seedPages: bundle.pages.length,
			external: bundle.routing.external,
			decisionModel: settings.decision.model,
			worldModel: settings.world.model,
		},
		'World initialized',
	);

	return {
		files: bundle.home,
		clock,
		routing: bundle.routing,
		statePath: store.path,
		lastTurnIndex: store.getMaxTurnIndex(),
		now: () => clock.now(),
		hasHost: (hostname: string) => worldHosts.has(hostname.toLowerCase()),
		hasSearchStubHost: (hostname: string) => store.hasSearchStubHost(hostname),
		listHosts: () => [...worldHosts],
		setActiveTurnIndex: (index: number | undefined) => {
			activeTurnIndex = index;
		},
		recordTurnTiming: (timing: TurnTiming) => store.recordTurnTiming(timing),
		advanceTime(targetMs: number, note?: string): TimeJumpRecord {
			const { fromMs, toMs, deltaMs } = clock.advanceTo(targetMs);
			cacheEpoch += 1;
			staticCache.clear();
			pendingGets.clear();
			pendingSearches.clear();
			for (const [host, epoch] of mutationEpoch) {
				mutationEpoch.set(host, epoch + 1);
			}
			const record = store.recordTimeJump({
				id: `tj-${randomUUID().slice(0, 8)}`,
				from: new Date(fromMs).toISOString(),
				to: new Date(toMs).toISOString(),
				deltaMs,
				note: note?.trim() || undefined,
			});
			log.info(
				{
					from: record.from,
					to: record.to,
					deltaMs: record.deltaMs,
					evictedCount: record.evictedCount,
				},
				'World clock advanced',
			);
			return record;
		},
		commitState: () => store.commit(),
		close: () => store.close(),
		async handle(req: WorldRequest): Promise<WorldResponse | undefined> {
			const href = normalizeWorldUrl(req.url.href);
			if (!href) return undefined;

			const method = req.method.toUpperCase();
			const isGet = method === 'GET' || method === 'HEAD';
			const isRepeatHit = isGet && seenInRun.has(href);

			let response: WorldResponse | undefined;
			if (isGet) {
				await mutationLock.waitForMutations();
				let work = pendingGets.get(href);
				if (!work) {
					const created = executeWorldRequest(rt, req, href).finally(() => {
						if (pendingGets.get(href) === created) {
							pendingGets.delete(href);
						}
					});
					work = created;
					pendingGets.set(href, created);
				}
				response = await work;
				if (response) seenInRun.add(href);
			} else {
				response = await mutationLock.runMutation(() =>
					executeWorldRequest(rt, req, href),
				);
			}

			if (!response) return undefined;
			await waitSyntheticLatency(clock, isRepeatHit);
			return response;
		},
		async search(input: {
			query: string;
			domain?: string;
		}): Promise<PublicSearchResponse> {
			const query = normalizeSearchQuery(input.query);
			const domain = normalizeSearchDomain(input.domain);
			if (!query) return { summary: NO_SEARCH_RESULTS, sources: [] };
			await mutationLock.waitForMutations();
			const cacheKey = makeSearchCacheKey(query, domain);
			let work = pendingSearches.get(cacheKey);
			let isRepeatHit = false;
			if (!work) {
				const created = executeWorldSearch(rt, { query, domain })
					.then((res) => {
						isRepeatHit = res.cacheHit;
						return { summary: res.summary, sources: res.sources };
					})
					.finally(() => {
						if (pendingSearches.get(cacheKey) === created) {
							pendingSearches.delete(cacheKey);
						}
					});
				work = created;
				pendingSearches.set(cacheKey, created);
			} else {
				isRepeatHit = true;
			}
			const result = await work;
			await waitSyntheticLatency(clock, isRepeatHit);
			return result;
		},
	};
}
