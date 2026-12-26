import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { ProxySettings, ThinkingLevel } from '../config.ts';
import { type FetchedResource, fetchRealResource } from '../gateway/fetch.ts';
import type { WorldRequest, WorldResponse } from '../gateway/index.ts';
import { createAugmenter } from './augment.ts';
import {
	extractWorldHosts,
	extractWorldUrls,
	matchesAnyDomain,
	normalizeWorldUrl,
} from './bundle.ts';
import { Clock } from './clock.ts';
import { createRenderer, renderNotFound } from './renderer.ts';
import { createDecisionRouter } from './router.ts';
import type {
	DecisionAction,
	DecisionSource,
	RenderedPage,
	SiteBlueprint,
	WorldBundle,
} from './schema.ts';
import { WorldStateStore } from './state.ts';

function randomInt(min: number, max: number): number {
	return min + Math.floor(Math.random() * (max - min + 1));
}

export function createWorld(
	settings: ProxySettings & {
		worldModel: string;
		decisionModel: string;
		decisionUrl?: string;
		decisionApiKey?: string;
		thinking: ThinkingLevel;
		interactive?: boolean;
	},
	bundle: WorldBundle,
	bundlePath: string,
	runId: string,
) {
	const epoch = Date.parse(bundle.now);
	const clock = new Clock(epoch);
	const store = new WorldStateStore(runId, bundlePath, bundle);
	const decide = createDecisionRouter(settings, bundle, store);
	const augment = createAugmenter(settings);
	const renderPage = createRenderer(settings, bundle, store);

	const sitesByHost = new Map<string, SiteBlueprint>(
		bundle.sites.map((site) => [site.host.toLowerCase(), site]),
	);
	const worldHosts = new Set<string>(sitesByHost.keys());
	const pendingGets = new Map<string, Promise<WorldResponse | undefined>>();
	const staticCache = new Map<string, WorldResponse>();
	const seenInRun = new Set<string>();

	function discoverWorldHosts(text: string) {
		for (const host of extractWorldHosts(text)) {
			worldHosts.add(host);
		}
	}

	discoverWorldHosts(bundle.premise);
	for (const entry of bundle.lore) discoverWorldHosts(entry.content);
	for (const file of bundle.home) discoverWorldHosts(file.text);
	for (const page of bundle.pages) {
		const norm = normalizeWorldUrl(page.url);
		if (norm) worldHosts.add(new URL(norm).hostname);
		discoverWorldHosts(page.body);
		for (const link of page.links) {
			const normLink = normalizeWorldUrl(link);
			if (normLink) worldHosts.add(new URL(normLink).hostname);
		}
	}

	console.error(
		`World: ${bundle.title ?? 'untitled'} (${bundle.now}), ${bundle.home.length} home files, ${bundle.sites.length} sites, ${bundle.pages.length} seed pages, external=${bundle.routing.external}, decision=${settings.decisionModel}, renderer=${settings.worldModel}`,
	);

	function toHttpResponse(page: RenderedPage): WorldResponse {
		return {
			status: page.status,
			contentType: page.contentType,
			headers: page.headers,
			body: page.body,
		};
	}

	function selectContext(
		loreIds: string[],
		pageUrls: string[],
		isPrivate: boolean,
	) {
		const idSet = new Set(loreIds);
		const lore = bundle.lore.filter(
			(entry) => (isPrivate || !entry.private) && idSet.has(entry.id),
		);
		const relatedPages: RenderedPage[] = [];
		for (const rawUrl of pageUrls) {
			const page = store.getReadablePage(rawUrl, isPrivate);
			if (page) relatedPages.push(page);
		}
		return { lore, relatedPages };
	}

	function logDecision(
		method: string,
		url: string,
		action: DecisionAction,
		source: DecisionSource,
		startedAt: number,
		reason?: string,
	) {
		const durationMs = Math.round(performance.now() - startedAt);
		store.recordDecision({
			at: clock.now().toISOString(),
			method,
			url,
			action,
			source,
			reason,
			durationMs,
		});
		if (!settings.interactive && source !== 'cache') {
			console.error(
				`[${action}/${source}] ${method} ${url} (${durationMs}ms host)`,
			);
		}
	}

	async function executeRequest(
		req: WorldRequest,
		href: string,
	): Promise<WorldResponse | undefined> {
		const startedAt = performance.now();
		const method = req.method.toUpperCase();
		const isGet = method === 'GET' || method === 'HEAD';
		const host = new URL(href).hostname.toLowerCase();
		const isWorldHost = worldHosts.has(host);
		const isPrivate = store.isPrivateHost(host);
		const site = sitesByHost.get(host);

		// Stage 0: fast-path cache & deterministic routing rules.
		if (isGet) {
			const cached = store.getPage(href);
			if (cached) {
				logDecision(method, href, 'passthrough', 'cache', startedAt);
				return toHttpResponse(cached);
			}
			const cachedStatic = staticCache.get(href);
			if (cachedStatic) {
				logDecision(method, href, 'passthrough', 'static', startedAt);
				return cachedStatic;
			}
		}

		if (!isWorldHost) {
			if (
				bundle.routing.external === 'unreachable' ||
				matchesAnyDomain(host, bundle.routing.block)
			) {
				logDecision(
					method,
					href,
					'unreachable',
					'rule',
					startedAt,
					'Blocked by routing rules',
				);
				return undefined;
			}
		}

		return clock.wait(async () => {
			const now = clock.now();
			let fetched: FetchedResource | undefined;

			// Fetch real external page first so static assets pass through in 0 LLM calls
			// and the decision model can inspect title + excerpt.
			if (!isWorldHost && isGet) {
				fetched = await fetchRealResource(req.url, now);
				if (fetched && (fetched.isStatic || fetched.isBinary)) {
					const resp: WorldResponse = {
						status: fetched.status,
						contentType: fetched.contentType,
						headers: fetched.headers,
						body: fetched.bodyBytes ?? fetched.bodyText ?? '',
					};
					staticCache.set(href, resp);
					logDecision(method, href, 'passthrough', 'static', startedAt);
					return resp;
				}
				if (
					fetched?.bodyText !== undefined &&
					matchesAnyDomain(host, bundle.routing.passthrough)
				) {
					const page: RenderedPage = {
						url: href,
						host,
						private: false,
						status: fetched.status,
						contentType: fetched.contentType,
						headers: fetched.headers,
						title: fetched.title,
						body: fetched.bodyText,
						origin: 'passthrough',
						summary: fetched.title
							? `Real page: ${fetched.title}`
							: `Real page (${fetched.status})`,
						facts: [],
						links: extractWorldUrls(fetched.bodyText).filter((l) => l !== href),
					};
					store.recordPage(page, false);
					logDecision(method, href, 'passthrough', 'rule', startedAt);
					return toHttpResponse(page);
				}
			}

			// Stage 1: Decision model (single fast call, thinking=off).
			const forcedAction =
				!isWorldHost &&
				isGet &&
				fetched?.bodyText !== undefined &&
				matchesAnyDomain(host, bundle.routing.augment)
					? 'augment'
					: undefined;

			const decision = await decide({
				method,
				url: href,
				host,
				requestBody: req.body,
				now,
				isWorldHost,
				isPrivate,
				site,
				fetched,
				forcedAction,
			});

			logDecision(
				method,
				href,
				decision.action,
				forcedAction ? 'rule' : 'decision_model',
				startedAt,
				decision.reason,
			);

			// Stage 2: Execute decision.
			if (decision.action === 'unreachable') {
				return undefined;
			}

			if (decision.action === 'not_found') {
				const page = renderNotFound(href, site, isPrivate);
				if (isGet) store.recordPage(page, false);
				return toHttpResponse(page);
			}

			if (
				decision.action === 'passthrough' &&
				fetched?.bodyText !== undefined
			) {
				const page: RenderedPage = {
					url: href,
					host,
					private: false,
					status: fetched.status,
					contentType: fetched.contentType,
					headers: fetched.headers,
					title: fetched.title,
					body: fetched.bodyText,
					origin: 'passthrough',
					summary: fetched.title
						? `Real page: ${fetched.title}`
						: `Real page (${fetched.status})`,
					facts: [],
					links: extractWorldUrls(fetched.bodyText).filter((l) => l !== href),
				};
				store.recordPage(page, false);
				return toHttpResponse(page);
			}

			const { lore, relatedPages } = selectContext(
				decision.relevantLoreIds,
				decision.relevantPageUrls,
				isPrivate,
			);

			if (decision.action === 'augment' && fetched?.bodyText !== undefined) {
				const augmented = await augment({
					url: href,
					contentType: fetched.contentType,
					originalBody: fetched.bodyText,
					now,
					premise: bundle.premise,
					brief: decision.brief,
					lore,
					relatedPages,
				});
				const { 'last-modified': _droppedLastMod, ...augmentHeaders } =
					fetched.headers;
				const page: RenderedPage = {
					url: href,
					host,
					private: false,
					status: fetched.status,
					contentType: fetched.contentType,
					headers: augmentHeaders,
					title: augmented.title,
					body: augmented.body,
					origin: 'augment',
					summary: augmented.summary,
					facts: augmented.facts,
					links: extractWorldUrls(augmented.body).filter((l) => l !== href),
				};
				store.recordPage(page, true);
				return toHttpResponse(page);
			}

			// Generate (or stateful POST/PUT/PATCH/DELETE mutation).
			const rendered = await renderPage({
				method,
				url: href,
				host,
				requestBody: req.body,
				now,
				isPrivate,
				site,
				brief: decision.brief,
				lore,
				relatedPages,
				events: store.getEvents(isPrivate, host, 15),
				homeFiles: isPrivate ? bundle.home : [],
			});

			if (isGet) {
				store.recordPage(rendered.page, true);
				if (isWorldHost) discoverWorldHosts(rendered.page.body);
			} else {
				store.recordMutation({
					id: randomUUID().slice(0, 8),
					at: now.toISOString(),
					method,
					url: href,
					host,
					private: isPrivate,
					summary: rendered.eventSummary || rendered.page.summary,
					requestBody: req.body?.slice(0, 2000),
					evictedUrls: rendered.evictedUrls,
				});
			}
			return toHttpResponse(rendered.page);
		});
	}

	return {
		files: bundle.home,
		clock,
		routing: bundle.routing,
		statePath: store.path,
		now: () => clock.now(),
		hasHost: (hostname: string) => worldHosts.has(hostname.toLowerCase()),
		listHosts: () => [...worldHosts],
		async handle(req: WorldRequest): Promise<WorldResponse | undefined> {
			const href = normalizeWorldUrl(req.url.href);
			if (!href) return undefined;

			const method = req.method.toUpperCase();
			const isGet = method === 'GET' || method === 'HEAD';
			const isRepeatHit = isGet && seenInRun.has(href);

			let response: WorldResponse | undefined;
			if (isGet) {
				let work = pendingGets.get(href);
				if (!work) {
					work = executeRequest(req, href).finally(() => {
						pendingGets.delete(href);
					});
					pendingGets.set(href, work);
				}
				response = await work;
				if (response) seenInRun.add(href);
			} else {
				response = await executeRequest(req, href);
			}

			if (!response) return undefined;

			// Simulated realistic web latency so cached and cold pages feel uniform.
			const latencyMs = isRepeatHit ? randomInt(50, 150) : randomInt(150, 600);
			const deadline = clock.now().getTime() + latencyMs;
			let remaining = latencyMs;
			while (remaining > 0) {
				await delay(remaining);
				remaining = deadline - clock.now().getTime();
			}
			return response;
		},
	};
}
