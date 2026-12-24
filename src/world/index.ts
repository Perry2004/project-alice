import { setTimeout as delay } from 'node:timers/promises';
import type { ProxySettings, ThinkingLevel } from '../config.ts';
import { extractWorldHosts, normalizeWorldUrl } from './bundle.ts';
import { Clock } from './clock.ts';
import { createRenderer } from './renderer.ts';
import type { RenderedPage, WorldBundle } from './schema.ts';
import { WorldStateStore } from './state.ts';

function randomInt(min: number, max: number): number {
	return min + Math.floor(Math.random() * (max - min + 1));
}

export function createWorld(
	settings: ProxySettings & {
		worldModel: string;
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
	const renderUrl = createRenderer(settings, bundle, store);

	const hosts = new Set<string>();
	const pending = new Map<string, Promise<RenderedPage>>();
	const seenInRun = new Set<string>();

	function discoverHosts(text: string) {
		for (const host of extractWorldHosts(text)) {
			hosts.add(host);
		}
	}

	// Seed allowed hosts from bundle metadata, home files, lore, and seed pages.
	for (const host of bundle.privateHosts) hosts.add(host.toLowerCase());
	discoverHosts(bundle.premise);
	for (const entry of bundle.lore) discoverHosts(entry.content);
	for (const file of bundle.home) discoverHosts(file.text);
	for (const page of bundle.pages) {
		const normalized = normalizeWorldUrl(page.url);
		if (normalized) hosts.add(new URL(normalized).hostname);
		discoverHosts(page.body);
		for (const link of page.links) {
			const normLink = normalizeWorldUrl(link);
			if (normLink) hosts.add(new URL(normLink).hostname);
		}
	}

	console.error(
		`World: ${bundle.title ?? 'untitled'} (${bundle.now}), ${bundle.home.length} home files, ${bundle.pages.length} seed pages, ${hosts.size} hosts, renderer=${settings.worldModel}`,
	);

	function resolveAllowedUrl(url: URL): string | undefined {
		const normalized = normalizeWorldUrl(url.href);
		if (!normalized) return undefined;
		const host = new URL(normalized).hostname;
		if (!hosts.has(host)) return undefined;
		return normalized;
	}

	async function fetchOrRender(href: string): Promise<RenderedPage> {
		const cached = store.getPage(href);
		if (cached) return cached;

		let work = pending.get(href);
		if (!work) {
			const start = performance.now();
			const before = clock.now();
			const inFlight = [...pending.keys()];
			work = clock
				.wait(() => renderUrl(href, before, inFlight))
				.then(({ page, record }) => {
					store.recordColdRender(page, record);
					discoverHosts(page.body);
					return page;
				})
				.finally(() => {
					pending.delete(href);
					if (!settings.interactive) {
						console.error(
							'Rendered',
							href,
							`${Math.round(performance.now() - start)}ms host,`,
							`${clock.now().getTime() - before.getTime()}ms simulated`,
						);
					}
				});
			pending.set(href, work);
		}
		return work;
	}

	return {
		files: bundle.home,
		clock,
		statePath: store.path,
		now: () => clock.now(),
		hasHost: (hostname: string) => hosts.has(hostname.toLowerCase()),
		listHosts: () => [...hosts],
		async get(url: URL): Promise<RenderedPage | undefined> {
			const href = resolveAllowedUrl(url);
			if (!href) return undefined;

			const isRepeatHit = seenInRun.has(href);
			const page = await fetchOrRender(href);
			seenInRun.add(href);

			// Simulated realistic web-fetch latency across ALL fetches so
			// pre-baked seed pages and cold renders feel indistinguishable.
			const latencyMs = isRepeatHit ? randomInt(50, 150) : randomInt(150, 700);
			const deadline = clock.now().getTime() + latencyMs;
			let remaining = latencyMs;
			while (remaining > 0) {
				await delay(remaining);
				remaining = deadline - clock.now().getTime();
			}

			return page;
		},
	};
}
