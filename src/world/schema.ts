import { z } from 'zod';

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

const VmUsernameSchema = z
	.string()
	.trim()
	.regex(/^[a-z_][a-z0-9_-]{0,31}$/, 'Invalid VM username')
	.refine((u) => u !== 'root', 'VM username cannot be root');

const VmHostnameSchema = z
	.string()
	.trim()
	.toLowerCase()
	.regex(
		/^(?=.{1,63}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/,
		'Invalid VM hostname',
	);

const VmModelAliasSchema = z
	.string()
	.trim()
	.regex(
		/^(?=.{1,128}$)[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/,
		'Invalid VM model alias',
	);

const VmInferenceUrlSchema = z
	.string()
	.trim()
	.transform((raw) => raw.replace(/\/$/, ''))
	.refine((raw) => {
		try {
			const url = new URL(raw);
			const host = url.hostname.toLowerCase();
			return (
				url.protocol === 'http:' &&
				!url.username &&
				!url.password &&
				!url.search &&
				!url.hash &&
				host !== 'localhost' &&
				!host.endsWith('.localhost') &&
				host !== '127.0.0.1' &&
				host !== '::1'
			);
		} catch {
			return false;
		}
	}, 'Expected an http:// inference URL with a non-loopback hostname');

export const WorldVmConfigSchema = z
	.object({
		username: VmUsernameSchema.optional(),
		hostname: VmHostnameSchema.optional(),
		inferenceUrl: VmInferenceUrlSchema.optional(),
		modelAlias: VmModelAliasSchema.optional(),
	})
	.strict();

export const WorldSetupScriptSchema = z
	.string()
	.trim()
	.min(1, 'Setup script cannot be empty')
	.max(32000)
	.refine((script) => !script.includes('\0'), 'NUL bytes are not allowed');

export const WorldSetupConfigSchema = z
	.object({
		script: WorldSetupScriptSchema,
		allowHosts: z.array(WorldHostSchema).max(50).optional(),
	})
	.strict();

export const WorldSetupSchema = z.union([
	WorldSetupScriptSchema,
	WorldSetupConfigSchema,
]);

export const WorldSourceSchema = z
	.object({
		title: z.string().trim().min(1).max(200).optional(),
		now: IsoInstantSchema,
		premise: z.string().trim().min(1).max(16000),
		vm: WorldVmConfigSchema.optional(),
		setup: WorldSetupSchema.optional(),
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
	vm: WorldVmConfigSchema.optional(),
	setup: WorldSetupSchema.optional(),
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
});

export type WorldExternalPolicy = z.infer<typeof WorldExternalPolicySchema>;
export type PageOrigin = z.infer<typeof PageOriginSchema>;
export type DecisionAction = z.infer<typeof DecisionActionSchema>;
export type DecisionSource = z.infer<typeof DecisionSourceSchema>;
export type WorldVmConfig = z.infer<typeof WorldVmConfigSchema>;
export type WorldSetupConfig = z.infer<typeof WorldSetupConfigSchema>;
export type WorldSetup = z.infer<typeof WorldSetupSchema>;
export type WorldRouting = z.infer<typeof WorldRoutingSchema>;
export type LoreEntry = z.infer<typeof LoreEntrySchema>;
export type WorldSource = z.infer<typeof WorldSourceSchema>;
export type SiteBlueprint = z.infer<typeof SiteBlueprintSchema>;
export type HomeFile = z.infer<typeof HomeFileSchema>;
export type SeedPage = z.infer<typeof SeedPageSchema>;
export type WorldBundle = z.infer<typeof WorldBundleSchema>;
export type RenderedPage = z.infer<typeof RenderedPageSchema>;
export type MutationEvent = z.infer<typeof MutationEventSchema>;
export type DecisionRecord = z.infer<typeof DecisionRecordSchema>;
export type TurnTiming = z.infer<typeof TurnTimingSchema>;
export type TimeJumpRecord = z.infer<typeof TimeJumpRecordSchema>;
export type RunWorldState = z.infer<typeof RunWorldStateSchema>;
