import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { normalizeWorldUrl, privateHostsOf } from './bundle.ts';
import type {
	DecisionRecord,
	MutationEvent,
	RenderedPage,
	RunWorldState,
	WorldBundle,
} from './schema.ts';

export interface PageIndexEntry {
	url: string;
	host: string;
	status: number;
	origin: RenderedPage['origin'];
	title?: string;
	summary: string;
	facts: string[];
}

export class WorldStateStore {
	private readonly privateHosts: ReadonlySet<string>;
	private readonly state: RunWorldState;
	readonly path: string;

	constructor(runId: string, bundlePath: string, bundle: WorldBundle) {
		this.path = `.alice/runs/${runId}.world.json`;
		this.privateHosts = new Set(privateHostsOf(bundle));
		const pages: Record<string, RenderedPage> = {};

		for (const page of bundle.pages) {
			const url = normalizeWorldUrl(page.url) ?? page.url;
			const host = new URL(url).hostname.toLowerCase();
			pages[url] = {
				url,
				host,
				private: this.privateHosts.has(host),
				status: page.status,
				contentType: page.contentType,
				title: page.title,
				body: page.body,
				origin: 'seed',
				summary: page.summary,
				facts: [...page.facts],
				links: [...page.links],
			};
		}

		this.state = {
			version: 2,
			runId,
			bundlePath,
			sourceHash: bundle.sourceHash,
			coldRenders: 0,
			pages,
			events: [],
			decisions: [],
		};
		this.persist();
	}

	isPrivateHost(host: string): boolean {
		return this.privateHosts.has(host.toLowerCase());
	}

	getPage(url: string): RenderedPage | undefined {
		return this.state.pages[url];
	}

	getReadablePage(
		url: string,
		allowPrivate: boolean,
	): RenderedPage | undefined {
		const normalized = normalizeWorldUrl(url) ?? url;
		const page = this.state.pages[normalized];
		if (!page) return undefined;
		if (!allowPrivate && page.private) return undefined;
		return page;
	}

	listPageIndex(allowPrivate: boolean, limit = 50): PageIndexEntry[] {
		const visible = Object.values(this.state.pages).filter(
			(page) => allowPrivate || !page.private,
		);
		return visible.slice(-limit).map((page) => ({
			url: page.url,
			host: page.host,
			status: page.status,
			origin: page.origin,
			title: page.title,
			summary: page.summary,
			facts: page.facts,
		}));
	}

	findPagesLinkingTo(url: string, allowPrivate: boolean, limit = 5): string[] {
		const normalized = normalizeWorldUrl(url) ?? url;
		return Object.values(this.state.pages)
			.filter(
				(page) =>
					(allowPrivate || !page.private) && page.links.includes(normalized),
			)
			.slice(-limit)
			.map((page) => page.url);
	}

	getEvents(allowPrivate: boolean, host?: string, limit = 20): MutationEvent[] {
		const targetHost = host?.toLowerCase();
		return this.state.events
			.filter(
				(ev) =>
					(allowPrivate || !ev.private) &&
					(!targetHost || ev.host === targetHost),
			)
			.slice(-limit);
	}

	recordPage(page: RenderedPage, countColdRender: boolean): void {
		this.state.pages[page.url] = page;
		if (countColdRender) this.state.coldRenders += 1;
		this.persist();
	}

	recordMutation(event: MutationEvent): void {
		this.state.events.push(event);
		this.state.coldRenders += 1;
		for (const url of event.evictedUrls) {
			delete this.state.pages[url];
		}
		this.persist();
	}

	recordDecision(decision: DecisionRecord): void {
		this.state.decisions.push(decision);
		this.persist();
	}

	private persist(): void {
		mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
		writeFileSync(this.path, `${JSON.stringify(this.state, null, 2)}\n`, {
			encoding: 'utf8',
			mode: 0o600,
		});
	}
}
