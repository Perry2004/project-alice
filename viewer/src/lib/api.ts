import { parseBundleData } from './parseBundle.ts';
import { parseRunTrace } from './parseRun.ts';
import type {
	BundleSummary,
	ParsedBundle,
	RunSummary,
	RunTrace,
} from './types.ts';

export async function fetchRuns(): Promise<RunSummary[]> {
	const res = await fetch('/api/runs');
	if (!res.ok) throw new Error(`Failed to load runs (${res.status})`);
	const data = (await res.json()) as { runs: RunSummary[] };
	return data.runs ?? [];
}

export async function fetchRunDetail(id: string): Promise<RunTrace> {
	const res = await fetch(`/api/runs/${encodeURIComponent(id)}`);
	if (!res.ok) throw new Error(`Failed to load run "${id}" (${res.status})`);
	const data = (await res.json()) as {
		id: string;
		entries: unknown[];
		worldJson: unknown | null;
		seedUrls?: string[];
		rawJsonl: string;
	};
	return parseRunTrace(data);
}

export async function fetchBundles(): Promise<BundleSummary[]> {
	const res = await fetch('/api/bundles');
	if (!res.ok) throw new Error(`Failed to load bundles (${res.status})`);
	const data = (await res.json()) as { bundles: BundleSummary[] };
	return data.bundles ?? [];
}

export async function fetchBundleDetail(name: string): Promise<ParsedBundle> {
	const res = await fetch(`/api/bundles/${encodeURIComponent(name)}`);
	if (!res.ok)
		throw new Error(`Failed to load bundle "${name}" (${res.status})`);
	const data = (await res.json()) as {
		name: string;
		bundle: unknown;
		sourceStatus: 'fresh' | 'stale' | 'missing';
		rawBundleYaml: string;
		rawWorldYaml: string | null;
	};
	return parseBundleData(data);
}
