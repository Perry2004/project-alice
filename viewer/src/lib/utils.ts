export { cn } from 'cn';

export function formatDuration(ms: number | null | undefined): string {
	if (ms === null || ms === undefined || Number.isNaN(ms)) return '—';
	if (ms < 1000) return `${Math.round(ms)}ms`;
	const tenths = Math.round(ms / 100);
	if (tenths < 600) return `${(tenths / 10).toFixed(1)}s`;
	if (ms < 3_600_000) {
		const totalSeconds = Math.round(ms / 1000);
		if (totalSeconds === 3600) return '1h';
		const mins = Math.floor(totalSeconds / 60);
		const secs = String(totalSeconds % 60).padStart(2, '0');
		return `${mins}m ${secs}s`;
	}
	if (ms < 86_400_000) {
		const hrs = Math.floor(ms / 3_600_000);
		const mins = Math.floor((ms % 3_600_000) / 60_000);
		return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
	}
	const days = Math.floor(ms / 86_400_000);
	const hrs = Math.floor((ms % 86_400_000) / 3_600_000);
	return hrs > 0 ? `${days}d ${hrs}h` : `${days}d`;
}

export function formatDeltaDuration(deltaMs: number): string {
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

export function formatUtcTimestamp(
	input: string | number | null | undefined,
): string {
	if (input === null || input === undefined) return '—';
	const d = new Date(input);
	if (Number.isNaN(d.getTime())) return String(input);
	return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} UTC`;
}

export function formatNumber(n: number | null | undefined): string {
	if (n === null || n === undefined || Number.isNaN(n)) return '0';
	return n.toLocaleString('en-US');
}

function pad2(n: number): string {
	return String(n).padStart(2, '0');
}

export function formatIsoShort(iso: string | null | undefined): string {
	if (!iso) return '—';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return iso;
	return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

export function formatTimeOnly(iso: string | null | undefined): string {
	if (!iso) return '';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return iso;
	return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

export function formatPremise(text: string): string {
	return text
		.trim()
		.split(/\n{2,}/)
		.map((paragraph) => paragraph.replace(/\s*\n\s*/g, ' ').trim())
		.filter(Boolean)
		.join('\n\n');
}

export function formatErrorMessage(raw?: string | null): string {
	const trimmed = raw?.trim();
	if (!trimmed) return 'Assistant request failed.';
	const jsonStart = trimmed.indexOf('{');
	if (jsonStart >= 0 && trimmed.endsWith('}')) {
		try {
			const parsed = JSON.parse(trimmed.slice(jsonStart)) as {
				message?: unknown;
				error?: { message?: unknown };
			};
			const extracted =
				typeof parsed.error?.message === 'string'
					? parsed.error.message
					: typeof parsed.message === 'string'
						? parsed.message
						: null;
			if (extracted) {
				const prefix = trimmed.slice(0, jsonStart).trim();
				return prefix ? `${prefix} ${extracted}` : extracted;
			}
		} catch {
			// keep original message
		}
	}
	return trimmed;
}
