import type { ActiveEnchantState, LiveEnchantSnapshot } from '@alice/shared';
import { useEffect, useState } from 'react';

const EMPTY_LIVE_ENCHANT: LiveEnchantSnapshot = {
	thinking: '',
	text: '',
	pendingTool: null,
};

function reduceEnchantEvent(
	prev: LiveEnchantSnapshot | null,
	event: Record<string, unknown>,
): LiveEnchantSnapshot | null {
	const base = prev ?? EMPTY_LIVE_ENCHANT;
	switch (event.type) {
		case 'thinking_delta':
			return typeof event.text === 'string'
				? { ...base, thinking: base.thinking + event.text }
				: prev;
		case 'thinking_end':
			return { ...base, thinking: '' };
		case 'text_delta':
			return typeof event.text === 'string'
				? { ...base, text: base.text + event.text }
				: prev;
		case 'text_end':
			return { ...base, text: '' };
		case 'tool_pending':
			return typeof event.toolName === 'string'
				? { ...base, pendingTool: event.toolName }
				: prev;
		case 'tool_start': {
			if (typeof event.toolName !== 'string') return prev;
			const summary =
				typeof event.summary === 'string' && event.summary
					? `${event.toolName}: ${event.summary}`
					: event.toolName;
			return { ...base, pendingTool: summary };
		}
		case 'tool_end':
			return { ...base, pendingTool: null };
		default:
			return prev;
	}
}

export function useEnchantStream(params: {
	worldName: string;
	isEnchanting: boolean;
	onActivated: () => void;
	onWorldUpdated: () => void;
}) {
	const { worldName, isEnchanting, onActivated, onWorldUpdated } = params;
	const [liveEnchant, setLiveEnchant] = useState<LiveEnchantSnapshot | null>(
		null,
	);
	const [enchantError, setEnchantError] = useState<string | null>(null);

	useEffect(() => {
		setEnchantError(null);
	}, [worldName]);

	useEffect(() => {
		if (!isEnchanting) {
			setLiveEnchant(null);
			return;
		}
		setEnchantError(null);
		onActivated();
		const es = new EventSource(
			`/api/worlds/${encodeURIComponent(worldName)}/enchant/stream`,
		);

		const onSnapshot = (e: MessageEvent) => {
			try {
				const data = JSON.parse(e.data) as { live?: LiveEnchantSnapshot };
				setLiveEnchant(data.live ?? EMPTY_LIVE_ENCHANT);
			} catch {
				// ignore malformed frame
			}
		};
		const onEvent = (e: MessageEvent) => {
			try {
				const { event } = JSON.parse(e.data) as {
					event: Record<string, unknown>;
				};
				if (event.type === 'trace') {
					onWorldUpdated();
					return;
				}
				setLiveEnchant((prev) => reduceEnchantEvent(prev, event));
			} catch {
				// ignore malformed frame
			}
		};
		const onDone = (e: MessageEvent) => {
			try {
				const data = JSON.parse(e.data) as {
					state?: ActiveEnchantState | null;
				};
				if (data.state?.status === 'error' && data.state.error) {
					setEnchantError(data.state.error);
				}
			} catch {
				// ignore malformed frame
			}
			setLiveEnchant(null);
			onWorldUpdated();
			es.close();
		};

		es.addEventListener('snapshot', onSnapshot);
		es.addEventListener('event', onEvent);
		es.addEventListener('done', onDone);

		return () => {
			es.close();
		};
	}, [isEnchanting, worldName, onActivated, onWorldUpdated]);

	return { liveEnchant, enchantError, setEnchantError };
}
