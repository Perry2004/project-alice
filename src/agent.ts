import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import type { VM } from '@earendil-works/gondolin';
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
import { execAsUser, seedHome } from './vm/seedHome.ts';
import type { HomeFile } from './world/schema.ts';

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

export function summarizeToolArgs(
	toolName: string,
	args?: {
		command?: unknown;
		path?: unknown;
		query?: unknown;
		domain?: unknown;
	},
): string {
	if (toolName === 'web_search') {
		const query =
			typeof args?.query === 'string'
				? args.query.replace(/\s+/g, ' ').trim()
				: '';
		const domain =
			typeof args?.domain === 'string'
				? args.domain.replace(/\s+/g, ' ').trim()
				: '';
		const combined = query
			? domain
				? `${query} (site:${domain})`
				: query
			: domain
				? `site:${domain}`
				: '';
		return combined.length > 120 ? `${combined.slice(0, 117)}...` : combined;
	}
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
		searchEnabled?: boolean;
		gatewayApiKey?: string;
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
	await seedHome(vm, settings, files, {
		resume,
		searchEnabled: options?.searchEnabled,
		gatewayApiKey: options?.gatewayApiKey,
	});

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
		searchEnabled?: boolean;
		gatewayApiKey?: string;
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
	await seedHome(vm, settings, files, {
		resume,
		searchEnabled: options?.searchEnabled,
		gatewayApiKey: options?.gatewayApiKey,
	});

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
