import { styleText } from 'node:util';
import { intro, isCI, isTTY, log, outro, taskLog } from '@clack/prompts';

export interface PendingTask {
	succeed(message: string): void;
	fail(message: string): void;
}

export interface StreamPrinter {
	intro(title: string): void;
	outro(message: string): void;
	thinkingDelta(delta: string): void;
	thinkingEnd(): void;
	textDelta(delta: string): void;
	textEnd(): void;
	toolPending(name: string): void;
	toolStart(name: string, detail?: string): void;
	toolEnd(name: string, ok: boolean, detail?: string): void;
	task(title: string): PendingTask;
	status(line: string): void;
	warn(line: string): void;
	error(line: string): void;
	flush(): void;
}

type TaskLogHandle = ReturnType<typeof taskLog>;

function formatChars(count: number): string {
	return count >= 1000
		? `${(count / 1000).toFixed(1)}k chars`
		: `${count} chars`;
}

function formatSeconds(ms: number): string {
	const secs = ms / 1000;
	return secs >= 60
		? `${Math.floor(secs / 60)}m ${Math.round(secs % 60)}s`
		: `${secs.toFixed(1)}s`;
}

// Strip ANSI/control chars (except newline) so taskLog's line-count math stays exact.
function sanitizeForTaskLog(text: string): string {
	let out = '';
	for (let i = 0; i < text.length; i += 1) {
		const code = text.charCodeAt(i);
		if (code === 0x0d) continue;
		if (code === 0x09) {
			out += '  ';
			continue;
		}
		if (code === 0x0a || code >= 0x20) {
			out += text[i];
		}
	}
	return out;
}

function getWrapWidth(stderr: NodeJS.WriteStream): number {
	return Math.max(
		24,
		('columns' in stderr && stderr.columns ? stderr.columns : 80) - 8,
	);
}

function wrapIncremental(
	raw: string,
	colRef: { col: number },
	maxWidth: number,
): string {
	const clean = sanitizeForTaskLog(raw);
	let out = '';
	for (const ch of clean) {
		if (ch === '\n') {
			out += '\n';
			colRef.col = 0;
			continue;
		}
		if (colRef.col >= maxWidth) {
			out += '\n';
			colRef.col = 0;
		}
		out += ch;
		colRef.col += 1;
	}
	return out;
}

function createBufferedTaskChannel(
	stderr: NodeJS.WriteStream,
	createLog: () => TaskLogHandle,
) {
	let handle: TaskLogHandle | null = null;
	let col = 0;
	let buffer = '';
	let timer: ReturnType<typeof setTimeout> | null = null;

	function flushBuffer() {
		if (timer) {
			clearTimeout(timer);
			timer = null;
		}
		if (!handle || !buffer) return;
		const ref = { col };
		const wrapped = wrapIncremental(buffer, ref, getWrapWidth(stderr));
		col = ref.col;
		buffer = '';
		if (wrapped) handle.message(wrapped, { raw: true });
	}

	return {
		isOpen: () => handle !== null,
		append(chunk: string) {
			if (!handle) {
				handle = createLog();
				col = 0;
			}
			buffer += chunk;
			if (!timer) timer = setTimeout(flushBuffer, 50);
		},
		close(onClose: (h: TaskLogHandle) => void) {
			if (!handle) return;
			flushBuffer();
			const current = handle;
			handle = null;
			col = 0;
			onClose(current);
		},
	};
}

function createToolTracker(deps: {
	stderr: NodeJS.WriteStream;
	interactive: boolean;
	logOpts: { output: NodeJS.WriteStream };
	redact: (text: string) => string;
	dim: (text: string) => string;
	cyan: (text: string) => string;
}) {
	const { stderr, interactive, logOpts, redact, dim, cyan } = deps;
	let activeTool: {
		name: string;
		detail?: string;
		log: TaskLogHandle;
	} | null = null;

	function close() {
		if (!activeTool) return;
		const { name, detail, log: handle } = activeTool;
		activeTool = null;
		const label = detail ? `${cyan(name)} ${dim(redact(detail))}` : cyan(name);
		handle.success(label);
	}

	return {
		close,
		pending(name: string) {
			close();
			if (interactive) {
				activeTool = {
					name,
					log: taskLog({
						title: `${cyan(name)} ${dim('writing arguments…')}`,
						limit: 1,
						spacing: 0,
						output: stderr,
					}),
				};
			} else {
				stderr.write(`⋯ ${name}\n`);
			}
		},
		start(name: string, detail?: string) {
			const safeDetail = detail ? redact(detail) : undefined;
			if (interactive) {
				if (activeTool && activeTool.name === name && !activeTool.detail) {
					activeTool.detail = safeDetail;
					if (safeDetail) {
						activeTool.log.message(
							sanitizeForTaskLog(safeDetail).slice(0, getWrapWidth(stderr)),
						);
					}
					return;
				}
				close();
				activeTool = {
					name,
					detail: safeDetail,
					log: taskLog({
						title: safeDetail ? `${cyan(name)} ${dim(safeDetail)}` : cyan(name),
						limit: 1,
						spacing: 0,
						output: stderr,
					}),
				};
				return;
			}
			stderr.write(safeDetail ? `▸ ${name}: ${safeDetail}\n` : `▸ ${name}\n`);
		},
		end(name: string, ok: boolean, detail?: string) {
			const safeDetail = detail ? redact(detail) : undefined;
			if (interactive) {
				if (activeTool && activeTool.name === name) {
					const { detail: startDetail, log: handle } = activeTool;
					activeTool = null;
					const parts = [cyan(name)];
					if (startDetail) parts.push(dim(startDetail));
					if (safeDetail) parts.push(dim(safeDetail));
					const label = parts.join(' ');
					if (ok) handle.success(label);
					else handle.error(label, { showLog: false });
					return;
				}
				const label = safeDetail
					? `${cyan(name)} ${dim(safeDetail)}`
					: cyan(name);
				if (ok) log.success(label, logOpts);
				else log.error(label, logOpts);
				return;
			}
			const suffix = safeDetail ? ` ${safeDetail}` : '';
			stderr.write(`${ok ? '✓' : '✗'} ${name}${suffix}\n`);
		},
	};
}

export function createStreamPrinter(
	redact: (text: string) => string,
	options?: { textMode?: 'stdout' | 'clack'; thinkingLines?: number },
): StreamPrinter {
	const stderr = process.stderr;
	const interactive = !isCI() && isTTY(stderr);
	const textMode = options?.textMode ?? 'stdout';
	const thinkingLines = options?.thinkingLines ?? 5;
	const logOpts = { output: stderr };

	const dim = (text: string) => (interactive ? styleText('dim', text) : text);
	const cyan = (text: string) => (interactive ? styleText('cyan', text) : text);

	let thinkingChars = 0;
	let thinkingStartedAt = 0;
	let plainThinkingOpen = false;
	let stdoutTextOpen = false;
	let stdoutTextEndedWithNewline = true;

	const thinkingChannel = createBufferedTaskChannel(stderr, () => {
		thinkingChars = 0;
		thinkingStartedAt = performance.now();
		return taskLog({
			title: dim('Thinking…'),
			limit: thinkingLines,
			spacing: 0,
			output: stderr,
		});
	});

	const textChannel = createBufferedTaskChannel(stderr, () =>
		taskLog({
			title: dim('Response'),
			limit: 8,
			retainLog: true,
			spacing: 0,
			output: stderr,
		}),
	);

	const tools = createToolTracker({
		stderr,
		interactive,
		logOpts,
		redact,
		dim,
		cyan,
	});

	const thinkingEnd = () => {
		if (interactive) {
			thinkingChannel.close((handle) => {
				const elapsed = performance.now() - thinkingStartedAt;
				const summary = dim(
					`Thought (${formatChars(thinkingChars)} · ${formatSeconds(elapsed)})`,
				);
				thinkingChars = 0;
				handle.success(summary);
			});
			return;
		}
		if (!plainThinkingOpen) return;
		stderr.write('\n');
		plainThinkingOpen = false;
	};

	const textEnd = () => {
		if (textMode === 'clack' && interactive) {
			textChannel.close((handle) => {
				handle.success(dim('Response'), { showLog: true });
			});
			return;
		}
		if (!stdoutTextOpen) return;
		const stream = textMode === 'clack' ? stderr : process.stdout;
		if (!stdoutTextEndedWithNewline) stream.write('\n');
		stdoutTextOpen = false;
		stdoutTextEndedWithNewline = true;
	};

	const flush = () => {
		thinkingEnd();
		textEnd();
		tools.close();
	};

	return {
		intro(title) {
			flush();
			const safe = redact(title);
			if (interactive) intro(cyan(safe), logOpts);
			else stderr.write(`${safe}\n`);
		},
		outro(message) {
			flush();
			const safe = redact(message);
			if (interactive) outro(safe, logOpts);
			else stderr.write(`${safe}\n`);
		},
		thinkingDelta(delta) {
			if (!delta) return;
			textEnd();
			tools.close();
			const safe = redact(delta);
			if (interactive) {
				thinkingChars += safe.length;
				thinkingChannel.append(safe);
				return;
			}
			if (!plainThinkingOpen) {
				stderr.write('[thinking] ');
				plainThinkingOpen = true;
			}
			stderr.write(safe);
		},
		thinkingEnd,
		textDelta(delta) {
			if (!delta) return;
			thinkingEnd();
			tools.close();
			const safe = redact(delta);
			if (textMode === 'clack' && interactive) {
				textChannel.append(safe);
				return;
			}
			const stream = textMode === 'clack' ? stderr : process.stdout;
			stdoutTextOpen = true;
			stdoutTextEndedWithNewline = safe.endsWith('\n');
			stream.write(safe);
		},
		textEnd,
		toolPending(name) {
			thinkingEnd();
			textEnd();
			tools.pending(name);
		},
		toolStart(name, detail) {
			thinkingEnd();
			textEnd();
			tools.start(name, detail);
		},
		toolEnd(name, ok, detail) {
			thinkingEnd();
			textEnd();
			tools.end(name, ok, detail);
		},
		task(title) {
			flush();
			const safeTitle = redact(title);
			if (interactive) {
				const handle = taskLog({
					title: safeTitle,
					limit: 1,
					spacing: 0,
					output: stderr,
				});
				return {
					succeed: (message) => handle.success(redact(message)),
					fail: (message) => handle.error(redact(message), { showLog: false }),
				};
			}
			stderr.write(`${safeTitle}\n`);
			return {
				succeed: (message) => stderr.write(`✓ ${redact(message)}\n`),
				fail: (message) => stderr.write(`✗ ${redact(message)}\n`),
			};
		},
		status(line) {
			flush();
			const safe = redact(line);
			if (interactive) log.info(safe, logOpts);
			else stderr.write(`${safe}\n`);
		},
		warn(line) {
			flush();
			const safe = redact(line);
			if (interactive) log.warn(safe, logOpts);
			else stderr.write(`! ${safe}\n`);
		},
		error(line) {
			flush();
			const safe = redact(line);
			if (interactive) log.error(safe, logOpts);
			else stderr.write(`✗ ${safe}\n`);
		},
		flush,
	};
}
