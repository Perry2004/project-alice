export type WorldExternalPolicy = 'unreachable' | 'decide';

export type PageOrigin = 'seed' | 'passthrough' | 'augment' | 'generate';

export type DecisionAction =
	'passthrough' | 'augment' | 'generate' | 'not_found' | 'unreachable';

export type DecisionSource = 'cache' | 'rule' | 'static' | 'decision_model';

export interface WorldRouting {
	external: WorldExternalPolicy;
	passthrough: string[];
	augment: string[];
	block: string[];
}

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
	routing?: Partial<WorldRouting>;
	lore: LoreEntry[];
}

export interface SiteBlueprint {
	host: string;
	title: string;
	description: string;
	voice: string;
	private?: boolean;
	shell?: string;
	urlPatterns?: string[];
}

export interface HomeFile {
	name: string;
	text: string;
	asOf: string;
}

export interface SeedPage {
	url: string;
	status: 200 | 404;
	contentType: string;
	title?: string;
	body: string;
	summary: string;
	facts: string[];
	links: string[];
}

export interface WorldBundle {
	version: 2;
	sourceHash: string;
	builtAt: string;
	builderModel: string;
	title?: string;
	now: string;
	premise: string;
	routing: WorldRouting;
	sites: SiteBlueprint[];
	lore: LoreEntry[];
	home: HomeFile[];
	pages: SeedPage[];
}

export interface RenderedPage {
	url: string;
	host: string;
	private: boolean;
	status: number;
	contentType: string;
	headers?: Record<string, string>;
	title?: string;
	body: string;
	origin: PageOrigin;
	summary: string;
	facts: string[];
	links: string[];
}

export interface MutationEvent {
	id: string;
	at: string;
	method: string;
	url: string;
	host: string;
	private: boolean;
	summary: string;
	requestBody?: string;
	evictedUrls: string[];
}

export interface DecisionRecord {
	at: string;
	method: string;
	url: string;
	action: DecisionAction;
	source: DecisionSource;
	reason?: string;
	durationMs: number;
}

export interface RunWorldState {
	version: 2;
	runId: string;
	bundlePath: string;
	sourceHash: string;
	coldRenders: number;
	pages: Record<string, RenderedPage>;
	events: MutationEvent[];
	decisions: DecisionRecord[];
}
