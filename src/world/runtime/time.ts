import type { TimeJumpRecord } from '../schema.ts';

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
const YEAR_MS = 365 * DAY_MS;

const UNIT_MS: Record<string, number> = {
	s: SECOND_MS,
	m: MINUTE_MS,
	h: HOUR_MS,
	d: DAY_MS,
	w: WEEK_MS,
	y: YEAR_MS,
};

// Matches relative forward durations like "+30m", "2h", "1d", "2w", "1y", "2h30m".
const RELATIVE_RE = /^\+?((?:\d+[smhdwy])+)$/i;
const SEGMENT_RE = /(\d+)([smhdwy])/gi;

// Matches ISO-8601 timestamps with an explicit timezone (Z or ±HH:MM / ±HHMM).
const ISO_PARTS_RE =
	/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|([+-])(\d{2}):?(\d{2}))$/i;

// Safe Linux / X.509 GeneralizedTime upper bound.
export const MAX_SIM_YEAR = 2200;
export const MAX_SIM_EPOCH_MS = Date.UTC(MAX_SIM_YEAR, 11, 31, 23, 59, 59);
export const MAX_TIME_NOTE_LENGTH = 1000;
export const MAX_TIME_JUMPS_IN_PROMPT = 12;
export const LIVE_TIME_JUMP_MIN_LEAD_MS = 2000;

export type TimeJumpSpec =
	| { kind: 'relative'; deltaMs: number; raw: string }
	| { kind: 'absolute'; targetMs: number; raw: string };

export class TimeJumpValidationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'TimeJumpValidationError';
	}
}

export interface ResolvedTimeJump {
	fromMs: number;
	toMs: number;
	deltaMs: number;
}

function parseStrictIsoTimestamp(raw: string): number | null {
	const match = raw.match(ISO_PARTS_RE);
	if (!match) return null;

	const year = Number.parseInt(match[1] ?? '', 10);
	const month = Number.parseInt(match[2] ?? '', 10);
	const day = Number.parseInt(match[3] ?? '', 10);
	const hour = Number.parseInt(match[4] ?? '', 10);
	const minute = Number.parseInt(match[5] ?? '', 10);
	const second = match[6] ? Number.parseInt(match[6], 10) : 0;
	const fracMs = match[7]
		? Number.parseInt(match[7].slice(0, 3).padEnd(3, '0'), 10)
		: 0;

	if (
		month < 1 ||
		month > 12 ||
		day < 1 ||
		day > 31 ||
		hour > 23 ||
		minute > 59 ||
		second > 59
	) {
		return null;
	}

	// Verify calendar validity (rejects e.g. 2037-02-29 or 2037-04-31).
	const calCheck = new Date(Date.UTC(year, month - 1, day));
	if (
		calCheck.getUTCFullYear() !== year ||
		calCheck.getUTCMonth() !== month - 1 ||
		calCheck.getUTCDate() !== day
	) {
		return null;
	}

	let tzOffsetMs = 0;
	const tzRaw = (match[8] ?? '').toUpperCase();
	if (tzRaw !== 'Z') {
		const sign = match[9] === '-' ? -1 : 1;
		const tzHours = Number.parseInt(match[10] ?? '', 10);
		const tzMinutes = Number.parseInt(match[11] ?? '', 10);
		if (tzHours > 23 || tzMinutes > 59) return null;
		tzOffsetMs = sign * (tzHours * HOUR_MS + tzMinutes * MINUTE_MS);
	}

	const utcMs =
		Date.UTC(year, month - 1, day, hour, minute, second, fracMs) - tzOffsetMs;
	return Number.isFinite(utcMs) ? utcMs : null;
}

export function parseTimeJumpSpec(rawInput: string): TimeJumpSpec {
	const raw = rawInput.trim();
	if (!raw) {
		throw Error(
			'Time value cannot be empty. Use a relative offset (e.g. +30m, 2h, 1d, 2h30m) or ISO-8601 UTC timestamp.',
		);
	}
	if (raw.startsWith('-')) {
		throw Error(
			`Time cannot move backward ("${raw}"). Only forward time jumps are supported.`,
		);
	}

	const relMatch = raw.match(RELATIVE_RE);
	if (relMatch) {
		const body = relMatch[1] ?? '';
		let totalMs = 0;
		for (const seg of body.matchAll(SEGMENT_RE)) {
			const amount = Number.parseInt(seg[1] ?? '', 10);
			const unit = (seg[2] ?? '').toLowerCase();
			const factor = UNIT_MS[unit];
			if (!Number.isFinite(amount) || !factor) {
				throw Error(`Invalid relative duration "${raw}".`);
			}
			totalMs += amount * factor;
		}
		if (!Number.isFinite(totalMs) || totalMs <= 0) {
			throw Error(`Time jump delta must be greater than zero ("${raw}").`);
		}
		return { kind: 'relative', deltaMs: totalMs, raw };
	}

	if (ISO_PARTS_RE.test(raw)) {
		const targetMs = parseStrictIsoTimestamp(raw);
		if (targetMs === null) {
			throw Error(`Invalid calendar date or time in "${raw}".`);
		}
		if (targetMs > MAX_SIM_EPOCH_MS) {
			throw Error(
				`Target timestamp "${raw}" exceeds supported maximum year (${MAX_SIM_YEAR}).`,
			);
		}
		return { kind: 'absolute', targetMs, raw };
	}

	throw Error(
		`Invalid time value "${raw}". Expected a positive relative duration (e.g. +30m, 2h, 1d, 2w, 1y, 2h30m) or an ISO-8601 timestamp with timezone (e.g. 2036-09-14T17:05:00Z).`,
	);
}

export function validateTimeNote(raw: string | undefined): string | undefined {
	const trimmed = raw?.trim();
	if (!trimmed) return undefined;
	if (trimmed.length > MAX_TIME_NOTE_LENGTH) {
		throw Error(
			`Time jump note must be at most ${MAX_TIME_NOTE_LENGTH} characters (got ${trimmed.length}).`,
		);
	}
	return trimmed;
}

export function resolveTimeJumpTarget(
	spec: TimeJumpSpec,
	currentMs: number,
	options?: { minLeadMs?: number },
): ResolvedTimeJump {
	if (!Number.isFinite(currentMs)) {
		throw Error('Current simulation clock is not initialized.');
	}
	const toMs =
		spec.kind === 'relative' ? currentMs + spec.deltaMs : spec.targetMs;
	if (!Number.isFinite(toMs) || toMs > MAX_SIM_EPOCH_MS) {
		throw new TimeJumpValidationError(
			`Target time exceeds supported maximum year (${MAX_SIM_YEAR}) for "${spec.raw}".`,
		);
	}
	const minLeadMs = options?.minLeadMs ?? 0;
	const deltaMs = toMs - currentMs;
	if (deltaMs <= 0) {
		throw new TimeJumpValidationError(
			`Target time (${new Date(toMs).toISOString()}) must be strictly after current simulation time (${new Date(currentMs).toISOString()}).`,
		);
	}
	if (minLeadMs > 0 && deltaMs < minLeadMs) {
		throw new TimeJumpValidationError(
			`Target time (${new Date(toMs).toISOString()}) must be at least ${Math.ceil(minLeadMs / 1000)}s after current simulation time (${new Date(currentMs).toISOString()}).`,
		);
	}
	return { fromMs: currentMs, toMs, deltaMs };
}

export function formatDeltaShort(deltaMs: number): string {
	if (!Number.isFinite(deltaMs) || deltaMs <= 0) return '+0s';
	let remaining = Math.round(deltaMs / 1000);
	const parts: string[] = [];
	const units: Array<[string, number]> = [
		['y', 365 * 86_400],
		['d', 86_400],
		['h', 3600],
		['m', 60],
		['s', 1],
	];
	for (const [label, secs] of units) {
		if (remaining >= secs) {
			const count = Math.floor(remaining / secs);
			remaining -= count * secs;
			parts.push(`${count}${label}`);
			if (parts.length >= 2) break;
		}
	}
	return `+${parts.join(' ') || '0s'}`;
}

export function summarizeTimeJumpsForPrompt(
	jumps: readonly TimeJumpRecord[],
	limit = MAX_TIME_JUMPS_IN_PROMPT,
) {
	return jumps.slice(-limit).map((j) => ({
		from: j.from,
		to: j.to,
		delta: formatDeltaShort(j.deltaMs),
		...(j.note ? { note: j.note } : {}),
	}));
}
