import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RunWorldState, WorldBundle } from '@alice/world-types';
import { getRequestListener } from '@hono/node-server';
import { Hono } from 'hono';
import type { Connect, Plugin } from 'vite';
import YAML from 'yaml';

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

function readWorldSource(name: string, expectedHash: unknown) {
	const worldYamlPath = resolve(REPO_ROOT, 'worlds', name, 'world.yaml');
	if (!isFile(worldYamlPath)) {
		return { rawWorldYaml: null, sourceStatus: 'missing' as const };
	}
	const rawWorldYaml = readFileSync(worldYamlPath, 'utf8');
	const currentHash = createHash('sha256')
		.update(rawWorldYaml, 'utf8')
		.digest('hex');
	return {
		rawWorldYaml,
		sourceStatus:
			expectedHash === currentHash ? ('fresh' as const) : ('stale' as const),
	};
}

function loadSeedUrlsForBundle(bundlePath?: string): string[] {
	if (typeof bundlePath !== 'string' || !bundlePath) return [];
	const resolved = resolve(REPO_ROOT, bundlePath);
	if (
		dirname(resolved) !== resolve(REPO_ROOT, '.alice/bundles') ||
		!/\.ya?ml$/i.test(resolved) ||
		!isFile(resolved)
	) {
		return [];
	}
	try {
		const parsed = YAML.parse(readFileSync(resolved, 'utf8')) as Partial<
			Pick<WorldBundle, 'pages'>
		>;
		return (parsed?.pages ?? [])
			.map((p) => p?.url)
			.filter((u): u is string => typeof u === 'string');
	} catch {
		return [];
	}
}

function summarizeRun(runId: string) {
	const jsonlPath = resolve(REPO_ROOT, '.alice/runs', `${runId}.jsonl`);
	const entries = parseJsonlLines(readFileSync(jsonlPath, 'utf8'));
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

	return {
		id: runId,
		world,
		timestamp: hostTimestamp ?? guestClock ?? '',
		guestClock,
		model: model ?? 'unknown',
		thinkingLevel: thinkingLevel ?? 'off',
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
	};
}

function summarizeBundle(name: string) {
	const bundlePath = resolve(
		REPO_ROOT,
		'.alice/bundles',
		`${name}.bundle.yaml`,
	);
	const parsed = YAML.parse(readFileSync(bundlePath, 'utf8')) as Record<
		string,
		unknown
	>;
	const { sourceStatus } = readWorldSource(name, parsed.sourceHash);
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
		sourceStatus,
		auditStatus:
			audit && 'status' in audit && typeof audit.status === 'string'
				? audit.status
				: sourceStatus,
		loreCount: count(parsed.lore),
		homeFilesCount: count(parsed.home),
		seedPagesCount: count(parsed.pages),
		privateHostsCount: count(parsed.privateHosts),
	};
}

function listIds(dir: string, suffix: string): string[] {
	if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
	return readdirSync(dir)
		.filter((f) => f.endsWith(suffix))
		.map((f) => f.slice(0, -suffix.length))
		.filter((id) => validId(id) && isFile(resolve(dir, `${id}${suffix}`)));
}

function createApiApp() {
	const app = new Hono();

	app.use('/api/*', async (c, next) => {
		// Plugin middleware runs before Vite's own host validation.
		if (!LOCAL_HOST_RE.test(c.req.header('host') ?? '')) {
			return c.json({ error: 'Invalid host' }, 403);
		}
		await next();
		c.header('Cache-Control', 'no-store');
	});

	app.get('/api/runs', (c) => {
		const ids = listIds(resolve(REPO_ROOT, '.alice/runs'), '.jsonl').sort(
			(a, b) => b.localeCompare(a),
		);
		return c.json({ runs: ids.map(summarizeRun) });
	});

	app.get('/api/runs/:id', (c) => {
		const runId = c.req.param('id');
		if (!validId(runId)) return c.json({ error: 'Invalid run id' }, 400);
		const jsonlPath = resolve(REPO_ROOT, '.alice/runs', `${runId}.jsonl`);
		if (!isFile(jsonlPath)) return c.json({ error: 'Run not found' }, 404);

		const rawJsonl = readFileSync(jsonlPath, 'utf8');
		const { worldJson } = readWorldJson(runId);
		return c.json({
			id: runId,
			entries: parseJsonlLines(rawJsonl),
			worldJson,
			seedUrls: loadSeedUrlsForBundle(worldJson?.bundlePath),
			rawJsonl,
		});
	});

	app.get('/api/bundles', (c) => {
		const names = listIds(
			resolve(REPO_ROOT, '.alice/bundles'),
			'.bundle.yaml',
		).sort();
		const bundles = names.flatMap((name) => {
			try {
				return [summarizeBundle(name)];
			} catch {
				console.warn('Skipping unreadable bundle', name);
				return [];
			}
		});
		return c.json({ bundles });
	});

	app.get('/api/bundles/:name', (c) => {
		const name = c.req.param('name');
		if (!validId(name)) return c.json({ error: 'Invalid bundle name' }, 400);
		const bundlePath = resolve(
			REPO_ROOT,
			'.alice/bundles',
			`${name}.bundle.yaml`,
		);
		if (!isFile(bundlePath)) return c.json({ error: 'Bundle not found' }, 404);

		const rawBundleYaml = readFileSync(bundlePath, 'utf8');
		const bundle = YAML.parse(rawBundleYaml);
		const { rawWorldYaml, sourceStatus } = readWorldSource(
			name,
			(bundle as { sourceHash?: string })?.sourceHash,
		);
		return c.json({ name, bundle, sourceStatus, rawBundleYaml, rawWorldYaml });
	});

	app.notFound((c) => c.json({ error: 'Not found' }, 404));
	app.onError((_err, c) =>
		c.json({ error: 'Could not read viewer data' }, 500),
	);

	return app;
}

export function aliceApiPlugin(): Plugin {
	const listener = getRequestListener(createApiApp().fetch);
	const middleware: Connect.NextHandleFunction = (req, res, next) => {
		if (req.method !== 'GET' || !req.url?.startsWith('/api/')) {
			next();
			return;
		}
		void listener(req, res);
	};

	return {
		name: 'alice-read-only-api',
		configureServer(server) {
			server.middlewares.use(middleware);
		},
		configurePreviewServer(server) {
			server.middlewares.use(middleware);
		},
	};
}
