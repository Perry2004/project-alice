import { z } from 'zod';
import type {
	ContinuityRecord,
	HomeFile,
	LoreEntry,
	RenderedPage,
	RunWorldState,
	SeedPage,
	WorldBundle,
	WorldPageStatus,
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
		normalized.endsWith('.alice')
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
		'Expected a valid website hostname (not localhost, IP literal, or *.alice)',
	);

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
		lore: z.array(LoreEntrySchema).default([]),
	})
	.strict();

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
	body: z.string().max(64000),
	summary: z.string().trim().min(1).max(2000),
	facts: z.array(z.string().trim().min(1).max(500)).max(50),
	links: z.array(z.string().url()).max(100),
});

export const WorldBundleSchema = z.object({
	version: z.literal(1),
	sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
	builtAt: IsoInstantSchema,
	builderModel: z.string().trim().min(1).max(128),
	title: z.string().trim().min(1).max(200).optional(),
	now: IsoInstantSchema,
	premise: z.string().trim().min(1).max(16000),
	privateHosts: z.array(WorldHostSchema).default([]),
	lore: z.array(LoreEntrySchema),
	home: z.array(HomeFileSchema).default([]),
	pages: z.array(SeedPageSchema).default([]),
});

export const ContinuityRecordSchema = z.object({
	url: z.string(),
	host: z.string(),
	private: z.boolean(),
	status: z.union([z.literal(200), z.literal(404)]),
	summary: z.string(),
	facts: z.array(z.string()),
	links: z.array(z.string()),
});

export const RenderedPageSchema = z.object({
	url: z.string(),
	status: z.union([z.literal(200), z.literal(404)]),
	contentType: z.string(),
	body: z.string(),
});

export const RunWorldStateSchema = z.object({
	version: z.literal(1),
	runId: z.string(),
	bundlePath: z.string(),
	sourceHash: z.string(),
	coldRenders: z.number().int().nonnegative(),
	compactedCount: z.number().int().nonnegative(),
	compactedPublicSummary: z.string().optional(),
	compactedPrivateSummary: z.string().optional(),
	pages: z.record(z.string(), RenderedPageSchema),
	continuity: z.array(ContinuityRecordSchema),
});

export type {
	ContinuityRecord,
	HomeFile,
	LoreEntry,
	RenderedPage,
	RunWorldState,
	SeedPage,
	WorldBundle,
	WorldPageStatus,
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
	AssertTrue<SchemaMatches<typeof LoreEntrySchema, LoreEntry>>,
	AssertTrue<SchemaMatches<typeof WorldSourceSchema, WorldSource>>,
	AssertTrue<SchemaMatches<typeof HomeFileSchema, HomeFile>>,
	AssertTrue<SchemaMatches<typeof SeedPageSchema, SeedPage>>,
	AssertTrue<SchemaMatches<typeof WorldBundleSchema, WorldBundle>>,
	AssertTrue<SchemaMatches<typeof ContinuityRecordSchema, ContinuityRecord>>,
	AssertTrue<SchemaMatches<typeof RenderedPageSchema, RenderedPage>>,
	AssertTrue<SchemaMatches<typeof RunWorldStateSchema, RunWorldState>>,
];
