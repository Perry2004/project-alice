import type {
	ActiveRunState,
	DecisionAction,
	DecisionSource,
	LiveTurnBlock,
	LiveTurnSnapshot,
	LiveWorldEvent,
	WorldActivityStage,
} from '@alice/shared';
import { useEffect, useState } from 'react';

export const EMPTY_LIVE_TURN: LiveTurnSnapshot = {
	userPrompt: null,
	thinking: '',
	text: '',
	tools: [],
	worldEvents: [],
	blocks: [],
	retry: null,
};

type RawWorldActivityEvent =
	| {
			phase: 'stage';
			id: string;
			method: string;
			url: string;
			stage: WorldActivityStage;
			toolCallId?: string;
	  }
	| {
			phase: 'done';
			id: string;
			at: string;
			method: string;
			url: string;
			action: DecisionAction;
			source: DecisionSource;
			durationMs: number;
			reason?: string;
			toolCallId?: string;
	  };

function appendTextBlock(
	blocks: LiveTurnBlock[],
	type: 'thinking' | 'text',
	delta: string,
): LiveTurnBlock[] {
	const last = blocks[blocks.length - 1];
	if (last && last.type === type) {
		return [...blocks.slice(0, -1), { ...last, text: last.text + delta }];
	}
	return [...blocks, { type, id: `${type}-${blocks.length}`, text: delta }];
}

function reduceWorldEvent(
	prev: LiveTurnSnapshot,
	event: RawWorldActivityEvent,
): LiveTurnSnapshot {
	const existingIdx = prev.worldEvents.findIndex((e) => e.id === event.id);
	const existing = existingIdx >= 0 ? prev.worldEvents[existingIdx] : undefined;
	const toolCallId =
		existing !== undefined ? existing.toolCallId : event.toolCallId;
	const nextItem: LiveWorldEvent =
		event.phase === 'stage'
			? {
					id: event.id,
					method: event.method,
					url: event.url,
					status: 'running',
					stage: event.stage,
					toolCallId,
				}
			: {
					id: event.id,
					method: event.method,
					url: event.url,
					status: 'done',
					action: event.action,
					source: event.source,
					durationMs: event.durationMs,
					reason: event.reason,
					at: event.at,
					toolCallId,
				};
	const worldEvents =
		existingIdx >= 0
			? prev.worldEvents.map((item, i) =>
					i === existingIdx ? { ...item, ...nextItem } : item,
				)
			: [...prev.worldEvents, nextItem];
	const blocks =
		existingIdx < 0 && !toolCallId
			? [
					...prev.blocks,
					{
						type: 'world' as const,
						id: `world-${event.id}`,
						worldId: event.id,
					},
				]
			: prev.blocks;
	return { ...prev, worldEvents, blocks };
}

function summarizeToolArgs(
	name: string,
	args: Record<string, unknown> | undefined,
): string {
	if (!args) return '';
	if (name === 'web_search') {
		const query =
			typeof args.query === 'string'
				? args.query.replace(/\s+/g, ' ').trim()
				: '';
		const domain =
			typeof args.domain === 'string'
				? args.domain.replace(/\s+/g, ' ').trim()
				: '';
		const combined = query
			? domain
				? `${query} (site:${domain})`
				: query
			: domain
				? `site:${domain}`
				: '';
		return combined.slice(0, 80);
	}
	if (name === 'bash' && typeof args.command === 'string') {
		return args.command.replace(/\s+/g, ' ').slice(0, 80);
	}
	for (const key of ['path', 'file_path', 'url', 'query']) {
		const val = args[key];
		if (typeof val === 'string' && val.trim()) {
			return val.slice(0, 80);
		}
	}
	return '';
}

function reducePiEvent(
	prev: LiveTurnSnapshot,
	event: Record<string, unknown>,
): LiveTurnSnapshot {
	switch (event.type) {
		case 'turn_start':
			return prev.retry ? { ...prev, retry: null } : prev;
		case 'auto_retry_start': {
			return {
				...prev,
				retry: {
					attempt: typeof event.attempt === 'number' ? event.attempt : 1,
					maxAttempts:
						typeof event.maxAttempts === 'number'
							? event.maxAttempts
							: undefined,
					delayMs:
						typeof event.delayMs === 'number' ? event.delayMs : undefined,
					errorMessage:
						typeof event.errorMessage === 'string'
							? event.errorMessage
							: undefined,
				},
			};
		}
		case 'message_update': {
			const ae = event.assistantMessageEvent as
				| { type?: string; delta?: string }
				| undefined;
			if (ae?.type === 'thinking_delta' && typeof ae.delta === 'string') {
				return {
					...prev,
					retry: null,
					thinking: prev.thinking + ae.delta,
					blocks: appendTextBlock(prev.blocks, 'thinking', ae.delta),
				};
			}
			if (ae?.type === 'text_delta' && typeof ae.delta === 'string') {
				return {
					...prev,
					retry: null,
					text: prev.text + ae.delta,
					blocks: appendTextBlock(prev.blocks, 'text', ae.delta),
				};
			}
			return prev;
		}
		case 'tool_execution_start': {
			const id = String(event.toolCallId ?? Date.now());
			const name = String(event.toolName ?? 'tool');
			const args =
				typeof event.args === 'object' && event.args !== null
					? (event.args as Record<string, unknown>)
					: undefined;
			return {
				...prev,
				tools: [
					...prev.tools,
					{
						id,
						name,
						summary: summarizeToolArgs(name, args),
						args,
						status: 'running',
					},
				],
				blocks: [
					...prev.blocks,
					{ type: 'tool', id: `tool-${id}`, toolId: id },
				],
			};
		}
		case 'response': {
			if (event.command === 'prompt' && event.success === false) {
				return EMPTY_LIVE_TURN;
			}
			return prev;
		}
		case 'tool_execution_end': {
			const id = String(event.toolCallId ?? '');
			const isError = Boolean(event.isError);
			const durationMs =
				typeof event.durationMs === 'number' ? event.durationMs : undefined;
			return {
				...prev,
				tools: prev.tools.map((t) =>
					t.id === id
						? {
								...t,
								status: isError ? 'error' : 'done',
								durationMs,
								result: event.result,
							}
						: t,
				),
			};
		}
		default:
			return prev;
	}
}

export function useRunStream(params: {
	runId: string;
	activeRun: ActiveRunState | null;
	timelineLength: number;
	onRunUpdated: () => void;
}) {
	const { runId, activeRun, timelineLength, onRunUpdated } = params;
	const isLiveRun =
		activeRun !== null &&
		activeRun.runId === runId &&
		activeRun.status !== 'ended';

	const [liveState, setLiveState] = useState<ActiveRunState | null>(
		isLiveRun ? activeRun : null,
	);
	const [liveTurn, setLiveTurn] = useState<LiveTurnSnapshot>(EMPTY_LIVE_TURN);
	const [streamError, setStreamError] = useState<string | null>(null);

	useEffect(() => {
		if (!isLiveRun || !activeRun) {
			setLiveState(null);
			setLiveTurn(EMPTY_LIVE_TURN);
			setStreamError(null);
			return;
		}
		setLiveState((prev) =>
			!prev ||
			prev.runId !== activeRun.runId ||
			activeRun.lastActivityAt >= prev.lastActivityAt
				? activeRun
				: prev,
		);
	}, [isLiveRun, activeRun]);

	useEffect(() => {
		if (!isLiveRun) return;
		const es = new EventSource(`/api/runs/${encodeURIComponent(runId)}/stream`);

		const onSnapshot = (e: MessageEvent) => {
			try {
				const data = JSON.parse(e.data) as {
					state: ActiveRunState;
					liveTurn: LiveTurnSnapshot;
				};
				setLiveState(data.state);
				setLiveTurn(
					data.liveTurn
						? {
								...EMPTY_LIVE_TURN,
								...data.liveTurn,
								worldEvents: data.liveTurn.worldEvents ?? [],
								blocks: data.liveTurn.blocks ?? [],
							}
						: EMPTY_LIVE_TURN,
				);
			} catch {
				// ignore malformed frame
			}
		};
		const onState = (e: MessageEvent) => {
			try {
				const data = JSON.parse(e.data) as { state: ActiveRunState };
				if (data.state.status === 'ended') {
					setLiveState(null);
					setLiveTurn(EMPTY_LIVE_TURN);
					onRunUpdated();
				} else {
					setLiveState(data.state);
				}
				if (data.state.error) setStreamError(data.state.error);
			} catch {
				// ignore malformed frame
			}
		};
		const onUserPrompt = (e: MessageEvent) => {
			try {
				const data = JSON.parse(e.data) as { text: string };
				setLiveTurn({ ...EMPTY_LIVE_TURN, userPrompt: data.text });
			} catch {
				// ignore malformed frame
			}
		};
		const onPi = (e: MessageEvent) => {
			try {
				const { event } = JSON.parse(e.data) as {
					event: Record<string, unknown>;
				};
				setLiveTurn((prev) => reducePiEvent(prev, event));
			} catch {
				// ignore malformed frame
			}
		};
		const onWorld = (e: MessageEvent) => {
			try {
				const { event } = JSON.parse(e.data) as {
					event: RawWorldActivityEvent;
				};
				setLiveTurn((prev) => reduceWorldEvent(prev, event));
				if (
					event.phase === 'done' &&
					event.source !== 'cache' &&
					event.source !== 'static' &&
					event.action !== 'unreachable'
				) {
					onRunUpdated();
				}
			} catch {
				// ignore malformed frame
			}
		};
		const onSync = () => onRunUpdated();
		const onEnded = () => {
			setLiveState(null);
			setLiveTurn(EMPTY_LIVE_TURN);
			onRunUpdated();
			es.close();
		};
		const onErrorEvent = (e: MessageEvent) => {
			try {
				const data = JSON.parse(e.data) as { message?: string };
				if (data.message) setStreamError(data.message);
			} catch {
				// ignore malformed frame
			}
		};

		es.addEventListener('snapshot', onSnapshot);
		es.addEventListener('state', onState);
		es.addEventListener('user_prompt', onUserPrompt);
		es.addEventListener('pi', onPi);
		es.addEventListener('world', onWorld);
		es.addEventListener('sync', onSync);
		es.addEventListener('ended', onEnded);
		es.addEventListener('error', onErrorEvent);

		return () => {
			es.close();
		};
	}, [isLiveRun, runId, onRunUpdated]);

	// Clear buffered live turn once persisted trace catches up and session is idle
	useEffect(() => {
		if (liveState?.status === 'idle' && timelineLength > 0) {
			setLiveTurn(EMPTY_LIVE_TURN);
		}
	}, [timelineLength, liveState?.status]);

	const clearLive = () => {
		setLiveState(null);
		setLiveTurn(EMPTY_LIVE_TURN);
	};

	const hasLiveContent =
		liveTurn.userPrompt !== null ||
		liveTurn.thinking.length > 0 ||
		liveTurn.text.length > 0 ||
		liveTurn.tools.length > 0 ||
		liveTurn.worldEvents.length > 0 ||
		Boolean(liveTurn.retry);

	return {
		isLiveRun,
		liveState,
		setLiveState,
		liveTurn,
		hasLiveContent,
		streamError,
		setStreamError,
		clearLive,
	};
}
