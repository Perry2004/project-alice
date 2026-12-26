import { createHash } from 'node:crypto';
import {
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
} from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getRequestListener } from '@hono/node-server';
import { type Context, Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import YAML from 'yaml';
import { z } from 'zod';
import { THINKING_LEVELS } from '../config.ts';
import { readPublicAppConfig, updateEnvFile } from '../envFile.ts';
import { listWorlds } from '../world/bundle.ts';
import type { RunWorldState } from '../world/types.ts';
import {
	abortRunTurn,
	cancelEnrichJob,
	endActiveRun,
	getActiveEnrichState,
	getActiveRunState,
	sendRunMessage,
	shutdownAllJobs,
	startEnrichJob,
	startRunJob,
	subscribeEnrich,
	subscribeRun,
} from './jobs.ts';

const SAFE_ID_RE = /^[a-zA-Z0-9._-]+$/;
const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const isFile = (path: string) =>
	statSync(path, { throwIfNoEntry: false })?.isFile() === true &&
	realpathSync(path) === path;

const validId = (id: string) =>
	id !== '.' && id !== '..' && SAFE_ID_RE.test(id);

interface RawJsonlEntry {
	type?: string;
	timestamp?: string;
	modelId?: string;
	thinkingLevel?: string;
	message?: {
		role?: string;
		model?: string;
		thinkingLevel?: string;
		content?: unknown;
		usage?: { totalTokens?: number; reasoning?: number };
	};
}

type RawWorldJson = Partial<RunWorldState>;

interface ParsedWorldYaml {
	title?: unknown;
	now?: unknown;
	lore?: unknown;
}

interface ParsedBundleYaml extends ParsedWorldYaml {
	sourceHash?: unknown;
	builtAt?: unknown;
	builderModel?: unknown;
	audit?: { status?: unknown } | null;
	home?: unknown;
	pages?: unknown;
	sites?: unknown;
}

function parseJsonlLines(raw: string): RawJsonlEntry[] {
	const entries: RawJsonlEntry[] = [];
	for (const line of raw.split('\n')) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		try {
			const entry = JSON.parse(trimmed);
			if (typeof entry?.type === 'string') entries.push(entry);
		} catch {
			// Skip malformed line gracefully
		}
	}
	return entries;
}

function readWorldJson(runId: string): {
	hasWorldJson: boolean;
	worldJson: RawWorldJson | null;
} {
	const worldJsonPath = resolve(
		REPO_ROOT,
		'.alice/runs',
		`${runId}.world.json`,
	);
	if (!isFile(worldJsonPath)) return { hasWorldJson: false, worldJson: null };
	try {
		return {
			hasWorldJson: true,
			worldJson: JSON.parse(
				readFileSync(worldJsonPath, 'utf8'),
			) as RawWorldJson,
		};
	} catch {
		return { hasWorldJson: true, worldJson: null };
	}
}

function readWorldSource(name: string, expectedHash?: unknown) {
	const worldYamlPath = resolve(REPO_ROOT, 'worlds', name, 'world.yaml');
	if (!isFile(worldYamlPath)) {
		return {
			hasWorldYaml: false,
			rawWorldYaml: null,
			parsedWorld: null as ParsedWorldYaml | null,
			sourceStatus: 'missing' as const,
		};
	}
	const rawWorldYaml = readFileSync(worldYamlPath, 'utf8');
	let parsedWorld: ParsedWorldYaml | null = null;
	try {
		const parsed = YAML.parse(rawWorldYaml);
		if (parsed && typeof parsed === 'object') {
			parsedWorld = parsed as ParsedWorldYaml;
		}
	} catch {
		// Keep null if YAML fails to parse
	}
	const currentHash = createHash('sha256')
		.update(rawWorldYaml, 'utf8')
		.digest('hex');
	return {
		hasWorldYaml: true,
		rawWorldYaml,
		parsedWorld,
		sourceStatus:
			expectedHash === undefined
				? ('unenriched' as const)
				: expectedHash === currentHash
					? ('fresh' as const)
					: ('stale' as const),
	};
}

function readEnrichTrace(name: string) {
	const enrichPath = resolve(
		REPO_ROOT,
		'.alice/bundles',
		`${name}.enrich.jsonl`,
	);
	if (!isFile(enrichPath)) {
		return {
			hasEnrichTrace: false,
			enrichEntries: null,
			rawEnrichJsonl: null,
		};
	}
	const rawEnrichJsonl = readFileSync(enrichPath, 'utf8');
	return {
		hasEnrichTrace: true,
		enrichEntries: parseJsonlLines(rawEnrichJsonl),
		rawEnrichJsonl,
	};
}

function readCheckpointSummary(name: string): {
	hasCheckpoint: boolean;
	checkpointStage: string | null;
	checkpointAuditPass: number | null;
} {
	const cpPath = resolve(
		REPO_ROOT,
		'.alice/bundles',
		`${name}.checkpoint.json`,
	);
	if (!isFile(cpPath)) {
		return {
			hasCheckpoint: false,
			checkpointStage: null,
			checkpointAuditPass: null,
		};
	}
	try {
		const raw = JSON.parse(readFileSync(cpPath, 'utf8')) as {
			stage?: string;
			auditPass?: number;
		};
		return {
			hasCheckpoint: true,
			checkpointStage: typeof raw.stage === 'string' ? raw.stage : null,
			checkpointAuditPass:
				typeof raw.auditPass === 'number' ? raw.auditPass : null,
		};
	} catch {
		return {
			hasCheckpoint: false,
			checkpointStage: null,
			checkpointAuditPass: null,
		};
	}
}

function summarizeRun(runId: string) {
	const jsonlPath = resolve(REPO_ROOT, '.alice/runs', `${runId}.jsonl`);
	const entries = isFile(jsonlPath)
		? parseJsonlLines(readFileSync(jsonlPath, 'utf8'))
		: [];
	const { hasWorldJson, worldJson } = readWorldJson(runId);

	let model: string | null = null;
	let thinkingLevel: string | null = null;
	let turnCount = 0;
	let toolCallCount = 0;
	let totalTokens = 0;
	let reasoningTokens = 0;
	let hasThinkingText = false;
	let promptPreview = '';
	let firstGuestTs: number | null = null;
	let lastGuestTs: number | null = null;
	let guestClock: string | null = null;

	for (const entry of entries) {
		if (entry.timestamp) {
			const ms = Date.parse(entry.timestamp);
			if (!Number.isNaN(ms)) {
				if (firstGuestTs === null || ms < firstGuestTs) {
					firstGuestTs = ms;
					guestClock = entry.timestamp;
				}
				if (lastGuestTs === null || ms > lastGuestTs) lastGuestTs = ms;
			}
		}

		if (entry.type === 'model_change' && entry.modelId) {
			model = entry.modelId;
		} else if (entry.type === 'thinking_level_change' && entry.thinkingLevel) {
			thinkingLevel = entry.thinkingLevel;
		} else if (entry.type === 'message' && entry.message) {
			const msg = entry.message;
			if (msg.role === 'user' && !promptPreview) {
				if (typeof msg.content === 'string') {
					promptPreview = msg.content.slice(0, 180);
				} else if (Array.isArray(msg.content)) {
					const textPart = msg.content.find(
						(p): p is { type: string; text?: string } =>
							typeof p === 'object' &&
							p !== null &&
							(p as { type?: string }).type === 'text',
					);
					if (typeof textPart?.text === 'string') {
						promptPreview = textPart.text.slice(0, 180);
					}
				}
			} else if (msg.role === 'assistant') {
				turnCount += 1;
				if (msg.model) model = msg.model;
				if (msg.thinkingLevel) thinkingLevel = msg.thinkingLevel;
				totalTokens += msg.usage?.totalTokens ?? 0;
				reasoningTokens += msg.usage?.reasoning ?? 0;
				if (Array.isArray(msg.content)) {
					for (const part of msg.content) {
						if (typeof part !== 'object' || part === null) continue;
						const typed = part as { type?: string; thinking?: string };
						if (typed.type === 'toolCall') toolCallCount += 1;
						if (
							typed.type === 'thinking' &&
							typeof typed.thinking === 'string' &&
							typed.thinking.trim().length > 0
						) {
							hasThinkingText = true;
						}
					}
				}
			}
		}
	}

	const hostMatch = runId.match(
		/^(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2}\.\d+Z)/,
	);
	const hostTimestamp = hostMatch
		? `${hostMatch[1]}:${hostMatch[2]}:${hostMatch[3]}`
		: null;
	const world =
		typeof worldJson?.bundlePath === 'string' && worldJson.bundlePath
			? basename(worldJson.bundlePath)
					.replace(/\.bundle\.ya?ml$/i, '')
					.replace(/\.ya?ml$/i, '') || null
			: null;

	const effectiveThinkingLevel =
		(thinkingLevel ?? 'off') === 'off' &&
		(hasThinkingText || reasoningTokens > 0)
			? 'default'
			: (thinkingLevel ?? 'off');

	const active = getActiveRunState();
	const isActive = active?.runId === runId && active.status !== 'ended';

	return {
		id: runId,
		world: world ?? (isActive ? active.world : null),
		timestamp:
			hostTimestamp ?? guestClock ?? (isActive ? active.startedAt : ''),
		guestClock,
		model: model ?? (isActive ? active.model : 'unknown'),
		thinkingLevel: isActive ? active.thinking : effectiveThinkingLevel,
		hasThinkingText,
		guestDurationMs:
			firstGuestTs !== null && lastGuestTs !== null
				? Math.max(0, lastGuestTs - firstGuestTs)
				: null,
		turnCount,
		toolCallCount,
		totalTokens,
		reasoningTokens,
		coldMisses: worldJson?.coldRenders ?? 0,
		hasWorldJson,
		promptPreview,
		liveStatus: isActive ? active.status : undefined,
	};
}

function summarizeWorld(name: string) {
	const bundlePath = resolve(
		REPO_ROOT,
		'.alice/bundles',
		`${name}.bundle.yaml`,
	);
	const hasBundle = isFile(bundlePath);
	const hasEnrichTrace = isFile(
		resolve(REPO_ROOT, '.alice/bundles', `${name}.enrich.jsonl`),
	);
	const { hasCheckpoint, checkpointStage, checkpointAuditPass } =
		readCheckpointSummary(name);
	const activeEnrich = getActiveEnrichState();
	const isEnriching =
		activeEnrich?.world === name && activeEnrich.status === 'running';

	if (!hasBundle) {
		const { hasWorldYaml, parsedWorld } = readWorldSource(name);
		const loreCount = Array.isArray(parsedWorld?.lore)
			? parsedWorld.lore.length
			: 0;
		return {
			name,
			title: typeof parsedWorld?.title === 'string' ? parsedWorld.title : name,
			clock: typeof parsedWorld?.now === 'string' ? parsedWorld.now : '',
			builtAt: '',
			builderModel: '',
			hasWorldYaml,
			hasBundle: false,
			sourceStatus: 'unenriched' as const,
			auditStatus: 'unenriched',
			loreCount,
			homeFilesCount: 0,
			seedPagesCount: 0,
			privateHostsCount: 0,
			hasEnrichTrace,
			hasCheckpoint,
			checkpointStage,
			checkpointAuditPass,
			isEnriching,
		};
	}

	const parsed = YAML.parse(
		readFileSync(bundlePath, 'utf8'),
	) as ParsedBundleYaml;
	const { hasWorldYaml, sourceStatus } = readWorldSource(
		name,
		parsed.sourceHash,
	);
	const audit =
		typeof parsed.audit === 'object' && parsed.audit !== null
			? parsed.audit
			: null;
	const count = (v: unknown) => (Array.isArray(v) ? v.length : 0);

	return {
		name,
		title: typeof parsed.title === 'string' ? parsed.title : name,
		clock: typeof parsed.now === 'string' ? parsed.now : '',
		builtAt: typeof parsed.builtAt === 'string' ? parsed.builtAt : '',
		builderModel:
			typeof parsed.builderModel === 'string' ? parsed.builderModel : 'unknown',
		hasWorldYaml,
		hasBundle: true,
		sourceStatus,
		auditStatus:
			audit && typeof audit.status === 'string' ? audit.status : sourceStatus,
		loreCount: count(parsed.lore),
		homeFilesCount: count(parsed.home),
		seedPagesCount: count(parsed.pages),
		privateHostsCount: Array.isArray(parsed.sites)
			? parsed.sites.filter(
					(s) =>
						typeof s === 'object' &&
						s !== null &&
						Boolean((s as { private?: boolean }).private),
				).length
			: 0,
		hasEnrichTrace,
		hasCheckpoint,
		checkpointStage,
		checkpointAuditPass,
		isEnriching,
	};
}

function listIds(dir: string, suffix: string): string[] {
	if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
	return readdirSync(dir)
		.filter((f) => f.endsWith(suffix))
		.map((f) => f.slice(0, -suffix.length))
		.filter((id) => validId(id) && isFile(resolve(dir, `${id}${suffix}`)));
}

const ConfigUpdateSchema = z.object({
	baseUrl: z.string().optional(),
	model: z.string().optional(),
	worldModel: z.string().optional(),
	enrichModel: z.string().optional(),
	decisionModel: z.string().optional(),
	decisionUrl: z.string().optional(),
	thinking: z.enum(THINKING_LEVELS).optional(),
	world: z.string().optional(),
	apiKey: z.string().optional(),
	decisionApiKey: z.string().optional(),
});

const StartRunSchema = z.object({
	world: z.string().min(1),
	prompt: z.string().trim().min(1),
	model: z.string().optional(),
	worldModel: z.string().optional(),
	decisionModel: z.string().optional(),
	thinking: z.enum(THINKING_LEVELS).optional(),
});

const SendMessageSchema = z.object({
	message: z.string().trim().min(1),
});

const StartEnrichSchema = z.object({
	model: z.string().optional(),
	thinking: z.enum(THINKING_LEVELS).optional(),
	force: z.boolean().optional(),
});

function streamJobEvents<T extends { type: string }>(
	c: Context,
	subscribe: (listener: (ev: T) => void) => (() => void) | null,
	terminalType: T['type'],
	inactivePayload: Record<string, unknown>,
) {
	return streamSSE(c, async (stream) => {
		let done = false;
		let resolveDone: (() => void) | null = null;
		const waitDone = new Promise<void>((r) => {
			resolveDone = r;
		});

		const unsubscribe = subscribe((ev) => {
			if (done) return;
			void stream.writeSSE({ event: ev.type, data: JSON.stringify(ev) });
			if (ev.type === terminalType) {
				done = true;
				resolveDone?.();
			}
		});

		if (!unsubscribe) {
			await stream.writeSSE({
				event: terminalType,
				data: JSON.stringify(inactivePayload),
			});
			return;
		}

		const ping = setInterval(() => {
			if (!done) void stream.writeSSE({ event: 'ping', data: '{}' });
		}, 15_000);

		stream.onAbort(() => {
			done = true;
			clearInterval(ping);
			unsubscribe();
			resolveDone?.();
		});

		await waitDone;
		clearInterval(ping);
		unsubscribe();
	});
}

export function createApiApp() {
	const app = new Hono();

	app.use('/api/*', async (c, next) => {
		if (!LOCAL_HOST_RE.test(c.req.header('host') ?? '')) {
			return c.json({ error: 'Invalid host' }, 403);
		}
		await next();
		c.header('Cache-Control', 'no-store');
		return;
	});

	app.get('/api/config', (c) => {
		return c.json({ config: readPublicAppConfig(REPO_ROOT) });
	});

	app.put('/api/config', async (c) => {
		const body = ConfigUpdateSchema.parse(await c.req.json());
		const config = updateEnvFile(body, REPO_ROOT);
		return c.json({ config });
	});

	app.get('/api/jobs', (c) => {
		return c.json({
			activeRun: getActiveRunState(),
			activeEnrich: getActiveEnrichState(),
		});
	});

	app.get('/api/runs', (c) => {
		const ids = listIds(resolve(REPO_ROOT, '.alice/runs'), '.jsonl');
		const active = getActiveRunState();
		if (active && active.status !== 'ended' && !ids.includes(active.runId)) {
			ids.push(active.runId);
		}
		ids.sort((a, b) => b.localeCompare(a));
		return c.json({
			runs: ids.map(summarizeRun),
			activeRun: active,
		});
	});

	app.post('/api/runs', async (c) => {
		const body = StartRunSchema.parse(await c.req.json());
		const state = startRunJob(body, REPO_ROOT);
		return c.json({ run: state }, 201);
	});

	app.get('/api/runs/:id', (c) => {
		const runId = c.req.param('id');
		if (!validId(runId)) return c.json({ error: 'Invalid run id' }, 400);
		const jsonlPath = resolve(REPO_ROOT, '.alice/runs', `${runId}.jsonl`);
		const active = getActiveRunState();
		const isActive = active?.runId === runId && active.status !== 'ended';
		if (!isFile(jsonlPath) && !isActive) {
			return c.json({ error: 'Run not found' }, 404);
		}

		const rawJsonl = isFile(jsonlPath) ? readFileSync(jsonlPath, 'utf8') : '';
		const { worldJson } = readWorldJson(runId);
		return c.json({
			id: runId,
			entries: parseJsonlLines(rawJsonl),
			worldJson,
			rawJsonl,
			activeRun: isActive ? active : null,
		});
	});

	app.get('/api/runs/:id/stream', (c) => {
		const runId = c.req.param('id');
		if (!validId(runId)) return c.json({ error: 'Invalid run id' }, 400);
		return streamJobEvents(
			c,
			(listener) => subscribeRun(runId, listener),
			'ended',
			{ type: 'ended', reason: 'Not active' },
		);
	});

	app.post('/api/runs/:id/messages', async (c) => {
		const runId = c.req.param('id');
		if (!validId(runId)) return c.json({ error: 'Invalid run id' }, 400);
		const body = SendMessageSchema.parse(await c.req.json());
		const state = sendRunMessage(runId, body.message);
		return c.json({ run: state });
	});

	app.post('/api/runs/:id/abort', (c) => {
		const runId = c.req.param('id');
		if (!validId(runId)) return c.json({ error: 'Invalid run id' }, 400);
		abortRunTurn(runId);
		return c.json({ ok: true });
	});

	app.post('/api/runs/:id/end', async (c) => {
		const runId = c.req.param('id');
		if (!validId(runId)) return c.json({ error: 'Invalid run id' }, 400);
		await endActiveRun(runId, 'Ended by user');
		return c.json({ ok: true });
	});

	app.delete('/api/runs/:id', (c) => {
		const runId = c.req.param('id');
		if (!validId(runId)) return c.json({ error: 'Invalid run id' }, 400);
		const active = getActiveRunState();
		if (active?.runId === runId && active.status !== 'ended') {
			return c.json(
				{ error: 'Cannot delete an active run. End the session first.' },
				409,
			);
		}
		const jsonlPath = resolve(REPO_ROOT, '.alice/runs', `${runId}.jsonl`);
		const worldPath = resolve(REPO_ROOT, '.alice/runs', `${runId}.world.json`);
		if (!isFile(jsonlPath) && !isFile(worldPath)) {
			return c.json({ error: 'Run not found' }, 404);
		}
		rmSync(jsonlPath, { force: true });
		rmSync(worldPath, { force: true });
		return c.json({ ok: true });
	});

	app.get('/api/worlds', (c) => {
		const worldDirs = listWorlds(resolve(REPO_ROOT, 'worlds'));
		const bundleNames = listIds(
			resolve(REPO_ROOT, '.alice/bundles'),
			'.bundle.yaml',
		);
		const names = [...new Set([...worldDirs, ...bundleNames])].sort();
		const worlds = names.flatMap((name) => {
			try {
				return [summarizeWorld(name)];
			} catch {
				return [];
			}
		});
		return c.json({
			worlds,
			activeEnrich: getActiveEnrichState(),
		});
	});

	app.get('/api/worlds/:name', (c) => {
		const name = c.req.param('name');
		if (!validId(name)) return c.json({ error: 'Invalid world name' }, 400);
		const bundlePath = resolve(
			REPO_ROOT,
			'.alice/bundles',
			`${name}.bundle.yaml`,
		);
		const hasBundle = isFile(bundlePath);
		const rawBundleYaml = hasBundle ? readFileSync(bundlePath, 'utf8') : '';
		const parsedBundle = hasBundle
			? (YAML.parse(rawBundleYaml) as ParsedBundleYaml)
			: null;
		const { hasWorldYaml, rawWorldYaml, parsedWorld, sourceStatus } =
			readWorldSource(name, parsedBundle?.sourceHash);

		if (!hasBundle && !hasWorldYaml) {
			return c.json({ error: 'World not found' }, 404);
		}

		const bundle = parsedBundle ?? parsedWorld;
		const { enrichEntries, rawEnrichJsonl } = readEnrichTrace(name);
		const checkpoint = readCheckpointSummary(name);
		const activeEnrich = getActiveEnrichState();

		return c.json({
			name,
			hasBundle,
			hasWorldYaml,
			bundle,
			sourceStatus,
			rawBundleYaml,
			rawWorldYaml,
			enrichEntries,
			rawEnrichJsonl,
			checkpoint,
			activeEnrich:
				activeEnrich?.world === name && activeEnrich.status === 'running'
					? activeEnrich
					: null,
		});
	});

	app.post('/api/worlds/:name/enrich', async (c) => {
		const name = c.req.param('name');
		if (!validId(name)) return c.json({ error: 'Invalid world name' }, 400);
		const rawBody = await c.req.json().catch(() => ({}));
		const body = StartEnrichSchema.parse(rawBody);
		const state = startEnrichJob({ world: name, ...body }, REPO_ROOT);
		return c.json({ enrich: state }, 201);
	});

	app.post('/api/worlds/:name/enrich/cancel', (c) => {
		const name = c.req.param('name');
		if (!validId(name)) return c.json({ error: 'Invalid world name' }, 400);
		cancelEnrichJob(name);
		return c.json({ ok: true });
	});

	app.get('/api/worlds/:name/enrich/stream', (c) => {
		const name = c.req.param('name');
		if (!validId(name)) return c.json({ error: 'Invalid world name' }, 400);
		return streamJobEvents(
			c,
			(listener) => subscribeEnrich(name, listener),
			'done',
			{ type: 'done', state: null },
		);
	});

	app.notFound((c) => c.json({ error: 'Not found' }, 404));
	app.onError((err, c) => {
		if (err instanceof z.ZodError) {
			return c.json(
				{ error: err.issues[0]?.message ?? 'Invalid request' },
				400,
			);
		}
		const errStatus = (err as unknown as { status?: unknown }).status;
		const status =
			typeof errStatus === 'number'
				? (errStatus as 400 | 404 | 409 | 500)
				: 500;
		return c.json({ error: err.message || 'Internal server error' }, status);
	});

	return app;
}

export function aliceApiPlugin() {
	const listener = getRequestListener(createApiApp().fetch);
	const middleware = (
		req: { url?: string },
		res: unknown,
		next: () => void,
	) => {
		if (!req.url?.startsWith('/api/')) {
			next();
			return;
		}
		void listener(req as never, res as never);
	};

	return {
		name: 'alice-api',
		configureServer(server: {
			middlewares: { use: (fn: typeof middleware) => void };
			httpServer?: { once: (ev: string, fn: () => void) => void } | null;
		}) {
			server.middlewares.use(middleware);
			server.httpServer?.once('close', () => {
				void shutdownAllJobs();
			});
		},
		configurePreviewServer(server: {
			middlewares: { use: (fn: typeof middleware) => void };
		}) {
			server.middlewares.use(middleware);
		},
	};
}
