import { randomUUID } from 'node:crypto';
import type { ProxySettings, ThinkingLevel } from '../../config.ts';
import {
	type FetchedResource,
	fetchRealResource,
} from '../../gateway/fetch.ts';
import type { WorldRequest, WorldResponse } from '../../gateway/index.ts';
import {
	extractWorldHosts,
	extractWorldUrls,
	matchesAnyDomain,
} from '../bundle.ts';
import type {
	DecisionAction,
	DecisionRecord,
	DecisionSource,
	RenderedPage,
	SiteBlueprint,
	TimeJumpRecord,
	WorldBundle,
} from '../schema.ts';
import type { createAugmenter } from './augment.ts';
import type { Clock } from './clock.ts';
import { type createRenderer, renderNotFound } from './renderer.ts';
import type { createDecisionRouter } from './router.ts';
import type { WorldStateStore } from './state.ts';

export type WorldActivityStage =
	'fetching' | 'routing' | 'augmenting' | 'generating' | 'mutating';

export type WorldActivityEvent =
	| {
			phase: 'stage';
			id: string;
			method: string;
			url: string;
			stage: WorldActivityStage;
	  }
	| {
			phase: 'done';
			id: string;
			at: string;
			method: string;
			url: string;
			action: DecisionAction;
			source: DecisionSource;
			durationMs: number;
			reason?: string;
	  };

export interface WorldRuntime {
	settings: ProxySettings & {
		worldModel: string;
		decisionModel: string;
		decisionUrl?: string;
		decisionApiKey?: string;
		thinking: ThinkingLevel;
		interactive?: boolean;
	};
	bundle: WorldBundle;
	clock: Clock;
	store: WorldStateStore;
	decide: ReturnType<typeof createDecisionRouter>;
	augment: ReturnType<typeof createAugmenter>;
	renderPage: ReturnType<typeof createRenderer>;
	sitesByHost: Map<string, SiteBlueprint>;
	worldHosts: Set<string>;
	pendingGets: Map<string, Promise<WorldResponse | undefined>>;
	mutationEpoch: Map<string, number>;
	getCacheEpoch: () => number;
	staticCache: Map<string, WorldResponse>;
	getActiveTurnIndex: () => number | undefined;
	onActivity?: (event: WorldActivityEvent) => void;
}

export interface RequestOutcomeFns {
	emitStage: (stage: WorldActivityStage) => void;
	finish: (
		action: DecisionAction,
		source: DecisionSource,
		reason?: string,
		response?: DecisionRecord['response'],
	) => void;
}

export function toHttpResponse(page: RenderedPage): WorldResponse {
	return {
		status: page.status,
		contentType: page.contentType,
		headers: page.headers,
		body: page.body,
	};
}

export function isExternalRuleHost(
	bundle: WorldBundle,
	hostname: string,
): boolean {
	return (
		matchesAnyDomain(hostname, bundle.routing.passthrough) ||
		matchesAnyDomain(hostname, bundle.routing.augment) ||
		matchesAnyDomain(hostname, bundle.routing.block)
	);
}

export function addDiscoveredWorldHosts(
	bundle: WorldBundle,
	worldHosts: Set<string>,
	text: string,
): string[] {
	if (bundle.routing.external !== 'unreachable') return [];
	const added: string[] = [];
	for (const host of extractWorldHosts(text)) {
		if (!isExternalRuleHost(bundle, host) && !worldHosts.has(host)) {
			worldHosts.add(host);
			added.push(host);
		}
	}
	return added;
}

function buildPassthroughPage(
	href: string,
	host: string,
	fetched: FetchedResource & { bodyText: string },
): RenderedPage {
	return {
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
}

function selectContext(
	bundle: WorldBundle,
	store: WorldStateStore,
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

async function resolveExternalPrefetch(
	rt: WorldRuntime,
	req: WorldRequest,
	href: string,
	host: string,
	now: Date,
	isFreshEpoch: () => boolean,
	{ emitStage, finish }: RequestOutcomeFns,
): Promise<{
	fetched?: FetchedResource;
	shortCircuit?: WorldResponse;
}> {
	emitStage('fetching');
	const fetched = await fetchRealResource(req.url, now, (hopHost) => {
		const h = hopHost.toLowerCase();
		return (
			!rt.worldHosts.has(h) && !matchesAnyDomain(h, rt.bundle.routing.block)
		);
	});
	if (fetched && (fetched.isStatic || fetched.isBinary)) {
		const resp: WorldResponse = {
			status: fetched.status,
			contentType: fetched.contentType,
			headers: fetched.headers,
			body: fetched.bodyBytes ?? fetched.bodyText ?? '',
		};
		if (isFreshEpoch()) rt.staticCache.set(href, resp);
		finish('passthrough', 'static');
		return { fetched, shortCircuit: resp };
	}
	if (
		fetched?.bodyText !== undefined &&
		matchesAnyDomain(host, rt.bundle.routing.passthrough)
	) {
		const page = buildPassthroughPage(href, host, {
			...fetched,
			bodyText: fetched.bodyText,
		});
		if (isFreshEpoch()) rt.store.recordPage(page, false);
		finish('passthrough', 'rule');
		return { fetched, shortCircuit: toHttpResponse(page) };
	}
	return { fetched };
}

function recordGeneratedOutcome(params: {
	rt: WorldRuntime;
	isGet: boolean;
	isWorldHost: boolean;
	isPrivate: boolean;
	isFreshEpoch: () => boolean;
	method: string;
	href: string;
	host: string;
	now: Date;
	requestBody?: string;
	rendered: Awaited<ReturnType<WorldRuntime['renderPage']>>;
}): DecisionRecord['response'] | undefined {
	const {
		rt,
		isGet,
		isWorldHost,
		isPrivate,
		isFreshEpoch,
		method,
		href,
		host,
		now,
		requestBody,
		rendered,
	} = params;
	if (isGet) {
		if (isFreshEpoch()) rt.store.recordPage(rendered.page, true);
		if (isWorldHost) {
			const added = addDiscoveredWorldHosts(
				rt.bundle,
				rt.worldHosts,
				rendered.page.body,
			);
			if (added.length > 0) rt.store.addDiscoveredHosts(added);
		}
		return undefined;
	}
	if (rendered.page.status >= 200 && rendered.page.status < 400) {
		rt.mutationEpoch.set(host, (rt.mutationEpoch.get(host) ?? 0) + 1);
		for (const pendingHref of rt.pendingGets.keys()) {
			if (new URL(pendingHref).hostname.toLowerCase() === host) {
				rt.pendingGets.delete(pendingHref);
			}
		}
		rt.store.recordMutation({
			id: randomUUID().slice(0, 8),
			at: now.toISOString(),
			method,
			url: href,
			host,
			private: isPrivate,
			summary: rendered.eventSummary || rendered.page.summary,
			requestBody: requestBody?.slice(0, 2000),
			evictedUrls: rendered.evictedUrls,
		});
	} else if (rendered.page.status >= 400 && rendered.page.status < 500) {
		// Record 4xx API responses (e.g. 400 validation errors) without evicting
		// cached pages so subsequent retries know this endpoint exists.
		rt.store.recordMutation({
			id: randomUUID().slice(0, 8),
			at: now.toISOString(),
			method,
			url: href,
			host,
			private: isPrivate,
			summary:
				rendered.eventSummary ||
				rendered.page.summary ||
				`HTTP ${rendered.page.status} response from ${method} ${href}`,
			requestBody: requestBody?.slice(0, 2000),
			evictedUrls: [],
		});
	}
	return {
		status: rendered.page.status,
		contentType: rendered.page.contentType,
		title: rendered.page.title,
		body: rendered.page.body,
		origin: rendered.page.origin,
		summary: rendered.page.summary,
	};
}

export async function augmentFetchedPage(params: {
	rt: WorldRuntime;
	href: string;
	host: string;
	fetched: FetchedResource & { bodyText: string };
	now: Date;
	brief: string;
	lore: WorldBundle['lore'];
	relatedPages: RenderedPage[];
	requireEdits: boolean;
	timeJumps?: TimeJumpRecord[];
}): Promise<RenderedPage | undefined> {
	const { rt, href, host, fetched, now, brief, lore, relatedPages, timeJumps } =
		params;
	const baseInput = {
		url: href,
		contentType: fetched.contentType,
		originalBody: fetched.bodyText,
		now,
		premise: rt.bundle.premise,
		lore,
		relatedPages,
		timeJumps,
	};
	const effectiveEdits = (result: { editsApplied: number; body: string }) =>
		result.body === fetched.bodyText ? 0 : result.editsApplied;
	let augmented = await rt.augment({ ...baseInput, brief });
	if (
		effectiveEdits(augmented) === 0 &&
		(params.requireEdits || augmented.hitStepLimit)
	) {
		const retryReason = augmented.hitStepLimit
			? 'applied 0 effective edits before hitting the step limit'
			: 'applied 0 effective edits';
		augmented = await rt.augment({
			...baseInput,
			brief: `${brief}\n\nRetry notice: The previous augmentation attempt ${retryReason}. Apply surgical replace_text edits now so this page reflects the world premise and aligns visible dates/timestamps with currentTimeUtc (${now.toISOString()}).`,
		});
		if (effectiveEdits(augmented) === 0) return undefined;
	}
	const { 'last-modified': _droppedLastMod, ...augmentHeaders } =
		fetched.headers;
	return {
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
}

export async function executeRoutedRequest(
	rt: WorldRuntime,
	req: WorldRequest,
	href: string,
	method: string,
	host: string,
	hostEpoch: number,
	cacheEpoch: number,
	outcome: RequestOutcomeFns,
): Promise<WorldResponse | undefined> {
	const isGet = method === 'GET' || method === 'HEAD';
	const isWorldHost = rt.worldHosts.has(host);
	const isPrivate = rt.store.isPrivateHost(host);
	const site = rt.sitesByHost.get(host);
	const now = rt.clock.now();
	const isFreshEpoch = () =>
		rt.getCacheEpoch() === cacheEpoch &&
		(rt.mutationEpoch.get(host) ?? 0) === hostEpoch;

	try {
		let fetched: FetchedResource | undefined;
		if (!isWorldHost && isGet) {
			const pre = await resolveExternalPrefetch(
				rt,
				req,
				href,
				host,
				now,
				isFreshEpoch,
				outcome,
			);
			if (pre.shortCircuit) return pre.shortCircuit;
			fetched = pre.fetched;
		}

		const forcedAction =
			!isWorldHost &&
			isGet &&
			fetched?.bodyText !== undefined &&
			matchesAnyDomain(host, rt.bundle.routing.augment)
				? ('augment' as const)
				: undefined;

		outcome.emitStage('routing');
		const decision = await rt.decide({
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
		const decisionSource = forcedAction ? 'rule' : 'decision_model';

		if (decision.action === 'unreachable') {
			outcome.finish('unreachable', decisionSource, decision.reason);
			return undefined;
		}
		if (decision.action === 'not_found') {
			const page = renderNotFound(href, site, isPrivate);
			if (isGet && isFreshEpoch()) rt.store.recordPage(page, false);
			outcome.finish('not_found', decisionSource, decision.reason);
			return toHttpResponse(page);
		}
		if (decision.action === 'passthrough' && fetched?.bodyText !== undefined) {
			const page = buildPassthroughPage(href, host, {
				...fetched,
				bodyText: fetched.bodyText,
			});
			if (isFreshEpoch()) rt.store.recordPage(page, false);
			outcome.finish('passthrough', decisionSource, decision.reason);
			return toHttpResponse(page);
		}

		const { lore, relatedPages } = selectContext(
			rt.bundle,
			rt.store,
			decision.relevantLoreIds,
			decision.relevantPageUrls,
			isPrivate,
		);

		if (decision.action === 'augment' && fetched?.bodyText !== undefined) {
			outcome.emitStage('augmenting');
			const page = await augmentFetchedPage({
				rt,
				href,
				host,
				fetched: { ...fetched, bodyText: fetched.bodyText },
				now,
				brief: decision.brief,
				lore,
				relatedPages,
				requireEdits: forcedAction === 'augment',
				timeJumps: rt.store.getTimeJumps(),
			});
			if (page) {
				if (isFreshEpoch()) rt.store.recordPage(page, true);
				outcome.finish('augment', decisionSource, decision.reason);
				return toHttpResponse(page);
			}
		}

		outcome.emitStage(isGet ? 'generating' : 'mutating');
		const rendered = await rt.renderPage({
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
			events: rt.store.getEvents(isPrivate, host, 15),
			timeJumps: rt.store.getTimeJumps(),
			homeFiles: isPrivate ? rt.bundle.home : [],
		});

		const decisionResponse = recordGeneratedOutcome({
			rt,
			isGet,
			isWorldHost,
			isPrivate,
			isFreshEpoch,
			method,
			href,
			host,
			now,
			requestBody: req.body,
			rendered,
		});
		outcome.finish(
			'generate',
			decisionSource,
			decision.reason,
			decisionResponse,
		);
		return toHttpResponse(rendered.page);
	} catch (err) {
		outcome.finish(
			'unreachable',
			'decision_model',
			err instanceof Error ? err.message : String(err),
		);
		throw err;
	}
}
