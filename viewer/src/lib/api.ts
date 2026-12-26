import { parseBundleData } from './parseBundle.ts';
import { parseRunTrace } from './parseRun.ts';
import type {
	ActiveEnrichState,
	ActiveRunState,
	AppConfigUpdate,
	CheckpointSummary,
	ParsedBundle,
	PublicAppConfig,
	RunSummary,
	RunTrace,
	ThinkingLevel,
	WorldSourceStatus,
	WorldSummary,
} from './types.ts';

async function readErrorMessage(
	res: Response,
	fallback: string,
): Promise<string> {
	try {
		const data = (await res.json()) as { error?: string };
		if (typeof data.error === 'string' && data.error.trim()) {
			return data.error;
		}
	} catch {
		// ignore non-json error bodies
	}
	return `${fallback} (${res.status})`;
}

export async function fetchConfig(): Promise<PublicAppConfig> {
	const res = await fetch('/api/config');
	if (!res.ok)
		throw new Error(await readErrorMessage(res, 'Failed to load settings'));
	const data = (await res.json()) as { config: PublicAppConfig };
	return data.config;
}

export async function updateConfig(
	patch: AppConfigUpdate,
): Promise<PublicAppConfig> {
	const res = await fetch('/api/config', {
		method: 'PUT',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(patch),
	});
	if (!res.ok)
		throw new Error(await readErrorMessage(res, 'Failed to save settings'));
	const data = (await res.json()) as { config: PublicAppConfig };
	return data.config;
}

export async function fetchJobs(): Promise<{
	activeRun: ActiveRunState | null;
	activeEnrich: ActiveEnrichState | null;
}> {
	const res = await fetch('/api/jobs');
	if (!res.ok)
		throw new Error(await readErrorMessage(res, 'Failed to load jobs'));
	return (await res.json()) as {
		activeRun: ActiveRunState | null;
		activeEnrich: ActiveEnrichState | null;
	};
}

export async function fetchRuns(): Promise<{
	runs: RunSummary[];
	activeRun: ActiveRunState | null;
}> {
	const res = await fetch('/api/runs');
	if (!res.ok)
		throw new Error(await readErrorMessage(res, 'Failed to load runs'));
	const data = (await res.json()) as {
		runs?: RunSummary[];
		activeRun?: ActiveRunState | null;
	};
	return {
		runs: data.runs ?? [],
		activeRun: data.activeRun ?? null,
	};
}

export async function fetchRunDetail(id: string): Promise<{
	trace: RunTrace;
	activeRun: ActiveRunState | null;
}> {
	const res = await fetch(`/api/runs/${encodeURIComponent(id)}`);
	if (!res.ok) {
		throw new Error(await readErrorMessage(res, `Failed to load run "${id}"`));
	}
	const data = (await res.json()) as {
		id: string;
		entries: unknown[];
		worldJson: unknown | null;
		rawJsonl: string;
		activeRun?: ActiveRunState | null;
	};
	return {
		trace: parseRunTrace(data),
		activeRun: data.activeRun ?? null,
	};
}

export async function startRun(body: {
	world: string;
	prompt: string;
	model?: string;
	worldModel?: string;
	decisionModel?: string;
	thinking?: ThinkingLevel;
}): Promise<ActiveRunState> {
	const res = await fetch('/api/runs', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body),
	});
	if (!res.ok)
		throw new Error(await readErrorMessage(res, 'Failed to start run'));
	const data = (await res.json()) as { run: ActiveRunState };
	return data.run;
}

export async function sendRunMessage(
	runId: string,
	message: string,
): Promise<ActiveRunState> {
	const res = await fetch(`/api/runs/${encodeURIComponent(runId)}/messages`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ message }),
	});
	if (!res.ok)
		throw new Error(await readErrorMessage(res, 'Failed to send message'));
	const data = (await res.json()) as { run: ActiveRunState };
	return data.run;
}

export async function abortRun(runId: string): Promise<void> {
	const res = await fetch(`/api/runs/${encodeURIComponent(runId)}/abort`, {
		method: 'POST',
	});
	if (!res.ok)
		throw new Error(await readErrorMessage(res, 'Failed to stop turn'));
}

export async function endRun(runId: string): Promise<void> {
	const res = await fetch(`/api/runs/${encodeURIComponent(runId)}/end`, {
		method: 'POST',
	});
	if (!res.ok)
		throw new Error(await readErrorMessage(res, 'Failed to end session'));
}

export async function deleteRun(runId: string): Promise<void> {
	const res = await fetch(`/api/runs/${encodeURIComponent(runId)}`, {
		method: 'DELETE',
	});
	if (!res.ok)
		throw new Error(await readErrorMessage(res, 'Failed to delete run'));
}

export async function fetchWorlds(): Promise<{
	worlds: WorldSummary[];
	activeEnrich: ActiveEnrichState | null;
}> {
	const res = await fetch('/api/worlds');
	if (!res.ok)
		throw new Error(await readErrorMessage(res, 'Failed to load worlds'));
	const data = (await res.json()) as {
		worlds?: WorldSummary[];
		activeEnrich?: ActiveEnrichState | null;
	};
	return {
		worlds: data.worlds ?? [],
		activeEnrich: data.activeEnrich ?? null,
	};
}

export async function fetchWorldDetail(name: string): Promise<ParsedBundle> {
	const res = await fetch(`/api/worlds/${encodeURIComponent(name)}`);
	if (!res.ok) {
		throw new Error(
			await readErrorMessage(res, `Failed to load world "${name}"`),
		);
	}
	const data = (await res.json()) as {
		name: string;
		hasBundle: boolean;
		hasWorldYaml: boolean;
		bundle: unknown;
		sourceStatus: WorldSourceStatus;
		rawBundleYaml: string;
		rawWorldYaml: string | null;
		enrichEntries?: unknown[] | null;
		rawEnrichJsonl?: string | null;
		checkpoint?: CheckpointSummary;
		activeEnrich?: ActiveEnrichState | null;
	};
	return parseBundleData(data);
}

export async function startEnrich(
	world: string,
	options?: {
		model?: string;
		thinking?: ThinkingLevel;
		force?: boolean;
	},
): Promise<ActiveEnrichState> {
	const res = await fetch(`/api/worlds/${encodeURIComponent(world)}/enrich`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(options ?? {}),
	});
	if (!res.ok)
		throw new Error(await readErrorMessage(res, 'Failed to start enrich'));
	const data = (await res.json()) as { enrich: ActiveEnrichState };
	return data.enrich;
}

export async function cancelEnrich(world: string): Promise<void> {
	const res = await fetch(
		`/api/worlds/${encodeURIComponent(world)}/enrich/cancel`,
		{ method: 'POST' },
	);
	if (!res.ok)
		throw new Error(await readErrorMessage(res, 'Failed to cancel enrich'));
}
