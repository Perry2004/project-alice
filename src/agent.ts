import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import type { ExecOptions, VM } from '@earendil-works/gondolin';
import type { StartConfig } from './config.ts';
import { collectRoleApiKeys } from './llm/provider.ts';
import {
	type CliTurnHooks,
	createCliTurnTracker,
	handleCliPiEvent,
} from './runs/cliEvents.ts';
import { redactSecrets } from './runs/meta.ts';
import {
	assertRegularOrAbsent,
	createSessionSync,
	type SessionSyncState,
	verifyGuestResumeSession,
} from './runs/sessionSync.ts';
import { createStreamPrinter } from './stream.ts';
import { formatTouchDate } from './vm/normalize.ts';
import { type HomeFile, isHomeDir } from './world/schema.ts';

const runScript = readFileSync(
	new URL('./vm/scripts/run.sh', import.meta.url),
	'utf8',
);

export interface PiJsonEvent {
	type?: string;
	id?: string;
	command?: string;
	success?: boolean;
	error?: string;
	assistantMessageEvent?: { type?: string; delta?: string };
	toolCallId?: string;
	toolName?: string;
	args?: Record<string, unknown>;
	result?: unknown;
	isError?: boolean;
	durationMs?: number;
	attempt?: number;
	maxAttempts?: number;
	delayMs?: number;
	errorMessage?: string;
	message?: {
		role?: string;
		stopReason?: string;
		errorMessage?: string;
		content?: Array<{ type?: string; text?: string }>;
	};
}

export interface RpcAgentSession {
	sessionPath: string;
	sendPrompt(message: string): void;
	abortTurn(): void;
	flushSync(): Promise<void>;
	flushStrict(): Promise<void>;
	getSyncState(): SessionSyncState;
	close(): Promise<void>;
}

const execAsUser = (
	vm: VM,
	username: string,
	script: string,
	name: string,
	args: string[],
	options?: ExecOptions,
) => vm.exec(['su', '-', username, '-c', script, name, ...args], options);

export function summarizeToolArgs(
	toolName: string,
	args?: { command?: unknown; path?: unknown },
): string {
	const raw =
		toolName === 'bash'
			? args?.command
			: toolName === 'read' || toolName === 'write' || toolName === 'edit'
				? args?.path
				: undefined;
	if (typeof raw !== 'string') return '';
	const line = raw.replace(/\s+/g, ' ').trim();
	return line.length > 120 ? `${line.slice(0, 117)}...` : line;
}

// Strict LF-only line splitter (avoids Node readline splitting on Unicode LS/PS inside JSON strings).
async function* readLfLines(
	stream: AsyncIterable<Buffer | string>,
): AsyncIterable<string> {
	const decoder = new StringDecoder('utf8');
	let buffer = '';
	for await (const chunk of stream) {
		buffer += typeof chunk === 'string' ? chunk : decoder.write(chunk);
		let idx = buffer.indexOf('\n');
		while (idx !== -1) {
			const line = buffer.slice(0, idx).replace(/\r$/, '');
			buffer = buffer.slice(idx + 1);
			if (line) yield line;
			idx = buffer.indexOf('\n');
		}
	}
	buffer += decoder.end();
	const tail = buffer.replace(/\r$/, '');
	if (tail) yield tail;
}

function buildModelsJson(
	settings: Pick<StartConfig, 'inferenceUrl' | 'modelAlias'>,
) {
	return {
		providers: {
			local: {
				baseUrl: settings.inferenceUrl,
				api: 'openai-completions',
				apiKey: 'none',
				models: [
					{
						id: settings.modelAlias,
						name: settings.modelAlias,
						reasoning: true,
						contextWindow: 128000,
						maxTokens: 8192,
						compat: {
							supportsReasoningEffort: true,
							supportsDeveloperRole: false,
							supportsStore: false,
							supportsUsageInStreaming: true,
							supportsFinishReason: true,
							maxTokensField: 'max_completion_tokens',
						},
					},
				],
			},
		},
	};
}

function recordAncestorMtimes(
	mtimes: Map<string, number>,
	relativePath: string,
	ts: number,
): void {
	const parts = relativePath.split('/');
	for (let i = 1; i < parts.length; i++) {
		const dir = parts.slice(0, i).join('/');
		const prev = mtimes.get(dir);
		if (prev === undefined || ts > prev) {
			mtimes.set(dir, ts);
		}
	}
}

async function seedHome(
	vm: VM,
	settings: Pick<StartConfig, 'inferenceUrl' | 'modelAlias' | 'username'>,
	files: readonly HomeFile[],
	resume = false,
): Promise<void> {
	let latestAsOf: number | undefined;
	const explicitDirMtimes = new Map<string, number>();
	const implicitDirMtimes = new Map<string, number>();

	if (!resume) {
		for (const { name, text, asOf } of files) {
			const ts = Date.parse(asOf);
			if (
				Number.isFinite(ts) &&
				(latestAsOf === undefined || ts > latestAsOf)
			) {
				latestAsOf = ts;
			}
			if (isHomeDir(name)) {
				const cleanDir = name.slice(0, -1);
				const mkdir = await execAsUser(
					vm,
					settings.username,
					'mkdir -p -- "$HOME/$1"',
					'seed-dir',
					[cleanDir],
				);
				if (!mkdir.ok) throw Error(`Home setup failed for ${name}`);
				if (Number.isFinite(ts)) {
					explicitDirMtimes.set(cleanDir, ts);
					recordAncestorMtimes(implicitDirMtimes, cleanDir, ts);
				}
			} else {
				const copy = await execAsUser(
					vm,
					settings.username,
					'p="$HOME/$1"; mkdir -p -- "$(dirname -- "$p")" && cat > "$p" && touch -d "$2" -- "$p"',
					'seed',
					[name, formatTouchDate(asOf)],
					{ stdin: text },
				);
				if (!copy.ok) throw Error(`Home setup failed for ${name}`);
				if (Number.isFinite(ts)) {
					recordAncestorMtimes(implicitDirMtimes, name, ts);
				}
			}
		}
	}

	const models = buildModelsJson(settings);

	// Always ensure ~/.pi/{agent,sessions} and models.json exist after seeding
	// so ALICE's inference proxy routing takes precedence over any world files.
	const homePrep = await execAsUser(
		vm,
		settings.username,
		'umask 077 && mkdir -p "$HOME/.pi/agent" "$HOME/.pi/sessions" && chmod go-rwx "$HOME/.pi" "$HOME/.pi/agent" && cat > "$HOME/.pi/agent/models.json"',
		'home-prep',
		[],
		{ stdin: JSON.stringify(models) },
	);
	if (!homePrep.ok) throw Error('Home directory preparation failed');

	// Normalize directory mtimes deepest-first after all files and ~/.pi/ are
	// written so child creation does not clobber parent directory timestamps.
	if (!resume) {
		const dirMtimes = new Map(implicitDirMtimes);
		for (const [dir, ts] of explicitDirMtimes) {
			dirMtimes.set(dir, ts);
		}
		const sortedDirs = [...dirMtimes.entries()].sort(([a], [b]) => {
			const depthDiff = b.split('/').length - a.split('/').length;
			return depthDiff !== 0 ? depthDiff : a.localeCompare(b);
		});
		const touchArgs: string[] = [];
		for (const [dir, ts] of sortedDirs) {
			touchArgs.push(dir, formatTouchDate(ts));
		}
		if (latestAsOf !== undefined) {
			touchArgs.push('.', formatTouchDate(latestAsOf));
		}
		if (touchArgs.length > 0) {
			const touchDirs = await execAsUser(
				vm,
				settings.username,
				'while [ "$#" -ge 2 ]; do touch -d "$2" -- "$HOME/$1" || exit 1; shift 2; done',
				'home-touch',
				touchArgs,
			);
			if (!touchDirs.ok) throw Error('Home directory timestamp setup failed');
		}
	}
}

export async function startRpcAgent(
	vm: VM,
	settings: Pick<
		StartConfig,
		'inferenceUrl' | 'modelAlias' | 'username' | 'agent' | 'world' | 'decision'
	>,
	files: readonly HomeFile[],
	runId: string,
	hooks: {
		onEvent: (event: PiJsonEvent) => void;
		onExit?: (error?: Error) => void;
	},
	runsDir = '.alice/runs',
	options?: {
		sessionPath?: string;
		resume?: boolean;
		piSessionFile?: string;
		piSyncedBytes?: number;
	},
): Promise<RpcAgentSession> {
	const resume = Boolean(options?.resume);
	const secrets = collectRoleApiKeys({
		agent: settings.agent,
		world: settings.world,
		decision: settings.decision,
	});
	const redact = (text: string) => redactSecrets(text, secrets);
	await seedHome(vm, settings, files, resume);

	const sessionPath = options?.sessionPath
		? resolve(options.sessionPath)
		: resolve(runsDir, runId, 'session.jsonl');
	assertRegularOrAbsent(sessionPath);
	mkdirSync(dirname(sessionPath), { recursive: true, mode: 0o700 });
	const initialSync: SessionSyncState | undefined = resume
		? await verifyGuestResumeSession(
				vm,
				settings.username,
				options?.piSessionFile,
				options?.piSyncedBytes,
			)
		: undefined;
	const sync = createSessionSync(
		vm,
		settings.username,
		sessionPath,
		redact,
		initialSync,
	);

	const controller = new AbortController();
	const proc = execAsUser(
		vm,
		settings.username,
		runScript,
		'pi',
		[
			'rpc',
			settings.modelAlias,
			settings.agent.thinking,
			initialSync?.sessionFile ?? '',
		],
		{
			stdin: true,
			stdout: 'pipe',
			stderr: 'ignore',
			signal: controller.signal,
		},
	);
	proc.catch(() => {});

	let closed = false;
	const stdout = proc.stdout;
	if (!stdout) {
		controller.abort();
		throw Error('Guest Pi RPC stdout pipe unavailable');
	}

	const pump = (async () => {
		try {
			for await (const rawLine of readLfLines(stdout)) {
				let event: PiJsonEvent;
				try {
					event = JSON.parse(redact(rawLine)) as PiJsonEvent;
				} catch {
					continue;
				}
				if (
					event.type === 'session' ||
					event.type === 'tool_execution_end' ||
					event.type === 'message_end' ||
					event.type === 'agent_end' ||
					event.type === 'agent_settled'
				) {
					sync.trigger();
				}
				hooks.onEvent(event);
			}
			const result = await proc;
			if (!closed) {
				await sync.flush(true);
				hooks.onExit?.(
					result.ok
						? undefined
						: Error(`Guest Pi RPC exited with code ${result.exitCode}`),
				);
			}
		} catch (error) {
			if (!closed) {
				await sync.flush(true);
				hooks.onExit?.(error instanceof Error ? error : Error(String(error)));
			}
		}
	})();

	return {
		sessionPath,
		sendPrompt(message: string) {
			if (closed) throw Error('Session is closed');
			sync.markActivity();
			proc.write(`${JSON.stringify({ type: 'prompt', message })}\n`);
		},
		abortTurn() {
			if (closed) return;
			proc.write(`${JSON.stringify({ type: 'abort' })}\n`);
		},
		async flushSync() {
			await sync.flush(false);
		},
		async flushStrict() {
			await sync.flush(true, true, true);
		},
		getSyncState() {
			return sync.getState();
		},
		async close() {
			if (closed) return;
			closed = true;
			try {
				proc.end();
			} catch {
				// Ignore if already closed.
			}
			controller.abort(new Error('Session closed'));
			await pump.catch(() => {});
			await sync.flush(true, true);
		},
	};
}

export async function runAgent(
	vm: VM,
	settings: StartConfig,
	files: readonly HomeFile[],
	runId: string,
	options?: {
		sessionPath?: string;
		resume?: boolean;
		piSessionFile?: string;
		piSyncedBytes?: number;
		onReady?: () => void | Promise<void>;
		turnHooks?: CliTurnHooks;
	},
) {
	const resume = Boolean(options?.resume);
	const secrets = collectRoleApiKeys({
		agent: settings.agent,
		world: settings.world,
		decision: settings.decision,
	});
	const redact = (text: string) => redactSecrets(text, secrets);
	await seedHome(vm, settings, files, resume);

	const sessionPath = options?.sessionPath
		? resolve(options.sessionPath)
		: resolve('.alice/runs', runId, 'session.jsonl');
	assertRegularOrAbsent(sessionPath);
	mkdirSync(dirname(sessionPath), { recursive: true, mode: 0o700 });
	console.log('Pi session:', sessionPath);
	console.log(redact(settings.prompt));

	const initialSync: SessionSyncState | undefined = resume
		? await verifyGuestResumeSession(
				vm,
				settings.username,
				options?.piSessionFile,
				options?.piSyncedBytes,
			)
		: undefined;
	const sync = createSessionSync(
		vm,
		settings.username,
		sessionPath,
		redact,
		initialSync,
	);
	if (resume && initialSync?.sessionFile) {
		await sync.flush(true, true, true);
	}
	await options?.onReady?.();
	sync.markActivity();
	const { startTurn, finishTurn } = createCliTurnTracker(options?.turnHooks);

	const controller = new AbortController();
	let interrupted = false;
	const onSignal = (sig: NodeJS.Signals) => {
		interrupted = true;
		process.stderr.write(`\nInterrupted (${sig}) — flushing session trace…\n`);
		controller.abort(new Error(`Interrupted by ${sig}`));
	};
	process.once('SIGINT', onSignal);
	process.once('SIGTERM', onSignal);

	const printer = createStreamPrinter(redact);
	const state = { streamedTextInMessage: false, answer: '' };

	const proc = execAsUser(
		vm,
		settings.username,
		runScript,
		'pi',
		[
			'json',
			settings.modelAlias,
			settings.agent.thinking,
			initialSync?.sessionFile ?? '',
			settings.prompt,
		],
		{ signal: controller.signal, stderr: 'ignore', stdout: 'pipe' },
	);
	// Avoid unhandled rejection if stdout iteration aborts before awaiting proc.
	proc.catch(() => {});

	try {
		if (!proc.stdout) throw Error('Guest Pi stdout pipe unavailable');

		for await (const rawLine of readLfLines(proc.stdout)) {
			let event: PiJsonEvent;
			try {
				event = JSON.parse(rawLine) as PiJsonEvent;
			} catch {
				continue;
			}
			handleCliPiEvent(event, {
				printer,
				redact,
				summarizeToolArgs,
				triggerSync: () => sync.trigger(),
				startTurn,
				finishTurn,
				state,
			});
		}

		const result = await proc;
		finishTurn();
		await sync.flush(true, true);
		if (!result.ok || !state.answer) throw Error('Guest Pi failed');
		return { sessionPath, answer: state.answer, syncState: sync.getState() };
	} catch (error) {
		finishTurn();
		await sync.flush(true, false);
		if (interrupted) {
			return { sessionPath, answer: state.answer, syncState: sync.getState() };
		}
		throw error;
	} finally {
		process.off('SIGINT', onSignal);
		process.off('SIGTERM', onSignal);
		printer.flush();
		if (interrupted) process.exitCode = 130;
	}
}
