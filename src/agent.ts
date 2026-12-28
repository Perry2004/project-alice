import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import type { ExecOptions, VM } from '@earendil-works/gondolin';
import type { StartConfig } from './config.ts';
import { createStreamPrinter } from './stream.ts';
import { formatTouchDate } from './vm/normalize.ts';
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
	close(): Promise<void>;
}

interface SessionSync {
	trigger(): void;
	flush(flushAll?: boolean): Promise<void>;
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

async function seedHome(
	vm: VM,
	settings: Pick<StartConfig, 'inferenceUrl' | 'modelAlias' | 'username'>,
	files: readonly HomeFile[],
): Promise<void> {
	let latestAsOf: number | undefined;
	for (const { name, text, asOf } of files) {
		const ts = Date.parse(asOf);
		if (Number.isFinite(ts) && (latestAsOf === undefined || ts > latestAsOf)) {
			latestAsOf = ts;
		}
		const copy = await execAsUser(
			vm,
			settings.username,
			'cat > "$1" && touch -d "$2" "$1"',
			'seed',
			[name, formatTouchDate(asOf)],
			{ stdin: text },
		);
		if (!copy.ok) throw Error(`Home setup failed for ${name}`);
	}

	const models = {
		providers: {
			local: {
				baseUrl: settings.inferenceUrl,
				api: 'openai-responses',
				apiKey: 'none',
				models: [
					{
						id: settings.modelAlias,
						name: settings.modelAlias,
						reasoning: true,
						contextWindow: 128000,
						maxTokens: 8192,
					},
				],
			},
		},
	};

	// Pre-create ~/.pi/{agent,sessions} and models.json before normalizing
	// $HOME mtime so launching Pi does not bump $HOME to session start time.
	const prepScript =
		'umask 077 && mkdir -p "$HOME/.pi/agent" "$HOME/.pi/sessions" && cat > "$HOME/.pi/agent/models.json"' +
		(latestAsOf !== undefined ? ' && touch -d "$1" "$HOME"' : '');
	const homePrep = await execAsUser(
		vm,
		settings.username,
		prepScript,
		'home-prep',
		latestAsOf !== undefined ? [formatTouchDate(latestAsOf)] : [],
		{ stdin: JSON.stringify(models) },
	);
	if (!homePrep.ok) throw Error('Home directory preparation failed');
}

function createSessionSync(
	vm: VM,
	username: string,
	sessionPath: string,
	redact: (text: string) => string,
): SessionSync {
	let syncedBytes = 0;
	let chain: Promise<void> = Promise.resolve();
	let pendingComplete = false;

	async function syncOnce(flushAll: boolean): Promise<void> {
		const res = await vm.exec(
			[
				'/bin/sh',
				'-c',
				'for f in /home/"$2"/.pi/sessions/*.jsonl; do [ -f "$f" ] && exec tail -c +"$1" "$f"; done',
				'sync',
				String(syncedBytes + 1),
				username,
			],
			{ signal: AbortSignal.timeout(15_000) },
		);
		if (!res.ok || res.stdoutBuffer.length === 0) return;
		const buf = res.stdoutBuffer;
		const end = flushAll ? buf.length : buf.lastIndexOf(0x0a) + 1;
		if (end <= 0) return;
		let safe = redact(buf.subarray(0, end).toString('utf8'));
		if (flushAll && !safe.endsWith('\n')) safe += '\n';
		appendFileSync(sessionPath, safe, { mode: 0o600 });
		syncedBytes += end;
	}

	function enqueue(flushAll: boolean): Promise<void> {
		const next = chain.then(async () => {
			if (!flushAll) pendingComplete = false;
			try {
				await syncOnce(flushAll);
			} catch {
				// Best-effort during live run; final flush runs on exit/close.
			}
		});
		chain = next;
		return next;
	}

	return {
		trigger() {
			if (pendingComplete) return;
			pendingComplete = true;
			void enqueue(false);
		},
		flush(flushAll = false) {
			return enqueue(flushAll);
		},
	};
}

export async function startRpcAgent(
	vm: VM,
	settings: Pick<
		StartConfig,
		'inferenceUrl' | 'modelAlias' | 'username' | 'thinking' | 'key'
	>,
	files: readonly HomeFile[],
	runId: string,
	hooks: {
		onEvent: (event: PiJsonEvent) => void;
		onExit?: (error?: Error) => void;
	},
	runsDir = '.alice/runs',
): Promise<RpcAgentSession> {
	const redact = (text: string) => text.replaceAll(settings.key, '[redacted]');
	await seedHome(vm, settings, files);

	mkdirSync(runsDir, { recursive: true, mode: 0o700 });
	const sessionPath = resolve(runsDir, `${runId}.jsonl`);
	const sync = createSessionSync(vm, settings.username, sessionPath, redact);

	const controller = new AbortController();
	const proc = execAsUser(
		vm,
		settings.username,
		runScript,
		'pi',
		['rpc', settings.modelAlias, settings.thinking],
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
			proc.write(`${JSON.stringify({ type: 'prompt', message })}\n`);
		},
		abortTurn() {
			if (closed) return;
			proc.write(`${JSON.stringify({ type: 'abort' })}\n`);
		},
		async flushSync() {
			await sync.flush(false);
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
			await sync.flush(true);
		},
	};
}

export async function runAgent(
	vm: VM,
	settings: StartConfig,
	files: readonly HomeFile[],
	runId: string,
) {
	const redact = (text: string) => text.replaceAll(settings.key, '[redacted]');
	await seedHome(vm, settings, files);

	mkdirSync('.alice/runs', { recursive: true, mode: 0o700 });
	const sessionPath = `.alice/runs/${runId}.jsonl`;
	console.log('Pi session:', sessionPath);
	console.log(settings.prompt);

	const sync = createSessionSync(vm, settings.username, sessionPath, redact);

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
	let streamedTextInMessage = false;

	const proc = execAsUser(
		vm,
		settings.username,
		runScript,
		'pi',
		['json', settings.modelAlias, settings.thinking, settings.prompt],
		{ signal: controller.signal, stderr: 'ignore', stdout: 'pipe' },
	);
	// Avoid unhandled rejection if stdout iteration aborts before awaiting proc.
	proc.catch(() => {});

	let answer = '';
	try {
		if (!proc.stdout) throw Error('Guest Pi stdout pipe unavailable');

		for await (const rawLine of readLfLines(proc.stdout)) {
			let event: PiJsonEvent;
			try {
				event = JSON.parse(rawLine) as PiJsonEvent;
			} catch {
				continue;
			}

			switch (event.type) {
				case 'session':
				case 'agent_end':
				case 'agent_settled':
					sync.trigger();
					break;
				case 'message_start':
					streamedTextInMessage = false;
					break;
				case 'message_update': {
					const sub = event.assistantMessageEvent;
					if (sub?.type === 'thinking_delta' && typeof sub.delta === 'string') {
						printer.thinkingDelta(sub.delta);
					} else if (sub?.type === 'thinking_end') {
						printer.thinkingEnd();
					} else if (
						sub?.type === 'text_delta' &&
						typeof sub.delta === 'string'
					) {
						streamedTextInMessage = true;
						printer.textDelta(sub.delta);
					} else if (sub?.type === 'text_end') {
						printer.textEnd();
					}
					break;
				}
				case 'tool_execution_start': {
					const name = event.toolName ?? 'tool';
					const detail = summarizeToolArgs(name, event.args);
					printer.toolStart(name, detail || undefined);
					break;
				}
				case 'tool_execution_end': {
					const ms =
						typeof event.durationMs === 'number'
							? `(${Math.round(event.durationMs)}ms)`
							: undefined;
					printer.toolEnd(event.toolName ?? 'tool', !event.isError, ms);
					sync.trigger();
					break;
				}
				case 'auto_retry_start': {
					const delay =
						typeof event.delayMs === 'number' ? ` in ${event.delayMs}ms` : '';
					const msg = event.errorMessage ? `: ${event.errorMessage}` : '';
					printer.status(
						`↻ retry ${event.attempt ?? '?'}/${event.maxAttempts ?? '?'}${delay}${msg}`,
					);
					break;
				}
				case 'message_end': {
					printer.flush();
					const msg = event.message;
					if (msg?.role === 'assistant') {
						if (msg.stopReason === 'stop' && Array.isArray(msg.content)) {
							const turnText = msg.content
								.filter(
									(b): b is { type: 'text'; text: string } =>
										b.type === 'text' && typeof b.text === 'string',
								)
								.map((b) => b.text)
								.join('');
							if (turnText) {
								answer += turnText;
								if (!streamedTextInMessage) {
									process.stdout.write(
										`${redact(turnText)}${turnText.endsWith('\n') ? '' : '\n'}`,
									);
								}
							}
						} else if (msg.stopReason === 'error' && msg.errorMessage) {
							printer.error(msg.errorMessage);
						}
					}
					sync.trigger();
					break;
				}
			}
		}

		const result = await proc;
		if (!result.ok || !answer) throw Error('Guest Pi failed');
		return { sessionPath, answer };
	} catch (error) {
		if (interrupted) return { sessionPath, answer };
		throw error;
	} finally {
		process.off('SIGINT', onSignal);
		process.off('SIGTERM', onSignal);
		printer.flush();
		await sync.flush(true);
		if (interrupted) process.exitCode = 130;
	}
}
