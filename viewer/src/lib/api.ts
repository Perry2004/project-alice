import type {
	ActiveEnchantState,
	ActiveRunState,
	AppConfigUpdate,
	CheckpointSummary,
	ParsedBundle,
	PublicAppConfig,
	RunMeta,
	RunSummary,
	RunTrace,
	ThinkingLevel,
	TimeJumpRecord,
	WorldSource,
	WorldSourceStatus,
	WorldSummary,
} from '@alice/shared';
import { parseRunTrace, parseWorldSnapshot } from '@alice/shared';
import { parseBundleData } from './parsers/parseBundle.ts';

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

async function request(
	url: string,
	fallbackError: string,
	options?: { method?: string; body?: unknown; signal?: AbortSignal },
): Promise<Response> {
	const res = await fetch(url, {
		method: options?.method,
		signal: options?.signal,
		...(options?.body !== undefined
			? {
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(options.body),
				}
			: {}),
	});
	if (!res.ok) {
		throw new Error(await readErrorMessage(res, fallbackError));
	}
	return res;
}

async function requestJson<T>(
	url: string,
	fallbackError: string,
	options?: { method?: string; body?: unknown; signal?: AbortSignal },
): Promise<T> {
	const res = await request(url, fallbackError, options);
	return (await res.json()) as T;
}

export async function fetchConfig(): Promise<PublicAppConfig> {
	const data = await requestJson<{ config: PublicAppConfig }>(
		'/api/config',
		'Failed to load settings',
	);
	return data.config;
}

export async function updateConfig(
	patch: AppConfigUpdate,
): Promise<PublicAppConfig> {
	const data = await requestJson<{ config: PublicAppConfig }>(
		'/api/config',
		'Failed to save settings',
		{ method: 'PUT', body: patch },
	);
	return data.config;
}

export async function fetchRuns(): Promise<{
	runs: RunSummary[];
	activeRun: ActiveRunState | null;
}> {
	const data = await requestJson<{
		runs?: RunSummary[];
		activeRun?: ActiveRunState | null;
	}>('/api/runs', 'Failed to load runs');
	return {
		runs: data.runs ?? [],
		activeRun: data.activeRun ?? null,
	};
}

export async function fetchRunDetail(id: string): Promise<{
	trace: RunTrace;
	activeRun: ActiveRunState | null;
}> {
	const data = await requestJson<{
		id: string;
		entries: unknown[];
		worldJson: unknown | null;
		activeRun?: ActiveRunState | null;
		meta?: RunMeta | null;
		isLocked?: boolean;
		hasDisk?: boolean;
		diskSizeBytes?: number;
		resumable?: boolean;
		hasBundleSnapshot?: boolean;
	}>(`/api/runs/${encodeURIComponent(id)}`, `Failed to load run "${id}"`);
	return {
		trace: parseRunTrace(data),
		activeRun: data.activeRun ?? null,
	};
}

export async function fetchRunWorld(id: string, name: string) {
	const { bundle, worldYaml } = await requestJson<{
		bundle: unknown;
		worldYaml: string | null;
	}>(
		`/api/runs/${encodeURIComponent(id)}/bundle`,
		'Failed to load recorded world',
	);
	return bundle ? { world: parseWorldSnapshot(bundle, name), worldYaml } : null;
}

export async function startRun(body: {
	world: string;
	prompt?: string;
	model?: string;
	worldModel?: string;
	decisionModel?: string;
	thinking?: ThinkingLevel;
}): Promise<ActiveRunState> {
	const data = await requestJson<{ run: ActiveRunState }>(
		'/api/runs',
		'Failed to start run',
		{ method: 'POST', body },
	);
	return data.run;
}

export async function resumeRun(
	runId: string,
	body?: {
		prompt?: string;
		model?: string;
		worldModel?: string;
		decisionModel?: string;
		thinking?: ThinkingLevel;
		worldSource?: 'snapshot' | 'latest';
	},
): Promise<ActiveRunState> {
	const data = await requestJson<{ run: ActiveRunState }>(
		`/api/runs/${encodeURIComponent(runId)}/resume`,
		'Failed to resume run',
		{ method: 'POST', body: body ?? {} },
	);
	return data.run;
}

export async function freeRunDisk(runId: string): Promise<void> {
	await request(
		`/api/runs/${encodeURIComponent(runId)}/disk`,
		'Failed to free VM disk',
		{ method: 'DELETE' },
	);
}

export async function sendRunMessage(
	runId: string,
	message: string,
): Promise<ActiveRunState> {
	const data = await requestJson<{ run: ActiveRunState }>(
		`/api/runs/${encodeURIComponent(runId)}/messages`,
		'Failed to send message',
		{ method: 'POST', body: { message } },
	);
	return data.run;
}

export async function advanceRunTime(
	runId: string,
	body: { time: string; note?: string },
): Promise<{ run: ActiveRunState; jump: TimeJumpRecord }> {
	return requestJson<{ run: ActiveRunState; jump: TimeJumpRecord }>(
		`/api/runs/${encodeURIComponent(runId)}/time`,
		'Failed to advance simulation time',
		{ method: 'POST', body },
	);
}

export async function keepAliveRun(runId: string): Promise<ActiveRunState> {
	const data = await requestJson<{ run: ActiveRunState }>(
		`/api/runs/${encodeURIComponent(runId)}/keepalive`,
		'Failed to keep session alive',
		{ method: 'POST' },
	);
	return data.run;
}

export async function abortRun(runId: string): Promise<void> {
	await request(
		`/api/runs/${encodeURIComponent(runId)}/abort`,
		'Failed to stop turn',
		{ method: 'POST' },
	);
}

export async function endRun(runId: string): Promise<void> {
	await request(
		`/api/runs/${encodeURIComponent(runId)}/end`,
		'Failed to end session',
		{ method: 'POST' },
	);
}

export async function deleteRun(runId: string): Promise<void> {
	await request(
		`/api/runs/${encodeURIComponent(runId)}`,
		'Failed to delete run',
		{ method: 'DELETE' },
	);
}

export async function fetchWorlds(): Promise<{
	worlds: WorldSummary[];
	activeEnchant: ActiveEnchantState | null;
}> {
	const data = await requestJson<{
		worlds?: WorldSummary[];
		activeEnchant?: ActiveEnchantState | null;
	}>('/api/worlds', 'Failed to load worlds');
	return {
		worlds: data.worlds ?? [],
		activeEnchant: data.activeEnchant ?? null,
	};
}

export async function fetchWorldDetail(
	name: string,
	signal?: AbortSignal,
): Promise<ParsedBundle> {
	const data = await requestJson<{
		name: string;
		hasBundle: boolean;
		hasWorldYaml: boolean;
		bundle: unknown;
		worldSource?: unknown;
		sourceStatus: WorldSourceStatus;
		rawBundleYaml: string;
		rawWorldYaml: string | null;
		enchantEntries?: unknown[] | null;
		rawEnchantJsonl?: string | null;
		checkpoint?: CheckpointSummary;
		activeEnchant?: ActiveEnchantState | null;
		externalEnchanting?: boolean;
	}>(
		`/api/worlds/${encodeURIComponent(name)}`,
		`Failed to load world "${name}"`,
		{ signal },
	);
	return parseBundleData(data);
}

export async function createWorld(
	name: string,
	source: WorldSource,
): Promise<WorldSummary> {
	const data = await requestJson<{ world: WorldSummary }>(
		'/api/worlds',
		'Failed to create world',
		{ method: 'POST', body: { name, source } },
	);
	return data.world;
}

export async function updateWorld(
	name: string,
	source: WorldSource,
): Promise<WorldSummary> {
	const data = await requestJson<{ world: WorldSummary }>(
		`/api/worlds/${encodeURIComponent(name)}`,
		'Failed to update world',
		{ method: 'PUT', body: { source } },
	);
	return data.world;
}

export async function deleteWorld(
	name: string,
): Promise<{ deletedRuns: number }> {
	return requestJson(
		`/api/worlds/${encodeURIComponent(name)}`,
		'Failed to delete world',
		{ method: 'DELETE' },
	);
}

export async function startEnchant(
	world: string,
	options?: {
		model?: string;
		thinking?: ThinkingLevel;
		force?: boolean;
	},
): Promise<ActiveEnchantState> {
	const data = await requestJson<{ enchant: ActiveEnchantState }>(
		`/api/worlds/${encodeURIComponent(world)}/enchant`,
		'Failed to start enchant',
		{ method: 'POST', body: options ?? {} },
	);
	return data.enchant;
}

export async function cancelEnchant(world: string): Promise<void> {
	await request(
		`/api/worlds/${encodeURIComponent(world)}/enchant/cancel`,
		'Failed to cancel enchant',
		{ method: 'POST' },
	);
}
