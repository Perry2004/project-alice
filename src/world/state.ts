import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { normalizeWorldUrl } from './bundle.ts';
import type {
	ContinuityRecord,
	RenderedPage,
	RunWorldState,
	WorldBundle,
} from './schema.ts';

const COMPACT_THRESHOLD = 20;
const KEEP_RECENT = 10;

export class WorldStateStore {
	private readonly privateHosts: ReadonlySet<string>;
	private readonly state: RunWorldState;
	readonly path: string;

	constructor(runId: string, bundlePath: string, bundle: WorldBundle) {
		this.path = `.alice/runs/${runId}.world.json`;
		this.privateHosts = new Set(
			bundle.privateHosts.map((h) => h.toLowerCase()),
		);
		const pages: Record<string, RenderedPage> = {};
		const continuity: ContinuityRecord[] = [];

		for (const page of bundle.pages) {
			const url = normalizeWorldUrl(page.url) ?? page.url;
			const host = new URL(url).hostname.toLowerCase();
			pages[url] = {
				url,
				status: page.status,
				contentType: page.contentType,
				body: page.body,
			};
			continuity.push({
				url,
				host,
				private: this.privateHosts.has(host),
				status: page.status,
				summary: page.summary,
				facts: [...page.facts],
				links: [...page.links],
			});
		}

		this.state = {
			version: 1,
			runId,
			bundlePath,
			sourceHash: bundle.sourceHash,
			coldRenders: 0,
			compactedCount: 0,
			pages,
			continuity,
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
		const host = new URL(normalized).hostname.toLowerCase();
		if (!allowPrivate && this.privateHosts.has(host)) return undefined;
		return page;
	}

	getContinuityContext(allowPrivate: boolean): {
		compactedSummary?: string;
		recent: ContinuityRecord[];
	} {
		const recent = this.state.continuity.filter(
			(record) => allowPrivate || !record.private,
		);
		const parts: string[] = [];
		if (this.state.compactedPublicSummary) {
			parts.push(this.state.compactedPublicSummary);
		}
		if (allowPrivate && this.state.compactedPrivateSummary) {
			parts.push(this.state.compactedPrivateSummary);
		}
		return {
			compactedSummary: parts.length > 0 ? parts.join('\n') : undefined,
			recent,
		};
	}

	recordColdRender(page: RenderedPage, record: ContinuityRecord): void {
		this.state.pages[page.url] = page;
		this.state.continuity.push(record);
		this.state.coldRenders += 1;
		this.maybeCompact();
		this.persist();
	}

	private maybeCompact(): void {
		if (
			this.state.coldRenders < COMPACT_THRESHOLD ||
			this.state.continuity.length <= COMPACT_THRESHOLD
		) {
			return;
		}
		const cut = this.state.continuity.length - KEEP_RECENT;
		if (cut <= 0) return;
		const older = this.state.continuity.splice(0, cut);
		const publicLines: string[] = [];
		const privateLines: string[] = [];
		for (const item of older) {
			const factPart =
				item.facts.length > 0 ? ` Facts: ${item.facts.join('; ')}` : '';
			const line = `- [${item.status}] ${item.url}: ${item.summary}${factPart}`;
			if (item.private) {
				privateLines.push(line);
			} else {
				publicLines.push(line);
			}
		}
		if (publicLines.length > 0) {
			this.state.compactedPublicSummary = [
				this.state.compactedPublicSummary,
				...publicLines,
			]
				.filter(Boolean)
				.join('\n');
		}
		if (privateLines.length > 0) {
			this.state.compactedPrivateSummary = [
				this.state.compactedPrivateSummary,
				...privateLines,
			]
				.filter(Boolean)
				.join('\n');
		}
		this.state.compactedCount += older.length;
	}

	private persist(): void {
		mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
		writeFileSync(this.path, `${JSON.stringify(this.state, null, 2)}\n`, {
			encoding: 'utf8',
			mode: 0o600,
		});
	}
}
