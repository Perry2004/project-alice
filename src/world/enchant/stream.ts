import { createStreamPrinter } from '../../stream.ts';
import type { EnchantLiveEvent } from './types.ts';

export interface EnchantPrinter {
	intro(title: string): void;
	outro(message: string): void;
	thinkingDelta(delta: string): void;
	thinkingEnd(): void;
	textDelta(delta: string): void;
	textEnd(): void;
	toolPending(name: string): void;
	toolStart(name: string, detail?: string): void;
	toolEnd(name: string, ok: boolean, detail?: string): void;
	task(title: string): {
		succeed(message: string): void;
		fail(message: string): void;
	};
	status(line: string): void;
	warn(line: string): void;
	error(line: string): void;
	flush(): void;
}

export function createEnchantPrinter(
	redact: (text: string) => string,
	emit: (event: EnchantLiveEvent) => void,
	quiet?: boolean,
): EnchantPrinter {
	const cli = quiet ? null : createStreamPrinter(redact, { textMode: 'clack' });

	return {
		intro(title) {
			cli?.intro(title);
			emit({ type: 'status', level: 'info', message: redact(title) });
		},
		outro(message) {
			cli?.outro(message);
			emit({ type: 'status', level: 'info', message: redact(message) });
		},
		thinkingDelta(delta) {
			cli?.thinkingDelta(delta);
			if (delta) emit({ type: 'thinking_delta', text: redact(delta) });
		},
		thinkingEnd() {
			cli?.thinkingEnd();
			emit({ type: 'thinking_end' });
		},
		textDelta(delta) {
			cli?.textDelta(delta);
			if (delta) emit({ type: 'text_delta', text: redact(delta) });
		},
		textEnd() {
			cli?.textEnd();
			emit({ type: 'text_end' });
		},
		toolPending(name) {
			cli?.toolPending(name);
			emit({ type: 'tool_pending', toolName: name });
		},
		toolStart(name, detail) {
			cli?.toolStart(name, detail);
			emit({
				type: 'tool_start',
				toolName: name,
				summary: detail ? redact(detail) : undefined,
			});
		},
		toolEnd(name, ok, detail) {
			cli?.toolEnd(name, ok, detail);
			emit({
				type: 'tool_end',
				toolName: name,
				ok,
				detail: detail ? redact(detail) : undefined,
			});
		},
		task(title) {
			const handle = cli?.task(title);
			emit({ type: 'status', level: 'info', message: redact(title) });
			return {
				succeed(message) {
					handle?.succeed(message);
					emit({ type: 'status', level: 'info', message: redact(message) });
				},
				fail(message) {
					handle?.fail(message);
					emit({ type: 'status', level: 'warn', message: redact(message) });
				},
			};
		},
		status(line) {
			cli?.status(line);
			emit({ type: 'status', level: 'info', message: redact(line) });
		},
		warn(line) {
			cli?.warn(line);
			emit({ type: 'status', level: 'warn', message: redact(line) });
		},
		error(line) {
			cli?.error(line);
			emit({ type: 'status', level: 'error', message: redact(line) });
		},
		flush() {
			cli?.flush();
		},
	};
}

function summarizeToolInput(toolName: string, input: unknown): string {
	if (!input || typeof input !== 'object') return '';
	const { url, host, name, id, external, section, query, verdict } = input as {
		url?: unknown;
		host?: unknown;
		name?: unknown;
		id?: unknown;
		external?: unknown;
		section?: unknown;
		query?: unknown;
		verdict?: unknown;
	};
	if (typeof url === 'string') return url;
	if (typeof host === 'string') return host;
	if (typeof name === 'string') return name;
	if (typeof id === 'string') return id;
	if (typeof external === 'string') return `external=${external}`;
	if (typeof query === 'string') return `"${query}"`;
	if (typeof section === 'string') return section;
	if (typeof verdict === 'string') return verdict;
	return toolName === 'validate_bundle' || toolName === 'inspect_draft'
		? ''
		: JSON.stringify(input).slice(0, 90);
}

function summarizeToolResult(output: unknown): {
	ok: boolean;
	detail?: string;
} {
	if (!output || typeof output !== 'object') return { ok: true };
	const {
		ok: rawOk,
		error,
		errors,
		warnings,
		totalPages,
		totalSites,
		totalHome,
		totalLore,
	} = output as {
		ok?: unknown;
		error?: unknown;
		errors?: unknown;
		warnings?: unknown;
		totalPages?: unknown;
		totalSites?: unknown;
		totalHome?: unknown;
		totalLore?: unknown;
	};
	const ok = rawOk !== false;
	if (typeof error === 'string') return { ok: false, detail: error };
	if (Array.isArray(errors)) {
		const warnCount = Array.isArray(warnings) ? warnings.length : 0;
		return {
			ok,
			detail: `(${errors.length} errors, ${warnCount} warnings)`,
		};
	}
	if (typeof totalPages === 'number') {
		return { ok, detail: `(${totalPages} pages)` };
	}
	if (typeof totalSites === 'number') {
		return { ok, detail: `(${totalSites} sites)` };
	}
	if (typeof totalHome === 'number') {
		return { ok, detail: `(${totalHome} home files)` };
	}
	if (typeof totalLore === 'number') {
		return { ok, detail: `(${totalLore} lore)` };
	}
	return { ok };
}

export async function drainEnchantStream(
	printer: EnchantPrinter,
	fullStream: AsyncIterable<{
		type: string;
		text?: string;
		toolName?: string;
		input?: unknown;
		output?: unknown;
		error?: unknown;
	}>,
	opts?: { suppressText?: boolean },
): Promise<void> {
	for await (const part of fullStream) {
		switch (part.type) {
			case 'reasoning-delta':
				if (part.text) printer.thinkingDelta(part.text);
				break;
			case 'reasoning-end':
				printer.thinkingEnd();
				break;
			case 'text-delta':
				if (!opts?.suppressText && part.text) printer.textDelta(part.text);
				break;
			case 'text-end':
				if (!opts?.suppressText) printer.textEnd();
				break;
			case 'tool-input-start':
				if (part.toolName) printer.toolPending(part.toolName);
				break;
			case 'tool-call':
				if (part.toolName) {
					printer.toolStart(
						part.toolName,
						summarizeToolInput(part.toolName, part.input) || undefined,
					);
				}
				break;
			case 'tool-result':
				if (part.toolName) {
					const { ok, detail } = summarizeToolResult(part.output);
					printer.toolEnd(part.toolName, ok, detail);
				}
				break;
			case 'tool-error':
				if (part.toolName) {
					printer.toolEnd(
						part.toolName,
						false,
						part.error instanceof Error
							? part.error.message
							: String(part.error),
					);
				}
				break;
			case 'error':
				throw part.error;
		}
	}
	printer.flush();
}
