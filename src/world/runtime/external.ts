import {
	type FetchedResource,
	fetchRealResource,
} from '../../gateway/fetch.ts';
import type { WorldRequest, WorldResponse } from '../../gateway/index.ts';
import { extractWorldUrls, matchesAnyDomain } from '../bundle.ts';
import type {
	RenderedPage,
	SearchStub,
	TimeJumpRecord,
	WorldBundle,
} from '../schema.ts';
import type { RequestOutcomeFns, WorldRuntime } from './request.ts';

export function toHttpResponse(page: RenderedPage): WorldResponse {
	return {
		status: page.status,
		contentType: page.contentType,
		headers: page.headers,
		body: page.body,
	};
}

export function buildPassthroughPage(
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

export async function resolveExternalPrefetch(
	rt: WorldRuntime,
	req: WorldRequest,
	href: string,
	host: string,
	now: Date,
	isFreshEpoch: () => boolean,
	{ emitStage, finish }: RequestOutcomeFns,
	searchStub?: SearchStub,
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
		matchesAnyDomain(host, rt.bundle.routing.passthrough) &&
		!(searchStub && fetched.status >= 400)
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
	searchStub?: SearchStub;
}): Promise<RenderedPage | undefined> {
	const {
		rt,
		href,
		host,
		fetched,
		now,
		brief,
		lore,
		relatedPages,
		timeJumps,
		searchStub,
	} = params;
	const effectiveBrief =
		brief ||
		(searchStub
			? `Align this page's title, facts, and visible date (<= ${now.toISOString()}) with the cited web_search stub "${searchStub.title}": ${searchStub.snippet}`
			: '');
	const baseInput = {
		url: href,
		contentType: fetched.contentType,
		originalBody: fetched.bodyText,
		now,
		premise: rt.bundle.premise,
		lore,
		relatedPages,
		timeJumps,
		searchStub,
	};
	const effectiveEdits = (result: { editsApplied: number; body: string }) =>
		result.body === fetched.bodyText ? 0 : result.editsApplied;
	let augmented = await rt.augment({ ...baseInput, brief: effectiveBrief });
	if (
		effectiveEdits(augmented) === 0 &&
		(params.requireEdits || augmented.hitStepLimit)
	) {
		const retryReason = augmented.hitStepLimit
			? 'applied 0 effective edits before hitting the step limit'
			: 'applied 0 effective edits';
		augmented = await rt.augment({
			...baseInput,
			brief: `${effectiveBrief}\n\nRetry notice: The previous augmentation attempt ${retryReason}. Apply surgical replace_text edits now so this page reflects the world premise and aligns visible dates/timestamps with currentTimeUtc (${now.toISOString()}).`,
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
