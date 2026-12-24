import type {
	ContinuityRecord,
	HomeFile,
	LoreEntry,
	RunWorldState as PersistedRunWorldState,
	RenderedPage,
	SeedPage,
	WorldBundle,
	WorldPageStatus,
	WorldSource,
} from '@alice/world-types';

export type {
	ContinuityRecord,
	HomeFile,
	LoreEntry,
	PersistedRunWorldState,
	RenderedPage,
	SeedPage,
	WorldBundle,
	WorldPageStatus,
	WorldSource,
};

export interface RunSummary {
	id: string;
	world: string | null;
	timestamp: string;
	guestClock: string | null;
	model: string;
	thinkingLevel: string;
	hasThinkingText: boolean;
	guestDurationMs: number | null;
	turnCount: number;
	toolCallCount: number;
	totalTokens: number;
	reasoningTokens: number;
	coldMisses: number;
	hasWorldJson: boolean;
	promptPreview: string;
	isLocal?: boolean;
}

export interface TokenUsage {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	reasoning: number;
	totalTokens: number;
}

export interface ImageAttachment {
	src: string;
	mimeType: string;
	alt?: string;
}

export interface HtmlDocument {
	offset: number;
	url?: string;
	title?: string;
	html: string;
	matchedWorldPage?: boolean;
}

export type ToolOutputKind =
	'html' | 'image' | 'json' | 'yaml' | 'code' | 'text';

export interface ToolResultParsed {
	toolCallId: string;
	toolName: string;
	isError: boolean;
	durationMs: number | null;
	timestamp: string | null;
	rawText: string;
	images: ImageAttachment[];
	htmlDocs: HtmlDocument[];
	kind: ToolOutputKind;
	language: string;
}

export interface ThinkingBlock {
	type: 'thinking';
	id: string;
	thinking: string | null;
	reasoningTokens: number;
	hasEncryptedSignature: boolean;
}

export interface ToolBlock {
	type: 'tool';
	id: string;
	toolCallId: string;
	name: string;
	arguments: Record<string, unknown>;
	summary: string;
	result: ToolResultParsed | null;
}

export interface AssistantTextBlock {
	type: 'text';
	id: string;
	text: string;
}

export interface ImageBlock {
	type: 'image';
	id: string;
	image: ImageAttachment;
}

export type TurnBlock =
	ThinkingBlock | ToolBlock | AssistantTextBlock | ImageBlock;

export interface UserMessage {
	id: string;
	index: number;
	timestamp: string | null;
	text: string;
	images: ImageAttachment[];
}

export type TraceEvent =
	{ kind: 'user'; message: UserMessage } | { kind: 'assistant'; turn: Turn };

export interface Turn {
	id: string;
	index: number;
	timestamp: string | null;
	model: string;
	thinkingLevel: string | null;
	durationMs: number | null;
	stopReason: string | null;
	errorMessage: string | null;
	usage: TokenUsage | null;
	blocks: TurnBlock[];
}

export interface RenderedWorldPage
	extends Omit<RenderedPage, 'status'>,
		Pick<ContinuityRecord, 'host' | 'facts' | 'links'> {
	status: number;
	origin: 'seed' | 'dynamic' | 'unknown';
	isPrivate: boolean;
	summary?: string;
}

export interface RunWorldState
	extends Omit<PersistedRunWorldState, 'version' | 'pages' | 'continuity'> {
	version: number;
	pages: RenderedWorldPage[];
}

export interface RunTrace {
	id: string;
	sessionId: string | null;
	cwd: string | null;
	world: string | null;
	hostTimestamp: string | null;
	guestClock: string | null;
	guestDurationMs: number | null;
	model: string;
	provider: string | null;
	thinkingLevel: string;
	prompt: string;
	promptImages: ImageAttachment[];
	systemPreamble: string | null;
	turns: Turn[];
	timeline: TraceEvent[];
	totalTokens: number;
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	reasoningTokens: number;
	toolCallCount: number;
	coldMisses: number;
	worldState: RunWorldState | null;
	rawJsonl: string;
}

export interface BundleSummary {
	name: string;
	title: string;
	clock: string;
	builtAt: string;
	builderModel: string;
	sourceStatus: 'fresh' | 'stale' | 'missing';
	auditStatus: string;
	loreCount: number;
	homeFilesCount: number;
	seedPagesCount: number;
	privateHostsCount: number;
	isLocal?: boolean;
}

export interface BundleLoreEntry extends Pick<LoreEntry, 'id' | 'content'> {
	isPrivate: boolean;
	isSecret: boolean;
	tags: string[];
}

export interface BundleHomeFile extends HomeFile {
	path: string;
}

export interface BundleSeedPage extends Omit<SeedPage, 'status'> {
	host: string;
	isPrivate: boolean;
	status: number;
}

export interface ParsedBundle
	extends Pick<
		WorldBundle,
		'sourceHash' | 'builtAt' | 'builderModel' | 'premise' | 'privateHosts'
	> {
	name: string;
	version: number;
	title: string;
	clock: string;
	sourceStatus: 'fresh' | 'stale' | 'missing';
	auditStatus: string;
	allowedHosts: string[];
	lore: BundleLoreEntry[];
	homeFiles: BundleHomeFile[];
	seedPages: BundleSeedPage[];
	rawBundleYaml: string;
	rawWorldYaml: string | null;
}
