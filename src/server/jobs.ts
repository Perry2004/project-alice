import { randomUUID } from 'node:crypto';
import { setDefaultResultOrder } from 'node:dns';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { resolve } from 'node:path';
import {
	type PiJsonEvent,
	type RpcAgentSession,
	startRpcAgent,
	summarizeToolArgs,
} from '../agent.ts';
import {
	DEFAULT_HOSTNAME,
	DEFAULT_INFERENCE_URL,
	DEFAULT_MODEL_ALIAS,
	type EnrichConfig,
	type StartConfig,
	type ThinkingLevel,
} from '../config.ts';
import { readServerEnv } from '../envFile.ts';
import { createWorldDns } from '../gateway/dns.ts';
import { gateway } from '../gateway/index.ts';
import { proxy } from '../gateway/inference.ts';
import { createWorldTls } from '../gateway/tls.ts';
import { boot } from '../vm/index.ts';
import { guestEras, normalizeGuest } from '../vm/normalize.ts';
import {
	defaultBundlePath,
	loadBundle,
	resolveWorldLocation,
} from '../world/bundle.ts';
import { type EnrichLiveEvent, runEnrich } from '../world/enrich.ts';
import { createWorld } from '../world/index.ts';

setDefaultResultOrder('ipv4first');
setDefaultAutoSelectFamilyAttemptTimeout(5_000);
(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;

const IDLE_TIMEOUT_MS = 15 * 60 * 1000;

export interface ActiveRunState {
	runId: string;
	world: string;
	bundlePath: string;
	model: string;
	worldModel: string;
	decisionModel: string;
	thinking: ThinkingLevel;
	status: 'booting' | 'idle' | 'running' | 'ended' | 'error';
	error?: string;
	startedAt: string;
	lastActivityAt: number;
	idleTimeoutMs: number;
}

export interface LiveToolItem {
	id: string;
	name: string;
	summary: string;
	status: 'running' | 'done' | 'error';
	durationMs?: number;
}

export interface LiveTurnSnapshot {
	userPrompt: string | null;
	thinking: string;
	text: string;
	tools: LiveToolItem[];
}

export type RunStreamEvent =
	| {
			type: 'snapshot';
			state: ActiveRunState;
			liveTurn: LiveTurnSnapshot;
	  }
	| { type: 'state'; state: ActiveRunState }
	| { type: 'user_prompt'; text: string; at: string }
	| { type: 'pi'; event: PiJsonEvent }
	| { type: 'sync' }
	| { type: 'ended'; reason?: string }
	| { type: 'error'; message: string };

export interface ActiveEnrichState {
	world: string;
	model: string;
	thinking: ThinkingLevel;
	force: boolean;
	status: 'running' | 'complete' | 'error' | 'cancelled';
	error?: string;
	startedAt: string;
}

export interface LiveEnrichSnapshot {
	thinking: string;
	text: string;
	pendingTool: string | null;
	statusLine: string | null;
}

export type EnrichStreamEvent =
	| {
			type: 'snapshot';
			state: ActiveEnrichState;
			live: LiveEnrichSnapshot;
	  }
	| { type: 'event'; event: EnrichLiveEvent }
	| { type: 'done'; state: ActiveEnrichState };

interface InternalRunJob {
	state: ActiveRunState;
	liveTurn: LiveTurnSnapshot;
	listeners: Set<(ev: RunStreamEvent) => void>;
	rpc?: RpcAgentSession;
	closeVm?: () => Promise<void>;
	idleTimer?: ReturnType<typeof setTimeout>;
	closing: boolean;
}

interface InternalEnrichJob {
	state: ActiveEnrichState;
	live: LiveEnrichSnapshot;
	listeners: Set<(ev: EnrichStreamEvent) => void>;
	controller: AbortController;
}

let activeRun: InternalRunJob | null = null;
let activeEnrich: InternalEnrichJob | null = null;
let shutdownRegistered = false;

function ensureShutdownHook() {
	if (shutdownRegistered) return;
	shutdownRegistered = true;
	const cleanup = () => {
		void shutdownAllJobs();
	};
	process.once('SIGINT', cleanup);
	process.once('SIGTERM', cleanup);
}

function resetLiveTurn(): LiveTurnSnapshot {
	return { userPrompt: null, thinking: '', text: '', tools: [] };
}

function broadcastRun(job: InternalRunJob, ev: RunStreamEvent) {
	for (const fn of job.listeners) {
		try {
			fn(ev);
		} catch {
			// Ignore disconnected listener
		}
	}
}

function broadcastEnrich(job: InternalEnrichJob, ev: EnrichStreamEvent) {
	for (const fn of job.listeners) {
		try {
			fn(ev);
		} catch {
			// Ignore disconnected listener
		}
	}
}

function scheduleIdleShutdown(job: InternalRunJob) {
	if (job.idleTimer) clearTimeout(job.idleTimer);
	job.state.lastActivityAt = Date.now();
	job.idleTimer = setTimeout(() => {
		if (activeRun === job && job.state.status === 'idle') {
			void endActiveRun(job.state.runId, 'Idle timeout (15 minutes)');
		}
	}, IDLE_TIMEOUT_MS);
	job.idleTimer.unref();
}

export function getActiveRunState(): ActiveRunState | null {
	return activeRun ? { ...activeRun.state } : null;
}

export function getActiveEnrichState(): ActiveEnrichState | null {
	return activeEnrich ? { ...activeEnrich.state } : null;
}

export function subscribeRun(
	runId: string,
	listener: (ev: RunStreamEvent) => void,
): (() => void) | null {
	if (!activeRun || activeRun.state.runId !== runId) return null;
	activeRun.listeners.add(listener);
	listener({
		type: 'snapshot',
		state: { ...activeRun.state },
		liveTurn: {
			...activeRun.liveTurn,
			tools: activeRun.liveTurn.tools.map((t) => ({ ...t })),
		},
	});
	const job = activeRun;
	return () => {
		job.listeners.delete(listener);
	};
}

export function subscribeEnrich(
	world: string,
	listener: (ev: EnrichStreamEvent) => void,
): (() => void) | null {
	if (!activeEnrich || activeEnrich.state.world !== world) return null;
	activeEnrich.listeners.add(listener);
	listener({
		type: 'snapshot',
		state: { ...activeEnrich.state },
		live: { ...activeEnrich.live },
	});
	const job = activeEnrich;
	return () => {
		job.listeners.delete(listener);
	};
}

export function startRunJob(
	input: {
		world: string;
		prompt: string;
		model?: string;
		worldModel?: string;
		decisionModel?: string;
		thinking?: ThinkingLevel;
	},
	repoRoot: string,
): ActiveRunState {
	ensureShutdownHook();
	if (activeRun && activeRun.state.status !== 'ended') {
		throw Object.assign(
			Error(
				`Another VM session (${activeRun.state.runId}) is already active. End it before starting a new run.`,
			),
			{ status: 409 },
		);
	}

	const { config, apiKey, decisionApiKey } = readServerEnv(repoRoot);
	const baseUrl = config.baseUrl.replace(/\/$/, '');
	if (!baseUrl) {
		throw Object.assign(
			Error('ALICE_BASE_URL is not configured in Settings.'),
			{
				status: 400,
			},
		);
	}
	if (!apiKey) {
		throw Object.assign(Error('ALICE_API_KEY is not configured in Settings.'), {
			status: 400,
		});
	}

	const model = input.model?.trim() || config.model;
	const worldModel = input.worldModel?.trim() || config.worldModel;
	const decisionModel = input.decisionModel?.trim() || config.decisionModel;
	const thinking = input.thinking ?? config.thinking;

	if (!model) {
		throw Object.assign(
			Error(
				'Agent model is required (set ALICE_MODEL in Settings or Run form).',
			),
			{ status: 400 },
		);
	}
	if (!worldModel) {
		throw Object.assign(
			Error(
				'World model is required (set ALICE_WORLD_MODEL in Settings or Run form).',
			),
			{ status: 400 },
		);
	}
	if (!decisionModel) {
		throw Object.assign(
			Error(
				'Decision model is required (set ALICE_DECISION_MODEL in Settings or Run form).',
			),
			{ status: 400 },
		);
	}

	const { worldPath, worldName } = resolveWorldLocation(input.world);
	const bundlePath = defaultBundlePath(worldName);
	// Validate bundle exists synchronously before returning 200.
	const bundle = loadBundle(resolve(repoRoot, bundlePath));

	const runId = `${new Date().toISOString().replaceAll(':', '-')}-${randomUUID().slice(0, 8)}`;
	const startConfig: StartConfig = {
		mode: 'prompt',
		baseUrl,
		endpoint: new URL(`${baseUrl}/responses`),
		key: apiKey,
		model,
		modelAlias: DEFAULT_MODEL_ALIAS,
		inferenceUrl: DEFAULT_INFERENCE_URL,
		hostname: DEFAULT_HOSTNAME,
		worldModel,
		decisionModel,
		decisionUrl: config.decisionUrl || undefined,
		decisionApiKey: decisionApiKey || undefined,
		thinking,
		bundlePath,
		worldPath,
		prompt: input.prompt,
	};

	const job: InternalRunJob = {
		state: {
			runId,
			world: worldName,
			bundlePath,
			model,
			worldModel,
			decisionModel,
			thinking,
			status: 'booting',
			startedAt: new Date().toISOString(),
			lastActivityAt: Date.now(),
			idleTimeoutMs: IDLE_TIMEOUT_MS,
		},
		liveTurn: {
			userPrompt: input.prompt,
			thinking: '',
			text: '',
			tools: [],
		},
		listeners: new Set(),
		closing: false,
	};
	activeRun = job;

	void (async () => {
		try {
			const scene = createWorld(startConfig, bundle, bundlePath, runId);
			const { clock } = scene;
			const eras = guestEras(clock.seconds);
			const worldTls = await createWorldTls(clock.seconds * 1000);
			const worldDns = createWorldDns(
				scene,
				startConfig.inferenceUrl,
				worldTls,
			);
			const inferenceHandler = proxy({
				...startConfig,
				now: () => scene.now(),
				modelCreated: eras.pkgUpdateSeconds,
			});

			const { vm, monitor, close } = await boot(
				gateway(scene, {
					url: startConfig.inferenceUrl,
					ip: worldDns.inferenceIp,
					handler: inferenceHandler,
				}),
				clock.seconds,
				resolve(repoRoot, '.alice/hvf'),
			);
			job.closeVm = close;

			if (job.closing) {
				await close();
				return;
			}

			worldDns.attach(vm);
			await normalizeGuest(vm, {
				hostname: startConfig.hostname,
				clockSeconds: clock.seconds,
				eras,
				nameservers: worldDns.nameservers,
				caCertPem: worldTls.caCertPem,
			});
			clock.start(monitor);

			const rpc = await startRpcAgent(vm, startConfig, scene.files, runId, {
				onEvent(event) {
					job.state.lastActivityAt = Date.now();
					switch (event.type) {
						case 'agent_start':
						case 'turn_start':
							if (job.state.status !== 'running') {
								job.state.status = 'running';
								broadcastRun(job, { type: 'state', state: { ...job.state } });
							}
							break;
						case 'message_update': {
							const sub = event.assistantMessageEvent;
							if (
								sub?.type === 'thinking_delta' &&
								typeof sub.delta === 'string'
							) {
								job.liveTurn.thinking += sub.delta;
							} else if (
								sub?.type === 'text_delta' &&
								typeof sub.delta === 'string'
							) {
								job.liveTurn.text += sub.delta;
							}
							break;
						}
						case 'tool_execution_start': {
							const name = event.toolName ?? 'tool';
							job.liveTurn.tools.push({
								id: event.toolCallId ?? `t-${job.liveTurn.tools.length}`,
								name,
								summary: summarizeToolArgs(name, event.args),
								status: 'running',
							});
							break;
						}
						case 'tool_execution_end': {
							const target = event.toolCallId
								? job.liveTurn.tools.find((t) => t.id === event.toolCallId)
								: [...job.liveTurn.tools]
										.reverse()
										.find((t) => t.status === 'running');
							if (target) {
								target.status = event.isError ? 'error' : 'done';
								target.durationMs = event.durationMs;
							}
							broadcastRun(job, { type: 'sync' });
							break;
						}
						case 'message_end':
							broadcastRun(job, { type: 'sync' });
							break;
						case 'agent_end':
						case 'agent_settled':
							job.liveTurn = resetLiveTurn();
							if (!job.closing && job.state.status !== 'ended') {
								job.state.status = 'idle';
								scheduleIdleShutdown(job);
								broadcastRun(job, { type: 'state', state: { ...job.state } });
								void rpc.flushSync().then(() => {
									broadcastRun(job, { type: 'sync' });
								});
							}
							break;
					}
					broadcastRun(job, { type: 'pi', event });
				},
				onExit(err) {
					if (job.closing) return;
					if (err) {
						job.state.status = 'error';
						job.state.error = err.message;
						broadcastRun(job, { type: 'error', message: err.message });
					}
					void endActiveRun(runId, err ? err.message : 'Guest Pi exited');
				},
			});
			job.rpc = rpc;

			if (job.closing) {
				await rpc.close();
				await close();
				return;
			}

			job.state.status = 'running';
			broadcastRun(job, { type: 'state', state: { ...job.state } });
			broadcastRun(job, {
				type: 'user_prompt',
				text: input.prompt,
				at: new Date().toISOString(),
			});
			rpc.sendPrompt(input.prompt);
		} catch (error) {
			const msg = error instanceof Error ? error.message : String(error);
			job.state.status = 'error';
			job.state.error = msg;
			broadcastRun(job, { type: 'error', message: msg });
			broadcastRun(job, { type: 'state', state: { ...job.state } });
			await endActiveRun(runId, msg);
		}
	})();

	return { ...job.state };
}

export function sendRunMessage(runId: string, message: string): ActiveRunState {
	if (!activeRun || activeRun.state.runId !== runId) {
		throw Object.assign(Error('No active VM session for this run.'), {
			status: 404,
		});
	}
	if (activeRun.state.status !== 'idle' || !activeRun.rpc) {
		throw Object.assign(
			Error(`Session is currently ${activeRun.state.status}; wait until idle.`),
			{ status: 409 },
		);
	}
	if (activeRun.idleTimer) clearTimeout(activeRun.idleTimer);
	activeRun.state.status = 'running';
	activeRun.state.lastActivityAt = Date.now();
	activeRun.liveTurn = {
		userPrompt: message,
		thinking: '',
		text: '',
		tools: [],
	};
	broadcastRun(activeRun, { type: 'state', state: { ...activeRun.state } });
	broadcastRun(activeRun, {
		type: 'user_prompt',
		text: message,
		at: new Date().toISOString(),
	});
	activeRun.rpc.sendPrompt(message);
	return { ...activeRun.state };
}

export function abortRunTurn(runId: string): void {
	if (!activeRun || activeRun.state.runId !== runId) {
		throw Object.assign(Error('No active VM session for this run.'), {
			status: 404,
		});
	}
	activeRun.rpc?.abortTurn();
}

export async function endActiveRun(
	runId?: string,
	reason?: string,
): Promise<void> {
	if (!activeRun) return;
	if (runId && activeRun.state.runId !== runId) return;
	const job = activeRun;
	if (job.closing) return;
	job.closing = true;
	if (job.idleTimer) clearTimeout(job.idleTimer);

	try {
		await job.rpc?.close();
	} catch {
		// Ignore close errors
	}
	try {
		await job.closeVm?.();
	} catch {
		// Ignore close errors
	}

	if (job.state.status !== 'error') {
		job.state.status = 'ended';
	}
	broadcastRun(job, { type: 'sync' });
	broadcastRun(job, { type: 'ended', reason });
	job.listeners.clear();
	if (activeRun === job) activeRun = null;
}

export function startEnrichJob(
	input: {
		world: string;
		model?: string;
		thinking?: ThinkingLevel;
		force?: boolean;
	},
	repoRoot: string,
): ActiveEnrichState {
	ensureShutdownHook();
	if (activeEnrich && activeEnrich.state.status === 'running') {
		throw Object.assign(
			Error(
				`Enrichment is already running for "${activeEnrich.state.world}". Cancel it first.`,
			),
			{ status: 409 },
		);
	}

	const { config, apiKey } = readServerEnv(repoRoot);
	const baseUrl = config.baseUrl.replace(/\/$/, '');
	if (!baseUrl) {
		throw Object.assign(
			Error('ALICE_BASE_URL is not configured in Settings.'),
			{
				status: 400,
			},
		);
	}
	if (!apiKey) {
		throw Object.assign(Error('ALICE_API_KEY is not configured in Settings.'), {
			status: 400,
		});
	}

	const enrichModel = input.model?.trim() || config.enrichModel;
	if (!enrichModel) {
		throw Object.assign(
			Error(
				'Enrich model is required (set ALICE_ENRICH_MODEL in Settings or Enrich form).',
			),
			{ status: 400 },
		);
	}
	const thinking = input.thinking ?? config.thinking;
	const force = Boolean(input.force);

	const { worldPath, worldName } = resolveWorldLocation(input.world);
	const outPath = defaultBundlePath(worldName);

	const enrichConfig: EnrichConfig = {
		mode: 'enrich',
		baseUrl,
		endpoint: new URL(`${baseUrl}/responses`),
		key: apiKey,
		enrichModel,
		thinking,
		worldPath: resolve(repoRoot, worldPath),
		outPath: resolve(repoRoot, outPath),
		force,
	};

	const controller = new AbortController();
	const job: InternalEnrichJob = {
		state: {
			world: worldName,
			model: enrichModel,
			thinking,
			force,
			status: 'running',
			startedAt: new Date().toISOString(),
		},
		live: {
			thinking: '',
			text: '',
			pendingTool: null,
			statusLine: null,
		},
		listeners: new Set(),
		controller,
	};
	activeEnrich = job;

	void (async () => {
		try {
			await runEnrich(enrichConfig, {
				signal: controller.signal,
				quiet: true,
				onEvent(event) {
					switch (event.type) {
						case 'thinking_delta':
							job.live.thinking += event.text;
							break;
						case 'thinking_end':
							job.live.thinking = '';
							break;
						case 'text_delta':
							job.live.text += event.text;
							break;
						case 'text_end':
							job.live.text = '';
							break;
						case 'tool_pending':
							job.live.pendingTool = event.toolName;
							break;
						case 'tool_start':
							job.live.pendingTool = event.summary
								? `${event.toolName}: ${event.summary}`
								: event.toolName;
							break;
						case 'tool_end':
							job.live.pendingTool = null;
							break;
						case 'status':
							job.live.statusLine = event.message;
							break;
					}
					broadcastEnrich(job, { type: 'event', event });
				},
			});
			job.state.status = 'complete';
		} catch (error) {
			if (controller.signal.aborted) {
				job.state.status = 'cancelled';
				job.state.error = 'Cancelled';
			} else {
				job.state.status = 'error';
				job.state.error =
					error instanceof Error ? error.message : String(error);
			}
		} finally {
			broadcastEnrich(job, { type: 'done', state: { ...job.state } });
			job.listeners.clear();
			if (activeEnrich === job) activeEnrich = null;
		}
	})();

	return { ...job.state };
}

export function cancelEnrichJob(world?: string): void {
	if (!activeEnrich) return;
	if (world && activeEnrich.state.world !== world) return;
	activeEnrich.controller.abort(new Error('Cancelled by user'));
}

export async function shutdownAllJobs(): Promise<void> {
	cancelEnrichJob();
	await endActiveRun(undefined, 'Server shutting down');
}
