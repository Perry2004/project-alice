import type {
	DecisionRecord,
	HomeFile,
	LoreEntry,
	MutationEvent,
	PageOrigin,
	RunWorldState as PersistedRunWorldState,
	RenderedPage,
	SeedPage,
	SiteBlueprint,
	WorldBundle,
	WorldRouting,
	WorldSource,
} from '@alice/world-types';

export type {
	DecisionRecord,
	HomeFile,
	LoreEntry,
	MutationEvent,
	PageOrigin,
	PersistedRunWorldState,
	RenderedPage,
	SeedPage,
	SiteBlueprint,
	WorldBundle,
	WorldRouting,
	WorldSource,
};

export const THINKING_LEVELS = [
	'off',
	'minimal',
	'low',
	'medium',
	'high',
	'xhigh',
	'max',
] as const;

export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

export interface PublicAppConfig {
	baseUrl: string;
	model: string;
	worldModel: string;
	enrichModel: string;
	decisionModel: string;
	decisionUrl: string;
	thinking: ThinkingLevel;
	world: string;
	hasApiKey: boolean;
	hasDecisionApiKey: boolean;
}

export interface AppConfigUpdate {
	baseUrl?: string;
	model?: string;
	worldModel?: string;
	enrichModel?: string;
	decisionModel?: string;
	decisionUrl?: string;
	thinking?: ThinkingLevel;
	world?: string;
	apiKey?: string;
	decisionApiKey?: string;
}

export interface ActiveRunState {
	runId: string;
	world: string;
	bundlePath: string;
	model: string;
	worldModel: string;
	decisionModel: string;
	thinking: ThinkingLevel;
	status: 'booting' | 'idle' | 'running' | 'ended' | 'error';
	error?: string;
	startedAt: string;
	lastActivityAt: number;
	idleTimeoutMs: number;
}

export interface LiveToolItem {
	id: string;
	name: string;
	summary: string;
	status: 'running' | 'done' | 'error';
	durationMs?: number;
}

export interface LiveTurnSnapshot {
	userPrompt: string | null;
	thinking: string;
	text: string;
	tools: LiveToolItem[];
}

export interface ActiveEnrichState {
	world: string;
	model: string;
	thinking: ThinkingLevel;
	force: boolean;
	status: 'running' | 'complete' | 'error' | 'cancelled';
	error?: string;
	startedAt: string;
}

export interface LiveEnrichSnapshot {
	thinking: string;
	text: string;
	pendingTool: string | null;
	statusLine: string | null;
}

export interface CheckpointSummary {
	hasCheckpoint: boolean;
	checkpointStage: string | null;
	checkpointAuditPass: number | null;
}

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
	liveStatus?: ActiveRunState['status'];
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

export interface RenderedWorldPage extends Omit<RenderedPage, 'private'> {
	isPrivate: boolean;
}

export interface RunWorldState
	extends Omit<PersistedRunWorldState, 'version' | 'pages'> {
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

export type WorldSourceStatus = 'fresh' | 'stale' | 'missing' | 'unenriched';

export interface WorldSummary {
	name: string;
	title: string;
	clock: string;
	builtAt: string;
	builderModel: string;
	hasWorldYaml: boolean;
	hasBundle: boolean;
	sourceStatus: WorldSourceStatus;
	auditStatus: string;
	loreCount: number;
	homeFilesCount: number;
	seedPagesCount: number;
	privateHostsCount: number;
	hasEnrichTrace: boolean;
	hasCheckpoint: boolean;
	checkpointStage: string | null;
	checkpointAuditPass: number | null;
	isEnriching: boolean;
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
		'sourceHash' | 'builtAt' | 'builderModel' | 'premise' | 'routing' | 'sites'
	> {
	name: string;
	version: number;
	title: string;
	clock: string;
	hasBundle: boolean;
	hasWorldYaml: boolean;
	sourceStatus: WorldSourceStatus;
	auditStatus: string;
	allowedHosts: string[];
	privateHosts: string[];
	lore: BundleLoreEntry[];
	homeFiles: BundleHomeFile[];
	seedPages: BundleSeedPage[];
	rawBundleYaml: string;
	rawWorldYaml: string | null;
	enrichTrace: EnrichTrace | null;
	checkpoint: CheckpointSummary;
	activeEnrich: ActiveEnrichState | null;
}

export interface EnrichToolCall {
	toolCallId: string;
	toolName: string;
	input: unknown;
	output: unknown;
	summary: string;
	isError: boolean;
	htmlPreview?: {
		html: string;
		url?: string;
		title?: string;
		badge?: string;
	};
}

export interface EnrichStepUsage {
	inputTokens: number;
	outputTokens: number;
	reasoningTokens: number;
	cacheReadTokens: number;
	totalTokens: number;
}

export type EnrichTimelineEvent =
	| {
			kind: 'step';
			id: string;
			at: string;
			phase: 'build' | 'repair';
			step: number;
			finishReason: string;
			usage: EnrichStepUsage | null;
			reasoning: string | null;
			text: string | null;
			toolCalls: EnrichToolCall[];
	  }
	| {
			kind: 'audit';
			id: string;
			at: string;
			pass: number;
			durationMs: number | null;
			usage: EnrichStepUsage | null;
			reasoning: string | null;
			passed: boolean;
			issues: Array<{
				category: string;
				location: string;
				description: string;
			}>;
	  }
	| {
			kind: 'compact';
			id: string;
			at: string;
			phase: 'build' | 'repair';
			step: number;
			inputTokens: number;
			threshold: number;
			olderMessages: number;
			recentMessages: number;
			usage: EnrichStepUsage | null;
			summary: string | null;
	  }
	| {
			kind: 'complete';
			id: string;
			at: string;
			elapsedMs: number;
			outPath: string;
			counts: { sites: number; lore: number; home: number; pages: number };
			external: string;
			auditPassed: boolean;
			warnings: string[];
	  }
	| {
			kind: 'error';
			id: string;
			at: string;
			elapsedMs: number | null;
			message: string;
	  };

export interface EnrichTrace {
	id: string;
	world: string | null;
	worldPath: string;
	outPath: string;
	sourceHash: string;
	title: string;
	clock: string;
	timestamp: string;
	model: string;
	thinkingLevel: string;
	systemPrompt: string;
	userPrompt: string;
	status: 'complete' | 'error' | 'incomplete';
	auditPassed: boolean | null;
	elapsedMs: number | null;
	stepCount: number;
	toolCallCount: number;
	auditCount: number;
	compactionCount: number;
	totalTokens: number;
	reasoningTokens: number;
	events: EnrichTimelineEvent[];
	rawJsonl: string;
}
