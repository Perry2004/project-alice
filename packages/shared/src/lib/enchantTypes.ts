export interface EnchantToolCall {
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

export interface EnchantStepUsage {
	inputTokens: number;
	outputTokens: number;
	reasoningTokens: number;
	cacheReadTokens: number;
	totalTokens: number;
}

export type EnchantPhase = 'build' | 'review' | 'repair';

export interface EnchantReviewIssue {
	id: string;
	category: string;
	location: string;
	description: string;
}

export interface EnchantReviewResolution {
	issueId: string;
	status: 'resolved' | 'withdrawn' | 'open';
	note: string;
}

export interface EnchantBuilderDisposition {
	issueId: string;
	status: 'fixed' | 'disputed';
	note: string;
}

export type EnchantTimelineEvent =
	| {
			kind: 'step';
			id: string;
			at: string;
			phase: EnchantPhase;
			step: number;
			finishReason: string;
			usage: EnchantStepUsage | null;
			reasoning: string | null;
			text: string | null;
			toolCalls: EnchantToolCall[];
	  }
	| {
			kind: 'review';
			id: string;
			at: string;
			round: number;
			durationMs: number | null;
			verdict: 'approved' | 'changes_requested';
			summary: string;
			resolutions: EnchantReviewResolution[];
			newIssues: EnchantReviewIssue[];
			openIssues: EnchantReviewIssue[];
	  }
	| {
			kind: 'builder_response';
			id: string;
			at: string;
			round: number;
			changedItems: string[];
			summary: string;
			dispositions: EnchantBuilderDisposition[];
	  }
	| {
			kind: 'compact';
			id: string;
			at: string;
			phase: EnchantPhase;
			step: number;
			inputTokens: number;
			threshold: number;
			olderMessages: number;
			recentMessages: number;
			usage: EnchantStepUsage | null;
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

export interface EnchantTrace {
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
	events: EnchantTimelineEvent[];
	rawJsonl: string;
}
