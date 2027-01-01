import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isRegularFile, writeFileAtomic } from '../../runs/layout.ts';
import { normalizeWorldUrl, privateHostsOf } from '../bundle.ts';
import type {
	DecisionRecord,
	MutationEvent,
	RenderedPage,
	RunWorldState,
	SearchCacheEntry,
	SearchStub,
	TimeJumpRecord,
	TurnTiming,
	WorldBundle,
} from '../schema.ts';
import { RunWorldStateSchema } from '../schema.ts';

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
	private closed = false;
	private deferredPersist: boolean;

	constructor(
		runId: string,
		bundlePath: string,
		bundle: WorldBundle,
		runsDir = '.alice/runs',
		options?: { statePath?: string; resume?: boolean; mergeNewSeeds?: boolean },
	) {
		this.path = options?.statePath
			? resolve(options.statePath)
			: resolve(runsDir, runId, 'world.json');
		this.privateHosts = new Set(privateHostsOf(bundle));

		const restored = options?.resume ? this.loadExistingOrThrow(runId) : null;
		const pages: Record<string, RenderedPage> = restored
			? { ...restored.pages }
			: {};
		const evictedUrls = new Set<string>(
			restored
				? [
						...restored.events.flatMap((ev) => ev.evictedUrls),
						...(restored.timeJumps ?? []).flatMap((j) => j.evictedUrls ?? []),
					]
				: [],
		);

		if (!restored || options?.mergeNewSeeds) {
			for (const page of bundle.pages) {
				const url = normalizeWorldUrl(page.url) ?? page.url;
				if (pages[url] || evictedUrls.has(url)) continue;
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
		}

		this.state = restored
			? {
					...restored,
					bundlePath,
					sourceHash: bundle.sourceHash,
					pages,
				}
			: {
					version: 2,
					runId,
					bundlePath,
					sourceHash: bundle.sourceHash,
					coldRenders: 0,
					pages,
					events: [],
					decisions: [],
				};
		// On resume, defer persisting until preflight checks complete so a failed
		// resume never mutates the saved world state on disk.
		this.deferredPersist = Boolean(options?.resume);
		if (!this.deferredPersist) {
			this.persist();
		}
	}

	commit(): void {
		this.deferredPersist = false;
		this.persist();
	}

	private loadExistingOrThrow(expectedRunId: string): RunWorldState {
		if (!isRegularFile(this.path)) {
			throw Error(`Saved world state not found at ${this.path}`);
		}
		let raw: unknown;
		try {
			raw = JSON.parse(readFileSync(this.path, 'utf8'));
		} catch (err) {
			throw Error(
				`Saved world state is unreadable or corrupt: ${err instanceof Error ? err.message : String(err)}`,
			);
		}
		const parsed = RunWorldStateSchema.safeParse(raw);
		if (!parsed.success) {
			throw Error(
				`Saved world state failed validation: ${parsed.error.issues[0]?.message ?? 'invalid schema'}`,
			);
		}
		if (parsed.data.runId !== expectedRunId) {
			throw Error(
				`Saved world state belongs to run "${parsed.data.runId}", expected "${expectedRunId}".`,
			);
		}
		return parsed.data;
	}

	listAllPages(): RenderedPage[] {
		return Object.values(this.state.pages);
	}

	listVisitedUrls(): string[] {
		return this.state.decisions
			.filter((d) => d.method === 'GET' || d.method === 'HEAD')
			.map((d) => d.url);
	}

	getMaxTurnIndex(): number {
		let max = 0;
		for (const t of this.state.turnTimings ?? []) {
			if (t.turnIndex > max) max = t.turnIndex;
		}
		for (const d of this.state.decisions) {
			if (d.turnIndex !== undefined && d.turnIndex > max) max = d.turnIndex;
		}
		return max;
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

	listHostUrls(host: string): string[] {
		const target = host.toLowerCase();
		return Object.values(this.state.pages)
			.filter((page) => page.host === target)
			.map((page) => page.url);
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
			if (this.state.searchStubs) {
				delete this.state.searchStubs[url];
			}
		}
		if (this.state.searchCache) {
			this.state.searchCache = {};
		}
		this.persist();
	}

	getCachedSearch(key: string): SearchCacheEntry | undefined {
		return this.state.searchCache?.[key];
	}

	recordSearch(entry: SearchCacheEntry, stubs: readonly SearchStub[]): void {
		if (!this.state.searchCache) this.state.searchCache = {};
		this.state.searchCache[entry.key] = entry;
		if (stubs.length > 0) {
			if (!this.state.searchStubs) this.state.searchStubs = {};
			for (const stub of stubs) {
				this.state.searchStubs[stub.url] = stub;
			}
		}
		this.persist();
	}

	getSearchStub(url: string): SearchStub | undefined {
		const stubs = this.state.searchStubs;
		if (!stubs) return undefined;
		const normalized = normalizeWorldUrl(url) ?? url;
		const exact = stubs[normalized];
		if (exact) return exact;
		try {
			const parsed = new URL(normalized);
			if (parsed.pathname !== '/' && !parsed.search) {
				parsed.pathname = parsed.pathname.endsWith('/')
					? parsed.pathname.slice(0, -1)
					: `${parsed.pathname}/`;
				return stubs[parsed.href];
			}
		} catch {
			// ignore invalid url
		}
		return undefined;
	}

	hasSearchStubHost(host: string): boolean {
		const stubs = this.state.searchStubs;
		if (!stubs) return false;
		const target = host.trim().toLowerCase();
		if (!target) return false;
		return Object.values(stubs).some((stub) => stub.host === target);
	}

	getSearchInvalidationToken(): string {
		return `${this.state.events.length}:${this.state.timeJumps?.length ?? 0}`;
	}

	recordDecision(decision: DecisionRecord): void {
		this.state.decisions.push(decision);
		this.persist();
	}

	recordTurnTiming(timing: TurnTiming): void {
		if (!this.state.turnTimings) this.state.turnTimings = [];
		this.state.turnTimings.push(timing);
		this.persist();
	}

	getTimeJumps(): TimeJumpRecord[] {
		return [...(this.state.timeJumps ?? [])];
	}

	getDiscoveredHosts(): string[] {
		return [...(this.state.discoveredHosts ?? [])];
	}

	addDiscoveredHosts(hosts: Iterable<string>): void {
		const existing = new Set(this.state.discoveredHosts ?? []);
		let changed = false;
		for (const raw of hosts) {
			const host = raw.trim().toLowerCase();
			if (!host || existing.has(host)) continue;
			existing.add(host);
			changed = true;
		}
		if (!changed) return;
		this.state.discoveredHosts = [...existing];
		this.persist();
	}

	recordTimeJump(input: {
		id: string;
		from: string;
		to: string;
		deltaMs: number;
		note?: string;
	}): TimeJumpRecord {
		const evictedUrls = Object.keys(this.state.pages);
		this.state.pages = {};
		if (this.state.searchCache) {
			this.state.searchCache = {};
		}
		if (this.state.searchStubs) {
			for (const url of evictedUrls) {
				delete this.state.searchStubs[url];
			}
		}
		const record: TimeJumpRecord = {
			id: input.id,
			from: input.from,
			to: input.to,
			deltaMs: input.deltaMs,
			...(input.note ? { note: input.note } : {}),
			evictedCount: evictedUrls.length,
			evictedUrls,
		};
		if (!this.state.timeJumps) this.state.timeJumps = [];
		this.state.timeJumps.push(record);
		this.persist();
		return record;
	}

	close(): void {
		this.closed = true;
	}

	private persist(): void {
		if (this.closed || this.deferredPersist) return;
		writeFileAtomic(this.path, `${JSON.stringify(this.state, null, 2)}\n`);
	}
}
