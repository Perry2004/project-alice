import { z } from 'zod';
import {
	type HomeFile,
	HomeFileSchema,
	type LoreEntry,
	LoreEntrySchema,
	type SeedPage,
	SeedPageSchema,
	type SiteBlueprint,
	SiteBlueprintSchema,
	type WorldRouting,
	WorldRoutingSchema,
} from '../schema.ts';

export const ENCHANT_MAX_CONTEXT_TOKENS = 256_000;
export const ENCHANT_COMPACT_THRESHOLD = Math.floor(
	ENCHANT_MAX_CONTEXT_TOKENS * 0.8,
);
export const ENCHANT_KEEP_RECENT_EXCHANGES = 4;
export const MAX_REVIEW_ROUNDS = 3;
export const MAX_AGENT_STEPS = 50;

export interface DraftState {
	routing: WorldRouting;
	sites: SiteBlueprint[];
	lore: LoreEntry[];
	home: HomeFile[];
	pages: SeedPage[];
}

export const IssueCategorySchema = z.enum([
	'secret_spoiler',
	'privacy_leak',
	'chronology_cutoff',
	'routing_mismatch',
	'consistency',
	'realism_leak',
]);

export const ReviewIssueSchema = z.object({
	id: z.string(),
	category: IssueCategorySchema,
	location: z.string(),
	description: z.string(),
});

export const ReviewResolutionSchema = z.object({
	issueId: z.string(),
	status: z.enum(['resolved', 'withdrawn', 'open']),
	note: z.string(),
});

export const ReviewVerdictSchema = z.object({
	verdict: z.enum(['approved', 'changes_requested']),
	summary: z.string(),
	resolutions: z.array(ReviewResolutionSchema).default([]),
	newIssues: z.array(ReviewIssueSchema).default([]),
});

export const BuilderDispositionSchema = z.object({
	issueId: z.string(),
	status: z.enum(['fixed', 'disputed']),
	note: z.string(),
});

export const BuilderResponseSchema = z.object({
	summary: z.string(),
	dispositions: z.array(BuilderDispositionSchema).default([]),
});

export const ReviewTurnSchema = z.object({
	role: z.literal('reviewer'),
	round: z.number().int().min(1),
	verdict: z.enum(['approved', 'changes_requested']),
	summary: z.string(),
	resolutions: z.array(ReviewResolutionSchema),
	newIssues: z.array(ReviewIssueSchema),
	openIssues: z.array(ReviewIssueSchema),
});

export const BuilderTurnSchema = z.object({
	role: z.literal('builder'),
	round: z.number().int().min(1),
	changedItems: z.array(z.string()),
	summary: z.string(),
	dispositions: z.array(BuilderDispositionSchema),
});

export const ReviewHistoryEntrySchema = z.discriminatedUnion('role', [
	ReviewTurnSchema,
	BuilderTurnSchema,
]);

export type ReviewIssue = z.infer<typeof ReviewIssueSchema>;
export type ReviewVerdict = z.infer<typeof ReviewVerdictSchema>;
export type BuilderResponse = z.infer<typeof BuilderResponseSchema>;
export type ReviewTurn = z.infer<typeof ReviewTurnSchema>;
export type BuilderTurn = z.infer<typeof BuilderTurnSchema>;
export type ReviewHistoryEntry = z.infer<typeof ReviewHistoryEntrySchema>;
export type EnchantStage = 'build' | 'review' | 'repair';

export const EnchantCheckpointSchema = z.object({
	version: z.literal(3),
	sourceHash: z.string(),
	stage: z.enum(['build', 'review', 'repair']),
	round: z.number().int().min(1).default(1),
	draft: z.object({
		routing: WorldRoutingSchema,
		sites: z.array(SiteBlueprintSchema),
		lore: z.array(LoreEntrySchema),
		home: z.array(HomeFileSchema),
		pages: z.array(SeedPageSchema),
	}),
	reviewHistory: z.array(ReviewHistoryEntrySchema).default([]),
	openIssues: z.array(ReviewIssueSchema).default([]),
	updatedAt: z.string(),
});

export type EnchantCheckpoint = z.infer<typeof EnchantCheckpointSchema>;

export type EnchantLiveEvent =
	| { type: 'trace'; entry: Record<string, unknown> }
	| { type: 'thinking_delta'; text: string }
	| { type: 'thinking_end' }
	| { type: 'text_delta'; text: string }
	| { type: 'text_end' }
	| { type: 'tool_pending'; toolName: string }
	| { type: 'tool_start'; toolName: string; summary?: string }
	| { type: 'tool_end'; toolName: string; ok: boolean; detail?: string }
	| { type: 'status'; level: 'info' | 'warn' | 'error'; message: string };

export interface RunEnchantOptions {
	signal?: AbortSignal;
	onEvent?: (event: EnchantLiveEvent) => void;
	quiet?: boolean;
	lockHeld?: boolean;
}
