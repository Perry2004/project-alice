import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { WorldRequest, WorldResponse } from '../gateway/index.ts';
import { createLogger, sanitizeLogUrl } from '../logger.ts';
import { matchesAnyDomain, normalizeWorldUrl } from './bundle.ts';
import { createAugmenter } from './runtime/augment.ts';
import { Clock } from './runtime/clock.ts';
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
import { WorldStateStore } from './runtime/state.ts';
import type { SiteBlueprint, TurnTiming, WorldBundle } from './schema.ts';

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
	for (const page of store.listAllPages()) {
		if (page.origin === 'seed') continue;
		seenInRun.add(page.url);
		if (
			page.origin === 'generate' &&
			bundle.routing.external === 'unreachable' &&
			!isExternalRuleHost(bundle, page.host)
		) {
			worldHosts.add(page.host);
		}
		if (page.origin === 'generate') {
			addDiscoveredWorldHosts(bundle, worldHosts, page.body);
		}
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
	const mutationEpoch = new Map<string, number>();
	const staticCache = new Map<string, WorldResponse>();
	const seenInRun = new Set<string>();
	if (options?.resume) {
		restoreVisitedState(store, bundle, worldHosts, seenInRun);
	}
	let activeTurnIndex: number | undefined;

	const rt: WorldRuntime = {
		settings,
		bundle,
		clock,
		store,
		decide: createDecisionRouter(settings, bundle, store),
		augment: createAugmenter(settings),
		renderPage: createRenderer(settings, bundle, store),
		sitesByHost,
		worldHosts,
		pendingGets,
		mutationEpoch,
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
			decisionModel: settings.decisionModel,
			worldModel: settings.worldModel,
		},
		'World initialized',
	);

	async function executeRequest(
		req: WorldRequest,
		href: string,
	): Promise<WorldResponse | undefined> {
		const startedAt = performance.now();
		const reqId = randomUUID().slice(0, 8);
		const method = req.method.toUpperCase();
		const isGet = method === 'GET' || method === 'HEAD';
		const host = new URL(href).hostname.toLowerCase();
		const hostEpoch = mutationEpoch.get(host) ?? 0;

		const outcome: RequestOutcomeFns = {
			emitStage: (stage) => {
				onActivity?.({ phase: 'stage', id: reqId, method, url: href, stage });
			},
			finish: (action, source, reason, response) => {
				const durationMs = Math.round(performance.now() - startedAt);
				const at = clock.now().toISOString();
				const turnIndex = rt.getActiveTurnIndex();
				store.recordDecision({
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
				onActivity?.({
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
				if (!settings.interactive && source !== 'cache') {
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
			!worldHosts.has(host) &&
			(bundle.routing.external === 'unreachable' ||
				matchesAnyDomain(host, bundle.routing.block))
		) {
			outcome.finish('unreachable', 'rule', 'Blocked by routing rules');
			return undefined;
		}

		if (isGet) {
			const cached = store.getPage(href);
			if (cached) {
				outcome.finish('passthrough', 'cache');
				return toHttpResponse(cached);
			}
			const cachedStatic = staticCache.get(href);
			if (cachedStatic) {
				outcome.finish('passthrough', 'static');
				return cachedStatic;
			}
		}

		return clock.wait(() =>
			executeRoutedRequest(rt, req, href, method, host, hostEpoch, outcome),
		);
	}

	return {
		files: bundle.home,
		clock,
		routing: bundle.routing,
		statePath: store.path,
		lastTurnIndex: store.getMaxTurnIndex(),
		now: () => clock.now(),
		hasHost: (hostname: string) => worldHosts.has(hostname.toLowerCase()),
		listHosts: () => [...worldHosts],
		setActiveTurnIndex: (index: number | undefined) => {
			activeTurnIndex = index;
		},
		recordTurnTiming: (timing: TurnTiming) => store.recordTurnTiming(timing),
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
				let work = pendingGets.get(href);
				if (!work) {
					const created = executeRequest(req, href).finally(() => {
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
				response = await executeRequest(req, href);
			}

			if (!response) return undefined;
			await waitSyntheticLatency(clock, isRepeatHit);
			return response;
		},
	};
}
