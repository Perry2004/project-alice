import { z } from 'zod';

export const PageOriginSchema = z.enum([
	'seed',
	'passthrough',
	'augment',
	'generate',
]);

export const DecisionActionSchema = z.enum([
	'passthrough',
	'augment',
	'generate',
	'not_found',
	'unreachable',
]);

export const DecisionSourceSchema = z.enum([
	'cache',
	'rule',
	'static',
	'decision_model',
]);

export const RenderedPageSchema = z.object({
	url: z.string(),
	host: z.string(),
	private: z.boolean(),
	status: z.number().int().min(100).max(599),
	contentType: z.string(),
	headers: z.record(z.string(), z.string()).optional(),
	title: z.string().optional(),
	body: z.string(),
	origin: PageOriginSchema,
	summary: z.string(),
	facts: z.array(z.string()),
	links: z.array(z.string()),
});

export const MutationEventSchema = z.object({
	id: z.string(),
	at: z.string(),
	method: z.string(),
	url: z.string(),
	host: z.string(),
	private: z.boolean(),
	summary: z.string(),
	requestBody: z.string().optional(),
	evictedUrls: z.array(z.string()),
});

export const DecisionResponseSchema = z.object({
	status: z.number().int().min(100).max(599),
	contentType: z.string(),
	title: z.string().optional(),
	body: z.string(),
	origin: PageOriginSchema,
	summary: z.string().optional(),
});

export const DecisionRecordSchema = z.object({
	at: z.string(),
	method: z.string(),
	url: z.string(),
	action: DecisionActionSchema,
	source: DecisionSourceSchema,
	reason: z.string().optional(),
	durationMs: z.number().nonnegative(),
	turnIndex: z.number().int().positive().optional(),
	response: DecisionResponseSchema.optional(),
});

export const TurnTimingSchema = z.object({
	turnIndex: z.number().int().positive(),
	guestMs: z.number().nonnegative(),
	realMs: z.number().nonnegative(),
	pausedMs: z.number().nonnegative(),
});

export const TimeJumpRecordSchema = z.object({
	id: z.string(),
	from: z.string(),
	to: z.string(),
	deltaMs: z.number().positive(),
	note: z.string().optional(),
	evictedCount: z.number().int().nonnegative(),
	evictedUrls: z.array(z.string()).optional(),
});

export const SearchCitationSchema = z.object({
	url: z.string(),
	title: z.string(),
	snippet: z.string(),
	publishedDate: z.string().optional(),
	host: z.string(),
});

export const SearchStubSchema = z.object({
	url: z.string(),
	host: z.string(),
	title: z.string(),
	snippet: z.string(),
	publishedDate: z.string().optional(),
	query: z.string(),
	at: z.string(),
});

export const SearchCacheEntrySchema = z.object({
	key: z.string(),
	query: z.string(),
	domain: z.string().optional(),
	summary: z.string(),
	citations: z.array(SearchCitationSchema),
	at: z.string(),
});

export const RunWorldStateSchema = z.object({
	version: z.literal(2),
	runId: z.string(),
	bundlePath: z.string(),
	sourceHash: z.string(),
	coldRenders: z.number().int().nonnegative(),
	pages: z.record(z.string(), RenderedPageSchema),
	events: z.array(MutationEventSchema),
	decisions: z.array(DecisionRecordSchema),
	turnTimings: z.array(TurnTimingSchema).optional(),
	timeJumps: z.array(TimeJumpRecordSchema).optional(),
	discoveredHosts: z.array(z.string()).optional(),
	searchCache: z.record(z.string(), SearchCacheEntrySchema).optional(),
	searchStubs: z.record(z.string(), SearchStubSchema).optional(),
});

export type PageOrigin = z.infer<typeof PageOriginSchema>;
export type DecisionAction = z.infer<typeof DecisionActionSchema>;
export type DecisionSource = z.infer<typeof DecisionSourceSchema>;
export type RenderedPage = z.infer<typeof RenderedPageSchema>;
export type MutationEvent = z.infer<typeof MutationEventSchema>;
export type DecisionRecord = z.infer<typeof DecisionRecordSchema>;
export type TurnTiming = z.infer<typeof TurnTimingSchema>;
export type TimeJumpRecord = z.infer<typeof TimeJumpRecordSchema>;
export type SearchCitation = z.infer<typeof SearchCitationSchema>;
export type SearchStub = z.infer<typeof SearchStubSchema>;
export type SearchCacheEntry = z.infer<typeof SearchCacheEntrySchema>;
export type RunWorldState = z.infer<typeof RunWorldStateSchema>;
