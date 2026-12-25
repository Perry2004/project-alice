import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { styleText } from 'node:util';
import type { ExecOptions, VM } from '@earendil-works/gondolin';
import type { StartConfig } from './config.ts';
import { formatTouchDate } from './vm/normalize.ts';
import type { HomeFile } from './world/schema.ts';

const runScript = readFileSync(
	new URL('./vm/scripts/run.sh', import.meta.url),
	'utf8',
);

interface PiJsonEvent {
	type?: string;
	assistantMessageEvent?: { type?: string; delta?: string };
	toolName?: string;
	args?: { command?: unknown; path?: unknown };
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

interface SessionSync {
	trigger(): void;
	flush(): Promise<void>;
}

const execAsAlice = (
	vm: VM,
	script: string,
	name: string,
	args: string[],
	options?: ExecOptions,
) => vm.exec(['su', '-', 'alice', '-c', script, name, ...args], options);

function summarizeToolArgs(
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

async function seedHome(
	vm: VM,
	settings: StartConfig,
	files: readonly HomeFile[],
): Promise<void> {
	let latestAsOf: number | undefined;
	for (const { name, text, asOf } of files) {
		const ts = Date.parse(asOf);
		if (Number.isFinite(ts) && (latestAsOf === undefined || ts > latestAsOf)) {
			latestAsOf = ts;
		}
		const copy = await execAsAlice(
			vm,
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
	// /home/alice mtime so launching Pi does not bump /home/alice to session start time.
	const prepScript =
		'umask 077 && mkdir -p "$HOME/.pi/agent" "$HOME/.pi/sessions" && cat > "$HOME/.pi/agent/models.json"' +
		(latestAsOf !== undefined ? ' && touch -d "$1" "$HOME"' : '');
	const homePrep = await execAsAlice(
		vm,
		prepScript,
		'home-prep',
		latestAsOf !== undefined ? [formatTouchDate(latestAsOf)] : [],
		{ stdin: JSON.stringify(models) },
	);
	if (!homePrep.ok) throw Error('Home directory preparation failed');
}

function createSessionSync(
	vm: VM,
	sessionPath: string,
	redact: (text: string) => string,
): SessionSync {
	let syncedBytes = 0;
	let running: Promise<void> | undefined;
	let queued = false;

	async function syncOnce(flushAll: boolean): Promise<void> {
		const res = await vm.exec(
			[
				'/bin/sh',
				'-c',
				'for f in /home/alice/.pi/sessions/*.jsonl; do [ -f "$f" ] && exec tail -c +"$1" "$f"; done',
				'sync',
				String(syncedBytes + 1),
			],
			{ signal: AbortSignal.timeout(15_000) },
		);
		if (!res.ok || res.stdoutBuffer.length === 0) return;
		const buf = res.stdoutBuffer;
		const end = flushAll ? buf.length : buf.lastIndexOf(0x0a) + 1;
		if (end <= 0) return;
		syncedBytes += end;
		let safe = redact(buf.subarray(0, end).toString('utf8'));
		if (flushAll && !safe.endsWith('\n')) safe += '\n';
		appendFileSync(sessionPath, safe, { mode: 0o600 });
	}

	return {
		trigger() {
			if (running) {
				queued = true;
				return;
			}
			running = (async () => {
				try {
					do {
						queued = false;
						await syncOnce(false);
					} while (queued);
				} catch {
					// Best-effort during live run; final flush runs in finally.
				} finally {
					running = undefined;
				}
			})();
		},
		async flush() {
			if (running) await running;
			try {
				await syncOnce(true);
			} catch {
				// VM may already be shutting down.
			}
		},
	};
}

async function runInteractive(
	vm: VM,
	settings: StartConfig,
	sessionPath: string,
	sync: SessionSync,
	isPaused?: () => boolean,
) {
	const controller = new AbortController();
	let terminated = false;
	const onTerm = () => {
		terminated = true;
		controller.abort(new Error('Terminated by SIGTERM'));
	};
	process.once('SIGTERM', onTerm);

	const syncTimer = setInterval(() => {
		if (!isPaused?.()) sync.trigger();
	}, 3_000).unref();

	const { TERM, COLORTERM } = process.env;
	const proc = execAsAlice(
		vm,
		runScript,
		'pi',
		[
			'tui',
			settings.modelAlias,
			settings.thinking,
			TERM || 'xterm-256color',
			COLORTERM || 'truecolor',
			...(settings.prompt ? [settings.prompt] : []),
		],
		{
			pty: true,
			stdin: true,
			stdout: 'inherit',
			stderr: 'inherit',
			signal: controller.signal,
		},
	);
	proc.attach(process.stdin, process.stdout, process.stderr);

	try {
		const result = await proc;
		if (!result.ok && result.exitCode !== 130) {
			throw Error(`Guest Pi exited with code ${result.exitCode}`);
		}
		return { sessionPath, answer: '' };
	} catch (error) {
		if (terminated) return { sessionPath, answer: '' };
		throw error;
	} finally {
		clearInterval(syncTimer);
		process.off('SIGTERM', onTerm);
		await sync.flush();
		if (terminated) process.exitCode = 143;
	}
}

async function runHeadless(
	vm: VM,
	settings: StartConfig,
	sessionPath: string,
	sync: SessionSync,
	redact: (text: string) => string,
) {
	const prompt = settings.prompt;
	if (!prompt) throw Error('Missing prompt for non-interactive run');

	const controller = new AbortController();
	const signal = AbortSignal.any([
		controller.signal,
		AbortSignal.timeout(240_000),
	]);
	let interrupted = false;
	const onSignal = (sig: NodeJS.Signals) => {
		interrupted = true;
		process.stderr.write(`\nInterrupted (${sig}) — flushing session trace…\n`);
		controller.abort(new Error(`Interrupted by ${sig}`));
	};
	process.once('SIGINT', onSignal);
	process.once('SIGTERM', onSignal);

	const dim = (text: string) =>
		process.stderr.isTTY ? styleText('dim', text) : text;
	let thinkingOpen = false;
	let textOpen = false;
	let textEndedWithNewline = true;
	let streamedTextInMessage = false;

	const closeThinking = () => {
		if (!thinkingOpen) return;
		process.stderr.write('\n');
		thinkingOpen = false;
	};
	const closeText = () => {
		if (!textOpen) return;
		if (!textEndedWithNewline) process.stdout.write('\n');
		textOpen = false;
		textEndedWithNewline = true;
	};
	const flushOutput = () => {
		closeThinking();
		closeText();
	};

	const proc = execAsAlice(
		vm,
		runScript,
		'pi',
		['json', settings.modelAlias, settings.thinking, prompt],
		{ signal, stderr: 'ignore', stdout: 'pipe' },
	);
	// Avoid unhandled rejection if stdout iteration aborts before awaiting proc.
	proc.catch(() => {});

	let answer = '';
	try {
		if (!proc.stdout) throw Error('Guest Pi stdout pipe unavailable');
		const lines = createInterface({ input: proc.stdout, crlfDelay: Infinity });

		for await (const rawLine of lines) {
			if (!rawLine) continue;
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
						closeText();
						if (!thinkingOpen) {
							process.stderr.write(dim('[thinking] '));
							thinkingOpen = true;
						}
						process.stderr.write(dim(redact(sub.delta)));
					} else if (sub?.type === 'thinking_end') {
						closeThinking();
					} else if (
						sub?.type === 'text_delta' &&
						typeof sub.delta === 'string'
					) {
						closeThinking();
						const delta = redact(sub.delta);
						textOpen = true;
						streamedTextInMessage = true;
						textEndedWithNewline = delta.endsWith('\n');
						process.stdout.write(delta);
					} else if (sub?.type === 'text_end') {
						closeText();
					}
					break;
				}
				case 'tool_execution_start': {
					flushOutput();
					const name = event.toolName ?? 'tool';
					const detail = summarizeToolArgs(name, event.args);
					process.stderr.write(
						`${dim(detail ? `▸ ${name}: ${redact(detail)}` : `▸ ${name}`)}\n`,
					);
					break;
				}
				case 'tool_execution_end': {
					flushOutput();
					const ms =
						typeof event.durationMs === 'number'
							? ` (${Math.round(event.durationMs)}ms)`
							: '';
					process.stderr.write(
						`${dim(`${event.isError ? '✗' : '✓'} ${event.toolName ?? 'tool'}${ms}`)}\n`,
					);
					sync.trigger();
					break;
				}
				case 'auto_retry_start': {
					flushOutput();
					const delay =
						typeof event.delayMs === 'number' ? ` in ${event.delayMs}ms` : '';
					const msg = event.errorMessage
						? `: ${redact(event.errorMessage)}`
						: '';
					process.stderr.write(
						`↻ retry ${event.attempt ?? '?'}/${event.maxAttempts ?? '?'}${delay}${msg}\n`,
					);
					break;
				}
				case 'message_end': {
					flushOutput();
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
							process.stderr.write(`✗ ${redact(msg.errorMessage)}\n`);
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
		flushOutput();
		await sync.flush();
		if (interrupted) process.exitCode = 130;
	}
}

export async function runAgent(
	vm: VM,
	settings: StartConfig,
	files: readonly HomeFile[],
	runId: string,
	isPaused?: () => boolean,
) {
	const redact = (text: string) => text.replaceAll(settings.key, '[redacted]');
	await seedHome(vm, settings, files);

	mkdirSync('.alice/runs', { recursive: true, mode: 0o700 });
	const sessionPath = `.alice/runs/${runId}.jsonl`;
	console.log('Pi session:', sessionPath);
	if (!settings.interactive && settings.prompt) console.log(settings.prompt);

	const sync = createSessionSync(vm, sessionPath, redact);
	return settings.interactive
		? runInteractive(vm, settings, sessionPath, sync, isPaused)
		: runHeadless(vm, settings, sessionPath, sync, redact);
}
