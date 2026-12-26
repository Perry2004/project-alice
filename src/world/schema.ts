import { z } from 'zod';
import type {
	DecisionAction,
	DecisionRecord,
	DecisionSource,
	HomeFile,
	LoreEntry,
	MutationEvent,
	PageOrigin,
	RenderedPage,
	RunWorldState,
	SeedPage,
	SiteBlueprint,
	WorldBundle,
	WorldExternalPolicy,
	WorldRouting,
	WorldSource,
} from './types.ts';

export const IsoInstantSchema = z.iso.datetime({ offset: true });

const HOSTNAME_RE =
	/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export function isAllowedWorldHost(host: string): boolean {
	const normalized = host.trim().toLowerCase();
	if (!HOSTNAME_RE.test(normalized)) return false;
	if (
		normalized === 'localhost' ||
		normalized.endsWith('.localhost') ||
		normalized === 'alice' ||
		normalized.endsWith('.alice') ||
		normalized === 'home.arpa' ||
		normalized.endsWith('.home.arpa')
	) {
		return false;
	}
	return true;
}

export const WorldHostSchema = z
	.string()
	.trim()
	.transform((host) => host.toLowerCase())
	.refine(
		isAllowedWorldHost,
		'Expected a valid website hostname (not localhost, IP literal, *.alice, or *.home.arpa)',
	);

export const DomainRuleSchema = z
	.string()
	.trim()
	.transform((rule) => rule.toLowerCase())
	.refine((rule) => {
		const host = rule.startsWith('*.') ? rule.slice(2) : rule;
		return isAllowedWorldHost(host);
	}, 'Expected a valid domain or *.domain wildcard');

export const WorldExternalPolicySchema = z.enum(['unreachable', 'decide']);

export const WorldRoutingSchema = z.object({
	external: WorldExternalPolicySchema.default('decide'),
	passthrough: z.array(DomainRuleSchema).default([]),
	augment: z.array(DomainRuleSchema).default([]),
	block: z.array(DomainRuleSchema).default([]),
});

export const PartialWorldRoutingSchema = z
	.object({
		external: WorldExternalPolicySchema.optional(),
		passthrough: z.array(DomainRuleSchema).optional(),
		augment: z.array(DomainRuleSchema).optional(),
		block: z.array(DomainRuleSchema).optional(),
	})
	.strict();

export const SafeFilenameSchema = z
	.string()
	.trim()
	.regex(/^[a-z0-9][a-z0-9_.-]{0,79}$/i, 'Invalid home filename')
	.refine(
		(name) => !/^(agents|claude)\.md$/i.test(name),
		'Reserved agent instruction filename is not allowed',
	);

export const LoreEntrySchema = z.object({
	id: z
		.string()
		.trim()
		.regex(/^[a-z0-9][a-z0-9._-]{0,63}$/i, 'Invalid lore id'),
	content: z.string().trim().min(1).max(8000),
	private: z.boolean().optional(),
	secret: z.boolean().optional(),
});

export const WorldSourceSchema = z
	.object({
		title: z.string().trim().min(1).max(200).optional(),
		now: IsoInstantSchema,
		premise: z.string().trim().min(1).max(16000),
		routing: PartialWorldRoutingSchema.optional(),
		lore: z.array(LoreEntrySchema).default([]),
	})
	.strict();

export const SiteBlueprintSchema = z.object({
	host: WorldHostSchema,
	title: z.string().trim().min(1).max(200),
	description: z.string().trim().min(1).max(1000),
	voice: z.string().trim().min(1).max(1000),
	private: z.boolean().optional(),
	shell: z
		.string()
		.max(32000)
		.refine(
			(shell) => shell.includes('{{CONTENT}}'),
			'Site shell must include {{CONTENT}} placeholder',
		)
		.optional(),
	urlPatterns: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
});

export const HomeFileSchema = z.object({
	name: SafeFilenameSchema,
	text: z
		.string()
		.max(16000)
		.refine((text) => !text.includes('\0'), 'NUL bytes are not allowed'),
	asOf: IsoInstantSchema,
});

export const SeedPageSchema = z.object({
	url: z.string().url(),
	status: z.union([z.literal(200), z.literal(404)]),
	contentType: z.string().trim().min(1).max(120),
	title: z.string().trim().min(1).max(240).optional(),
	body: z.string().max(128000),
	summary: z.string().trim().min(1).max(2000),
	facts: z.array(z.string().trim().min(1).max(500)).max(50),
	links: z.array(z.string().url()).max(150),
});

export const WorldBundleSchema = z.object({
	version: z.literal(2),
	sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
	builtAt: IsoInstantSchema,
	builderModel: z.string().trim().min(1).max(128),
	title: z.string().trim().min(1).max(200).optional(),
	now: IsoInstantSchema,
	premise: z.string().trim().min(1).max(16000),
	routing: WorldRoutingSchema,
	sites: z.array(SiteBlueprintSchema).default([]),
	lore: z.array(LoreEntrySchema),
	home: z.array(HomeFileSchema).default([]),
	pages: z.array(SeedPageSchema).default([]),
});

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

export const DecisionRecordSchema = z.object({
	at: z.string(),
	method: z.string(),
	url: z.string(),
	action: DecisionActionSchema,
	source: DecisionSourceSchema,
	reason: z.string().optional(),
	durationMs: z.number().nonnegative(),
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
});

export type {
	DecisionAction,
	DecisionRecord,
	DecisionSource,
	HomeFile,
	LoreEntry,
	MutationEvent,
	PageOrigin,
	RenderedPage,
	RunWorldState,
	SeedPage,
	SiteBlueprint,
	WorldBundle,
	WorldExternalPolicy,
	WorldRouting,
	WorldSource,
};

type AssertTrue<T extends true> = T;
type SchemaMatches<Schema extends z.ZodType, Expected> =
	z.infer<Schema> extends Expected
		? Expected extends z.infer<Schema>
			? true
			: false
		: false;

export type _WorldSchemaTypeChecks = [
	AssertTrue<SchemaMatches<typeof WorldRoutingSchema, WorldRouting>>,
	AssertTrue<SchemaMatches<typeof LoreEntrySchema, LoreEntry>>,
	AssertTrue<SchemaMatches<typeof WorldSourceSchema, WorldSource>>,
	AssertTrue<SchemaMatches<typeof SiteBlueprintSchema, SiteBlueprint>>,
	AssertTrue<SchemaMatches<typeof HomeFileSchema, HomeFile>>,
	AssertTrue<SchemaMatches<typeof SeedPageSchema, SeedPage>>,
	AssertTrue<SchemaMatches<typeof WorldBundleSchema, WorldBundle>>,
	AssertTrue<SchemaMatches<typeof RenderedPageSchema, RenderedPage>>,
	AssertTrue<SchemaMatches<typeof MutationEventSchema, MutationEvent>>,
	AssertTrue<SchemaMatches<typeof DecisionRecordSchema, DecisionRecord>>,
	AssertTrue<SchemaMatches<typeof RunWorldStateSchema, RunWorldState>>,
];
