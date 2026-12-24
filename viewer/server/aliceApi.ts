import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RunWorldState, WorldBundle } from '@alice/world-types';
import type { Plugin } from 'vite';
import YAML from 'yaml';

const SAFE_ID_RE = /^[a-zA-Z0-9._-]+$/;

function isFile(path: string): boolean {
	return (
		statSync(path, { throwIfNoEntry: false })?.isFile() === true &&
		realpathSync(path) === path
	);
}

function validId(id: string): boolean {
	return id !== '.' && id !== '..' && SAFE_ID_RE.test(id);
}

function getRepoRoot(): string {
	return resolve(dirname(fileURLToPath(import.meta.url)), '../..');
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
	res.statusCode = status;
	res.setHeader('Content-Type', 'application/json; charset=utf-8');
	res.setHeader('Cache-Control', 'no-store');
	res.end(JSON.stringify(payload));
}

function deriveWorldNameFromBundlePath(bundlePath?: string): string | null {
	if (typeof bundlePath !== 'string' || !bundlePath) return null;
	const base = basename(bundlePath)
		.replace(/\.bundle\.ya?ml$/i, '')
		.replace(/\.ya?ml$/i, '');
	return base || null;
}

function parseHostTimestampFromRunId(runId: string): string | null {
	// e.g. 2026-12-23T16-15-48.719Z-76f15598 -> 2026-12-23T16:15:48.719Z
	const match = runId.match(/^(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2}\.\d+Z)/);
	if (!match) return null;
	return `${match[1]}:${match[2]}:${match[3]}`;
}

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
		usage?: {
			totalTokens?: number;
			reasoning?: number;
		};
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

function loadSeedUrlsForBundle(
	repoRoot: string,
	bundlePath?: string,
): string[] {
	if (typeof bundlePath !== 'string' || !bundlePath) return [];
	const resolved = resolve(repoRoot, bundlePath);
	if (
		dirname(resolved) !== resolve(repoRoot, '.alice/bundles') ||
		!/\.ya?ml$/i.test(resolved) ||
		!isFile(resolved)
	)
		return [];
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

function summarizeRun(repoRoot: string, runId: string) {
	const runsDir = resolve(repoRoot, '.alice/runs');
	const jsonlPath = resolve(runsDir, `${runId}.jsonl`);
	const worldJsonPath = resolve(runsDir, `${runId}.world.json`);

	const raw = readFileSync(jsonlPath, 'utf8');
	const entries = parseJsonlLines(raw);

	const hasWorldJson = isFile(worldJsonPath);
	let worldJson: RawWorldJson | null = null;
	if (hasWorldJson) {
		try {
			worldJson = JSON.parse(
				readFileSync(worldJsonPath, 'utf8'),
			) as RawWorldJson;
		} catch {
			worldJson = null;
		}
	}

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
				if (lastGuestTs === null || ms > lastGuestTs) {
					lastGuestTs = ms;
				}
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
					if (typeof textPart?.text === 'string')
						promptPreview = textPart.text.slice(0, 180);
				}
			} else if (msg.role === 'assistant') {
				turnCount += 1;
				if (msg.model) model = msg.model;
				if (msg.thinkingLevel) thinkingLevel = msg.thinkingLevel;
				if (msg.usage) {
					totalTokens += msg.usage.totalTokens ?? 0;
					reasoningTokens += msg.usage.reasoning ?? 0;
				}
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

	const hostTimestamp = parseHostTimestampFromRunId(runId);
	const guestDurationMs =
		firstGuestTs !== null && lastGuestTs !== null
			? Math.max(0, lastGuestTs - firstGuestTs)
			: null;

	return {
		id: runId,
		world: deriveWorldNameFromBundlePath(worldJson?.bundlePath),
		timestamp: hostTimestamp ?? guestClock ?? '',
		guestClock,
		model: model ?? 'unknown',
		thinkingLevel: thinkingLevel ?? 'off',
		hasThinkingText,
		guestDurationMs,
		turnCount,
		toolCallCount,
		totalTokens,
		reasoningTokens,
		coldMisses: worldJson?.coldRenders ?? 0,
		hasWorldJson,
		promptPreview,
	};
}

function summarizeBundle(repoRoot: string, name: string) {
	const bundlePath = resolve(repoRoot, '.alice/bundles', `${name}.bundle.yaml`);
	const raw = readFileSync(bundlePath, 'utf8');
	const parsed = YAML.parse(raw) as Record<string, unknown>;

	const worldYamlPath = resolve(repoRoot, 'worlds', name, 'world.yaml');
	let sourceStatus: 'fresh' | 'stale' | 'missing' = 'missing';
	if (isFile(worldYamlPath)) {
		const sourceRaw = readFileSync(worldYamlPath, 'utf8');
		const currentHash = createHash('sha256')
			.update(sourceRaw, 'utf8')
			.digest('hex');
		sourceStatus = parsed.sourceHash === currentHash ? 'fresh' : 'stale';
	}

	const lore = Array.isArray(parsed.lore) ? parsed.lore : [];
	const home = Array.isArray(parsed.home) ? parsed.home : [];
	const pages = Array.isArray(parsed.pages) ? parsed.pages : [];
	const privateHosts = Array.isArray(parsed.privateHosts)
		? parsed.privateHosts
		: [];

	const audit =
		typeof parsed.audit === 'object' && parsed.audit !== null
			? parsed.audit
			: null;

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
		loreCount: lore.length,
		homeFilesCount: home.length,
		seedPagesCount: pages.length,
		privateHostsCount: privateHosts.length,
	};
}

function handleApiRequest(
	req: IncomingMessage,
	res: ServerResponse,
	next: () => void,
): void {
	if (req.method !== 'GET' || !req.url?.startsWith('/api/')) {
		next();
		return;
	}

	// Plugin middleware runs before Vite's own host validation.
	if (
		!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host ?? '')
	) {
		sendJson(res, 403, { error: 'Invalid host' });
		return;
	}
	const repoRoot = getRepoRoot();
	const url = new URL(req.url, 'http://localhost');
	const pathname = url.pathname;

	try {
		if (pathname === '/api/runs') {
			const runsDir = resolve(repoRoot, '.alice/runs');
			if (!statSync(runsDir, { throwIfNoEntry: false })?.isDirectory()) {
				sendJson(res, 200, { runs: [] });
				return;
			}
			const files = readdirSync(runsDir)
				.filter((f) => f.endsWith('.jsonl'))
				.map((f) => f.slice(0, -'.jsonl'.length))
				.filter((id) => validId(id) && isFile(resolve(runsDir, `${id}.jsonl`)))
				.sort((a, b) => b.localeCompare(a));

			const runs = files.map((id) => summarizeRun(repoRoot, id));
			sendJson(res, 200, { runs });
			return;
		}

		const runMatch = pathname.match(/^\/api\/runs\/([^/]+)$/);
		if (runMatch?.[1]) {
			const runId = runMatch[1];
			if (!validId(runId)) {
				sendJson(res, 400, { error: 'Invalid run id' });
				return;
			}
			const jsonlPath = resolve(repoRoot, '.alice/runs', `${runId}.jsonl`);
			if (!isFile(jsonlPath)) {
				sendJson(res, 404, { error: 'Run not found' });
				return;
			}
			const rawJsonl = readFileSync(jsonlPath, 'utf8');
			const entries = parseJsonlLines(rawJsonl);

			const worldJsonPath = resolve(
				repoRoot,
				'.alice/runs',
				`${runId}.world.json`,
			);
			let worldJson: RawWorldJson | null = null;
			if (isFile(worldJsonPath)) {
				try {
					worldJson = JSON.parse(
						readFileSync(worldJsonPath, 'utf8'),
					) as RawWorldJson;
				} catch {
					worldJson = null;
				}
			}

			const seedUrls = loadSeedUrlsForBundle(repoRoot, worldJson?.bundlePath);
			sendJson(res, 200, {
				id: runId,
				entries,
				worldJson,
				seedUrls,
				rawJsonl,
			});
			return;
		}

		if (pathname === '/api/bundles') {
			const bundlesDir = resolve(repoRoot, '.alice/bundles');
			if (!statSync(bundlesDir, { throwIfNoEntry: false })?.isDirectory()) {
				sendJson(res, 200, { bundles: [] });
				return;
			}
			const names = readdirSync(bundlesDir)
				.filter((f) => f.endsWith('.bundle.yaml'))
				.map((f) => f.slice(0, -'.bundle.yaml'.length))
				.filter(
					(name) =>
						validId(name) && isFile(resolve(bundlesDir, `${name}.bundle.yaml`)),
				)
				.sort();

			const bundles = names.flatMap((name) => {
				try {
					return [summarizeBundle(repoRoot, name)];
				} catch {
					console.warn('Skipping unreadable bundle', name);
					return [];
				}
			});
			sendJson(res, 200, { bundles });
			return;
		}

		const bundleMatch = pathname.match(/^\/api\/bundles\/([^/]+)$/);
		if (bundleMatch?.[1]) {
			const name = bundleMatch[1];
			if (!validId(name)) {
				sendJson(res, 400, { error: 'Invalid bundle name' });
				return;
			}
			const bundlePath = resolve(
				repoRoot,
				'.alice/bundles',
				`${name}.bundle.yaml`,
			);
			if (!isFile(bundlePath)) {
				sendJson(res, 404, { error: 'Bundle not found' });
				return;
			}
			const rawBundleYaml = readFileSync(bundlePath, 'utf8');
			const bundle = YAML.parse(rawBundleYaml);

			const worldYamlPath = resolve(repoRoot, 'worlds', name, 'world.yaml');
			const rawWorldYaml = isFile(worldYamlPath)
				? readFileSync(worldYamlPath, 'utf8')
				: null;

			let sourceStatus: 'fresh' | 'stale' | 'missing' = 'missing';
			if (rawWorldYaml !== null) {
				const currentHash = createHash('sha256')
					.update(rawWorldYaml, 'utf8')
					.digest('hex');
				sourceStatus =
					(bundle as { sourceHash?: string })?.sourceHash === currentHash
						? 'fresh'
						: 'stale';
			}

			sendJson(res, 200, {
				name,
				bundle,
				sourceStatus,
				rawBundleYaml,
				rawWorldYaml,
			});
			return;
		}

		sendJson(res, 404, { error: 'Not found' });
	} catch {
		sendJson(res, 500, {
			error: 'Could not read viewer data',
		});
	}
}

export function aliceApiPlugin(): Plugin {
	return {
		name: 'alice-read-only-api',
		configureServer(server) {
			server.middlewares.use((req, res, next) => {
				handleApiRequest(req, res, next);
			});
		},
		configurePreviewServer(server) {
			server.middlewares.use((req, res, next) => {
				handleApiRequest(req, res, next);
			});
		},
	};
}
