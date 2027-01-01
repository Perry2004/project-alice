import type { WorldSource } from '@alice/shared';

export const WORLD_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const LORE_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

export type ExternalPolicyChoice = 'auto' | 'decide' | 'unreachable';

export interface LoreDraftItem {
	key: string;
	id: string;
	content: string;
	isPrivate: boolean;
	isSecret: boolean;
}

export interface WorldFormState {
	title: string;
	nowUtc: string;
	originalNowIso?: string;
	premise: string;
	vm?: WorldSource['vm'];
	setup?: WorldSource['setup'];
	external: ExternalPolicyChoice;
	search: boolean;
	explicitSearchTrue?: boolean;
	explicitEmptyLists?: {
		passthrough?: boolean;
		augment?: boolean;
		block?: boolean;
	};
	passthroughText: string;
	augmentText: string;
	blockText: string;
	lore: LoreDraftItem[];
}

export function slugifyWorldName(raw: string): string {
	return raw
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 64)
		.replace(/-+$/g, '');
}

export function isValidWorldSlug(slug: string): boolean {
	return WORLD_SLUG_RE.test(slug);
}

export function currentUtcInputValue(): string {
	return new Date().toISOString().slice(0, 16);
}

export function isoToUtcInput(iso: string): string {
	const ms = Date.parse(iso);
	if (Number.isNaN(ms)) return currentUtcInputValue();
	return new Date(ms).toISOString().slice(0, 16);
}

export function utcInputToDate(value: string): Date | undefined {
	const datePart = value.split('T')[0];
	if (!datePart) return undefined;
	const [y, m, d] = datePart.split('-').map(Number);
	if (!y || !m || !d) return undefined;
	return new Date(y, m - 1, d);
}

export function utcInputTime(value: string): string {
	return value.split('T')[1]?.slice(0, 5) ?? '00:00';
}

export function formatLocalDateYmd(date: Date): string {
	const y = String(date.getFullYear()).padStart(4, '0');
	const m = String(date.getMonth() + 1).padStart(2, '0');
	const d = String(date.getDate()).padStart(2, '0');
	return `${y}-${m}-${d}`;
}

export function withUtcDate(value: string, date: Date): string {
	const time = utcInputTime(value);
	return `${formatLocalDateYmd(date)}T${time}`;
}

export function withUtcTime(value: string, time: string): string {
	const datePart = value.split('T')[0] || currentUtcInputValue().slice(0, 10);
	return `${datePart}T${time}`;
}

export function utcInputToIso(value: string): string {
	const trimmed = value.trim();
	if (!trimmed) return '';
	const [datePart, timePart] = trimmed.split('T');
	if (!datePart || !timePart || !/^\d{2}:\d{2}(:\d{2})?$/.test(timePart)) {
		return '';
	}
	const withSeconds = timePart.length === 5 ? `${timePart}:00` : timePart;
	const candidate = `${datePart}T${withSeconds}Z`;
	const ms = Date.parse(candidate);
	if (Number.isNaN(ms)) return '';
	return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function parseDomainLines(text: string): string[] {
	return text
		.split(/[\n,]+/)
		.map((line) => line.trim().toLowerCase())
		.filter(Boolean);
}

export function formatDomainLines(list?: string[]): string {
	return (list ?? []).join('\n');
}

export function emptyWorldFormState(): WorldFormState {
	return {
		title: '',
		nowUtc: currentUtcInputValue(),
		premise: '',
		external: 'auto',
		search: true,
		passthroughText: '',
		augmentText: '',
		blockText: '',
		lore: [],
	};
}

export function worldSourceToFormState(
	source: WorldSource,
	options?: { asCopy?: boolean; fallbackTitle?: string },
): WorldFormState {
	const baseTitle = source.title?.trim() || options?.fallbackTitle || '';
	const title = options?.asCopy && baseTitle ? `${baseTitle} Copy` : baseTitle;
	const routing = source.routing;
	return {
		title,
		nowUtc: isoToUtcInput(source.now),
		originalNowIso: source.now,
		premise: source.premise,
		...(source.vm ? { vm: source.vm } : {}),
		...(source.setup ? { setup: source.setup } : {}),
		external: routing?.external ?? 'auto',
		search: routing?.search !== false,
		explicitSearchTrue: routing?.search === true,
		explicitEmptyLists: {
			passthrough:
				routing?.passthrough !== undefined && routing.passthrough.length === 0,
			augment: routing?.augment !== undefined && routing.augment.length === 0,
			block: routing?.block !== undefined && routing.block.length === 0,
		},
		passthroughText: formatDomainLines(routing?.passthrough),
		augmentText: formatDomainLines(routing?.augment),
		blockText: formatDomainLines(routing?.block),
		lore: (source.lore ?? []).map((entry, idx) => ({
			key: `lore-${idx}-${entry.id}`,
			id: entry.id,
			content: entry.content,
			isPrivate: Boolean(entry.private),
			isSecret: Boolean(entry.secret),
		})),
	};
}

export function hasCustomRouting(state: WorldFormState): boolean {
	return (
		state.external !== 'auto' ||
		!state.search ||
		Boolean(state.explicitSearchTrue) ||
		parseDomainLines(state.passthroughText).length > 0 ||
		parseDomainLines(state.augmentText).length > 0 ||
		parseDomainLines(state.blockText).length > 0 ||
		Boolean(
			state.explicitEmptyLists?.passthrough ||
				state.explicitEmptyLists?.augment ||
				state.explicitEmptyLists?.block,
		)
	);
}

export function buildWorldSourceFromForm(state: WorldFormState): {
	source?: WorldSource;
	error?: string;
} {
	const title = state.title.trim();
	const now =
		state.originalNowIso && isoToUtcInput(state.originalNowIso) === state.nowUtc
			? state.originalNowIso
			: utcInputToIso(state.nowUtc);
	if (!now) {
		return { error: 'World clock (UTC) must be a valid date and time.' };
	}
	const premise = state.premise.trim();
	if (!premise) {
		return { error: 'Premise is required.' };
	}

	const passthrough = parseDomainLines(state.passthroughText);
	const augment = parseDomainLines(state.augmentText);
	const block = parseDomainLines(state.blockText);

	const seenLoreIds = new Set<string>();
	const lore: WorldSource['lore'] = [];
	for (let i = 0; i < state.lore.length; i += 1) {
		const item = state.lore[i];
		const id = item.id.trim();
		const content = item.content.trim();
		if (!id && !content) continue;
		if (!LORE_ID_RE.test(id)) {
			return {
				error: `Lore #${i + 1} ID "${id || '(empty)'}" must use letters, digits, dots, underscores, or hyphens.`,
			};
		}
		if (seenLoreIds.has(id)) {
			return { error: `Duplicate lore ID "${id}".` };
		}
		if (!content) {
			return { error: `Lore "${id}" must have content.` };
		}
		seenLoreIds.add(id);
		lore.push({
			id,
			content,
			...(item.isPrivate ? { private: true } : {}),
			...(item.isSecret ? { secret: true } : {}),
		});
	}

	const routingObj: NonNullable<WorldSource['routing']> = {
		...(state.external !== 'auto' ? { external: state.external } : {}),
		...(!state.search
			? { search: false }
			: state.explicitSearchTrue
				? { search: true }
				: {}),
		...(passthrough.length > 0 || state.explicitEmptyLists?.passthrough
			? { passthrough }
			: {}),
		...(augment.length > 0 || state.explicitEmptyLists?.augment
			? { augment }
			: {}),
		...(block.length > 0 || state.explicitEmptyLists?.block ? { block } : {}),
	};
	const routing = Object.keys(routingObj).length > 0 ? routingObj : undefined;

	const setup: WorldSource['setup'] | undefined =
		typeof state.setup === 'string'
			? state.setup.trim() || undefined
			: state.setup?.script.trim()
				? {
						script: state.setup.script.trim(),
						...(state.setup.allowHosts && state.setup.allowHosts.length > 0
							? {
									allowHosts: state.setup.allowHosts
										.map((host) => host.trim())
										.filter(Boolean),
								}
							: {}),
					}
				: undefined;
	const vm =
		state.vm && Object.keys(state.vm).length > 0 ? state.vm : undefined;

	return {
		source: {
			...(title ? { title } : {}),
			now,
			premise,
			...(vm ? { vm } : {}),
			...(setup ? { setup } : {}),
			...(routing ? { routing } : {}),
			lore,
		},
	};
}
