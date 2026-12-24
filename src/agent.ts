import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import type { VM } from '@earendil-works/gondolin';
import type { StartConfig } from './config.ts';
import type { HomeFile } from './world/schema.ts';

const runScript = readFileSync(
	new URL('./vm/scripts/run.sh', import.meta.url),
	'utf8',
);

interface PiJsonEvent {
	type?: string;
	assistantMessageEvent?: {
		type?: string;
		delta?: string;
	};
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

function summarizeToolArgs(
	toolName: string,
	args?: { command?: unknown; path?: unknown },
): string {
	if (!args) return '';
	const raw =
		toolName === 'bash'
			? args.command
			: toolName === 'read' || toolName === 'write' || toolName === 'edit'
				? args.path
				: undefined;
	if (typeof raw !== 'string') return '';
	const singleLine = raw.replace(/\s+/g, ' ').trim();
	return singleLine.length > 120
		? `${singleLine.slice(0, 117)}...`
		: singleLine;
}

async function* readLfLines(
	stream: AsyncIterable<Buffer | string>,
): AsyncIterable<string> {
	const decoder = new StringDecoder('utf8');
	let pending = '';
	for await (const chunk of stream) {
		pending += typeof chunk === 'string' ? chunk : decoder.write(chunk);
		let idx = pending.indexOf('\n');
		while (idx !== -1) {
			const line = pending.slice(0, idx);
			pending = pending.slice(idx + 1);
			yield line.endsWith('\r') ? line.slice(0, -1) : line;
			idx = pending.indexOf('\n');
		}
	}
	pending += decoder.end();
	if (pending.length > 0) {
		yield pending.endsWith('\r') ? pending.slice(0, -1) : pending;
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

	let latestAsOf: number | undefined;
	for (const { name, text, asOf } of files) {
		const ts = Date.parse(asOf);
		if (Number.isFinite(ts) && (latestAsOf === undefined || ts > latestAsOf)) {
			latestAsOf = ts;
		}
		const copy = await vm.exec(
			[
				'su',
				'-',
				'alice',
				'-c',
				'cat > "$1" && touch -d "$2" "$1"',
				'seed',
				name,
				new Date(asOf).toISOString().slice(0, 19).replace('T', ' '),
			],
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
	const homePrep = await vm.exec(
		[
			'su',
			'-',
			'alice',
			'-c',
			latestAsOf !== undefined
				? 'umask 077 && mkdir -p "$HOME/.pi/agent" "$HOME/.pi/sessions" && cat > "$HOME/.pi/agent/models.json" && touch -d "$1" "$HOME"'
				: 'umask 077 && mkdir -p "$HOME/.pi/agent" "$HOME/.pi/sessions" && cat > "$HOME/.pi/agent/models.json"',
			'home-prep',
			...(latestAsOf !== undefined
				? [new Date(latestAsOf).toISOString().slice(0, 19).replace('T', ' ')]
				: []),
		],
		{ stdin: JSON.stringify(models) },
	);
	if (!homePrep.ok) throw Error('Home directory preparation failed');

	mkdirSync('.alice/runs', { recursive: true, mode: 0o700 });
	const sessionPath = `.alice/runs/${runId}.jsonl`;
	console.log('Pi session:', sessionPath);
	if (!settings.interactive && settings.prompt) {
		console.log(settings.prompt);
	}

	let syncedBytes = 0;
	let syncRunning: Promise<void> | undefined;
	let syncQueued = false;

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
		const chunk = buf.subarray(0, end);
		syncedBytes += chunk.length;
		let safe = redact(chunk.toString('utf8'));
		if (flushAll && !safe.endsWith('\n')) safe += '\n';
		appendFileSync(sessionPath, safe, { mode: 0o600 });
	}

	function triggerSync(): void {
		if (syncRunning) {
			syncQueued = true;
			return;
		}
		syncRunning = (async () => {
			try {
				do {
					syncQueued = false;
					await syncOnce(false);
				} while (syncQueued);
			} catch {
				// Best-effort during live run; final flush runs in finally.
			} finally {
				syncRunning = undefined;
			}
		})();
	}

	if (settings.interactive) {
		const { TERM, COLORTERM } = process.env;
		const term = TERM || 'xterm-256color';
		const colorterm = COLORTERM || 'truecolor';
		const controller = new AbortController();
		let terminated = false;
		const onTerm = () => {
			terminated = true;
			controller.abort(new Error('Terminated by SIGTERM'));
		};
		process.once('SIGTERM', onTerm);

		const syncTimer = setInterval(() => {
			if (!isPaused?.()) triggerSync();
		}, 3_000);
		syncTimer.unref();

		const proc = vm.exec(
			[
				'su',
				'-',
				'alice',
				'-c',
				runScript,
				'pi',
				'tui',
				settings.modelAlias,
				settings.thinking,
				term,
				colorterm,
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
			if (syncRunning) await syncRunning;
			try {
				await syncOnce(true);
			} catch {
				// VM may already be shutting down.
			}
			if (terminated) {
				process.exitCode = 143;
			}
		}
	}

	const prompt = settings.prompt;
	if (!prompt) throw Error('Missing prompt for non-interactive run');

	const controller = new AbortController();
	const timeout = setTimeout(() => {
		controller.abort(new Error('Guest Pi timed out'));
	}, 240_000);
	let interrupted = false;
	const onSignal = (sig: NodeJS.Signals) => {
		interrupted = true;
		process.stderr.write(`\nInterrupted (${sig}) — flushing session trace…\n`);
		controller.abort(new Error(`Interrupted by ${sig}`));
	};
	process.once('SIGINT', onSignal);
	process.once('SIGTERM', onSignal);

	const stderrTty = Boolean(process.stderr.isTTY);
	const dim = (s: string) => (stderrTty ? `\x1b[2m${s}\x1b[0m` : s);
	let thinkingOpen = false;
	let textOpen = false;
	let textEndedWithNewline = true;
	let streamedTextInMessage = false;

	function closeThinking(): void {
		if (!thinkingOpen) return;
		process.stderr.write(stderrTty ? '\x1b[0m\n' : '\n');
		thinkingOpen = false;
	}

	function closeText(): void {
		if (!textOpen) return;
		if (!textEndedWithNewline) process.stdout.write('\n');
		textOpen = false;
		textEndedWithNewline = true;
	}

	const proc = vm.exec(
		[
			'su',
			'-',
			'alice',
			'-c',
			runScript,
			'pi',
			'json',
			settings.modelAlias,
			settings.thinking,
			prompt,
		],
		{
			signal: controller.signal,
			stderr: 'ignore',
			stdout: 'pipe',
		},
	);
	// Avoid unhandled rejection if stdout iteration aborts before awaiting proc.
	proc.catch(() => {});

	let answer = '';
	try {
		const stdout = proc.stdout;
		if (!stdout) throw Error('Guest Pi stdout pipe unavailable');

		for await (const rawLine of readLfLines(stdout)) {
			if (!rawLine) continue;
			let event: PiJsonEvent;
			try {
				event = JSON.parse(rawLine) as PiJsonEvent;
			} catch {
				continue;
			}

			switch (event.type) {
				case 'session':
					triggerSync();
					break;

				case 'message_start':
					streamedTextInMessage = false;
					break;

				case 'message_update': {
					const sub = event.assistantMessageEvent;
					if (!sub) break;
					if (sub.type === 'thinking_delta' && typeof sub.delta === 'string') {
						closeText();
						if (!thinkingOpen) {
							process.stderr.write(
								stderrTty ? '\x1b[2m[thinking] ' : '[thinking] ',
							);
							thinkingOpen = true;
						}
						process.stderr.write(redact(sub.delta));
					} else if (sub.type === 'thinking_end') {
						closeThinking();
					} else if (
						sub.type === 'text_delta' &&
						typeof sub.delta === 'string'
					) {
						closeThinking();
						const safeDelta = redact(sub.delta);
						if (!textOpen) {
							textOpen = true;
						}
						streamedTextInMessage = true;
						textEndedWithNewline = safeDelta.endsWith('\n');
						process.stdout.write(safeDelta);
					} else if (sub.type === 'text_end') {
						closeText();
					}
					break;
				}

				case 'tool_execution_start': {
					closeThinking();
					closeText();
					const name = event.toolName ?? 'tool';
					const detail = summarizeToolArgs(name, event.args);
					process.stderr.write(
						`${dim(detail ? `▸ ${name}: ${redact(detail)}` : `▸ ${name}`)}\n`,
					);
					break;
				}

				case 'tool_execution_end': {
					closeThinking();
					closeText();
					const name = event.toolName ?? 'tool';
					const ms =
						typeof event.durationMs === 'number'
							? ` (${Math.round(event.durationMs)}ms)`
							: '';
					const mark = event.isError ? '✗' : '✓';
					process.stderr.write(`${dim(`${mark} ${name}${ms}`)}\n`);
					triggerSync();
					break;
				}

				case 'auto_retry_start': {
					closeThinking();
					closeText();
					const attempt = event.attempt ?? '?';
					const max = event.maxAttempts ?? '?';
					const delay =
						typeof event.delayMs === 'number' ? ` in ${event.delayMs}ms` : '';
					const msg = event.errorMessage
						? `: ${redact(event.errorMessage)}`
						: '';
					process.stderr.write(`↻ retry ${attempt}/${max}${delay}${msg}\n`);
					break;
				}

				case 'message_end': {
					closeThinking();
					closeText();
					const msg = event.message;
					if (msg?.role === 'assistant') {
						if (msg.stopReason === 'stop' && Array.isArray(msg.content)) {
							let turnText = '';
							for (const block of msg.content) {
								if (block.type === 'text' && typeof block.text === 'string') {
									turnText += block.text;
								}
							}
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
					triggerSync();
					break;
				}

				case 'agent_end':
				case 'agent_settled':
					triggerSync();
					break;
			}
		}

		const result = await proc;
		if (!result.ok || !answer) throw Error('Guest Pi failed');
		return { sessionPath, answer };
	} catch (error) {
		if (interrupted) return { sessionPath, answer };
		throw error;
	} finally {
		clearTimeout(timeout);
		process.off('SIGINT', onSignal);
		process.off('SIGTERM', onSignal);
		closeThinking();
		closeText();
		if (syncRunning) await syncRunning;
		try {
			await syncOnce(true);
		} catch {
			// VM may already be shutting down.
		}
		if (interrupted) {
			process.exitCode = 130;
		}
	}
}
