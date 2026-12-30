import type {
	ActiveEnchantState,
	CheckpointSummary,
	EnchantTrace,
	ParsedBundle,
	WorldSourceStatus,
} from '@alice/shared';
import { parseWorldSnapshot, parseWorldSource } from '@alice/shared';
import { parseEnchantTrace } from './parseEnchant.ts';

export function parseBundleData(input: {
	name: string;
	hasBundle?: boolean;
	hasWorldYaml?: boolean;
	bundle: unknown;
	worldSource?: unknown;
	sourceStatus?: WorldSourceStatus;
	rawBundleYaml: string;
	rawWorldYaml?: string | null;
	enchantEntries?: unknown[] | null;
	rawEnchantJsonl?: string | null;
	checkpoint?: CheckpointSummary;
	activeEnchant?: ActiveEnchantState | null;
	externalEnchanting?: boolean;
}): ParsedBundle {
	const raw =
		typeof input.bundle === 'object' && input.bundle !== null
			? (input.bundle as Record<string, unknown>)
			: {};

	const hasBundle = input.hasBundle ?? Boolean(input.rawBundleYaml);
	const hasWorldYaml = input.hasWorldYaml ?? Boolean(input.rawWorldYaml);
	const sourceStatus: WorldSourceStatus =
		input.sourceStatus ?? (hasBundle ? 'missing' : 'unenchanted');
	const auditObj =
		typeof raw.audit === 'object' && raw.audit !== null
			? (raw.audit as Record<string, unknown>)
			: null;
	const auditStatus = !hasBundle
		? 'unenchanted'
		: auditObj && typeof auditObj.status === 'string'
			? auditObj.status
			: sourceStatus;

	const enchantTrace: EnchantTrace | null =
		input.enchantEntries && input.rawEnchantJsonl
			? parseEnchantTrace({
					id: input.name,
					entries: input.enchantEntries,
					rawJsonl: input.rawEnchantJsonl,
				})
			: null;

	return {
		name: input.name,
		...parseWorldSnapshot(raw, input.name),
		version: typeof raw.version === 'number' ? raw.version : 2,
		hasBundle,
		hasWorldYaml,
		builtAt: typeof raw.builtAt === 'string' ? raw.builtAt : '',
		builderModel:
			typeof raw.builderModel === 'string'
				? raw.builderModel
				: hasBundle
					? 'unknown'
					: '',
		sourceHash: typeof raw.sourceHash === 'string' ? raw.sourceHash : '',
		sourceStatus,
		auditStatus,
		rawBundleYaml: input.rawBundleYaml,
		rawWorldYaml: input.rawWorldYaml ?? null,
		worldSource: parseWorldSource(input.worldSource),
		enchantTrace,
		checkpoint: input.checkpoint ?? {
			hasCheckpoint: false,
			checkpointStage: null,
			checkpointAuditPass: null,
		},
		activeEnchant: input.activeEnchant ?? null,
		externalEnchanting: Boolean(input.externalEnchanting),
	};
}
