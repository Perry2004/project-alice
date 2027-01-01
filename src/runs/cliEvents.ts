import type { PiJsonEvent } from '../agent.ts';
import type { TurnTiming } from '../world/schema.ts';

export interface CliTurnHooks {
	monitor: { elapsed(): number; pausedMs(): number };
	setActiveTurnIndex: (index: number | undefined) => void;
	recordTurnTiming: (timing: TurnTiming) => void;
	initialTurnIndex: number;
}

export interface CliStreamPrinter {
	thinkingDelta(delta: string): void;
	thinkingEnd(): void;
	textDelta(delta: string): void;
	textEnd(): void;
	toolStart(name: string, detail?: string): void;
	toolEnd(name: string, ok: boolean, detail?: string): void;
	status(text: string): void;
	error(text: string): void;
	flush(): void;
}

export function createCliTurnTracker(hooks?: CliTurnHooks) {
	let turnCounter = hooks?.initialTurnIndex ?? 0;
	let activeTurnStart:
		| { turnIndex: number; wallMs: number; guestMs: number; pausedMs: number }
		| undefined;

	const finishTurn = () => {
		hooks?.setActiveTurnIndex(undefined);
		if (!activeTurnStart || !hooks) return;
		const start = activeTurnStart;
		activeTurnStart = undefined;
		hooks.recordTurnTiming({
			turnIndex: start.turnIndex,
			guestMs: Math.max(0, Math.round(hooks.monitor.elapsed() - start.guestMs)),
			realMs: Math.max(0, Math.round(performance.now() - start.wallMs)),
			pausedMs: Math.max(
				0,
				Math.round(hooks.monitor.pausedMs() - start.pausedMs),
			),
		});
	};

	const startTurn = () => {
		finishTurn();
		if (!hooks) return;
		turnCounter += 1;
		hooks.setActiveTurnIndex(turnCounter);
		activeTurnStart = {
			turnIndex: turnCounter,
			wallMs: performance.now(),
			guestMs: hooks.monitor.elapsed(),
			pausedMs: hooks.monitor.pausedMs(),
		};
	};

	return { startTurn, finishTurn };
}

export function handleCliPiEvent(
	event: PiJsonEvent,
	ctx: {
		printer: CliStreamPrinter;
		redact: (text: string) => string;
		summarizeToolArgs: (
			name: string,
			args?: {
				command?: unknown;
				path?: unknown;
				query?: unknown;
				domain?: unknown;
			},
		) => string;
		triggerSync: () => void;
		startTurn: () => void;
		finishTurn: () => void;
		state: { streamedTextInMessage: boolean; answer: string };
	},
): void {
	const { printer, redact, summarizeToolArgs, state } = ctx;
	switch (event.type) {
		case 'session':
			ctx.triggerSync();
			break;
		case 'turn_start':
			ctx.startTurn();
			break;
		case 'turn_end':
			ctx.finishTurn();
			break;
		case 'agent_end':
		case 'agent_settled':
			ctx.finishTurn();
			ctx.triggerSync();
			break;
		case 'message_start':
			state.streamedTextInMessage = false;
			break;
		case 'message_update': {
			const sub = event.assistantMessageEvent;
			if (sub?.type === 'thinking_delta' && typeof sub.delta === 'string') {
				printer.thinkingDelta(sub.delta);
			} else if (sub?.type === 'thinking_end') {
				printer.thinkingEnd();
			} else if (sub?.type === 'text_delta' && typeof sub.delta === 'string') {
				state.streamedTextInMessage = true;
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
			ctx.triggerSync();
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
						state.answer += turnText;
						if (!state.streamedTextInMessage) {
							process.stdout.write(
								`${redact(turnText)}${turnText.endsWith('\n') ? '' : '\n'}`,
							);
						}
					}
				} else if (msg.stopReason === 'error' && msg.errorMessage) {
					printer.error(msg.errorMessage);
				}
			}
			ctx.triggerSync();
			break;
		}
	}
}
