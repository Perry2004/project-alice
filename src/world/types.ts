export type WorldPageStatus = 200 | 404;

export interface LoreEntry {
	id: string;
	content: string;
	private?: boolean;
	secret?: boolean;
}

export interface WorldSource {
	title?: string;
	now: string;
	premise: string;
	lore: LoreEntry[];
}

export interface HomeFile {
	name: string;
	text: string;
	asOf: string;
}

export interface SeedPage {
	url: string;
	status: WorldPageStatus;
	contentType: string;
	body: string;
	summary: string;
	facts: string[];
	links: string[];
}

export interface WorldBundle {
	version: 1;
	sourceHash: string;
	builtAt: string;
	builderModel: string;
	title?: string;
	now: string;
	premise: string;
	privateHosts: string[];
	lore: LoreEntry[];
	home: HomeFile[];
	pages: SeedPage[];
}

export interface ContinuityRecord {
	url: string;
	host: string;
	private: boolean;
	status: WorldPageStatus;
	summary: string;
	facts: string[];
	links: string[];
}

export interface RenderedPage {
	url: string;
	status: WorldPageStatus;
	contentType: string;
	body: string;
}

export interface RunWorldState {
	version: 1;
	runId: string;
	bundlePath: string;
	sourceHash: string;
	coldRenders: number;
	compactedCount: number;
	compactedPublicSummary?: string;
	compactedPrivateSummary?: string;
	pages: Record<string, RenderedPage>;
	continuity: ContinuityRecord[];
}
