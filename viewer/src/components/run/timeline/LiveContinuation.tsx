import type {
	ActiveRunState,
	LiveTimelineContext,
	LiveTurnSnapshot,
} from '@alice/shared';
import { Alert, AlertDescription } from '@alice/shared/components/ui/alert';
import { Sparkles } from 'lucide-react';
import { useMemo } from 'react';
import { LiveTurnSection } from './LiveTurnSection.tsx';

interface LiveContinuationProps extends LiveTimelineContext {
	liveState: ActiveRunState | null;
	liveTurn: LiveTurnSnapshot;
	hasLiveContent: boolean;
	showThinking: boolean;
	showTools: boolean;
	showSystem: boolean;
	expandAll: boolean | null;
}

export function LiveContinuation({
	visibleTimeline,
	liveState,
	liveTurn,
	hasLiveContent,
	showThinking,
	showTools,
	showSystem,
	expandAll,
	pagesByUrl,
	onZoomImage,
}: LiveContinuationProps) {
	const lastUserItem = useMemo(
		() => [...visibleTimeline].reverse().find((item) => item.kind === 'user'),
		[visibleTimeline],
	);
	const promptAlreadyPersisted =
		lastUserItem?.kind === 'user' &&
		liveTurn.userPrompt !== null &&
		lastUserItem.message.text.trim() === liveTurn.userPrompt.trim();
	const lastItemIsPersistedPrompt =
		visibleTimeline.at(-1) === lastUserItem && promptAlreadyPersisted;

	return (
		<>
			{liveState?.status === 'idle' &&
				visibleTimeline.length === 0 &&
				!hasLiveContent && (
					<Alert>
						<Sparkles
							className="size-4 text-wonderland-gold"
							strokeWidth={1.75}
						/>
						<AlertDescription>
							VM ready. Send a prompt below to start.
						</AlertDescription>
					</Alert>
				)}

			{(hasLiveContent ||
				liveState?.status === 'booting' ||
				liveState?.status === 'running') && (
				<LiveTurnSection
					liveState={liveState}
					liveTurn={liveTurn}
					hideUserPrompt={promptAlreadyPersisted}
					showDivider={visibleTimeline.length > 0 && !lastItemIsPersistedPrompt}
					showThinking={showThinking}
					showTools={showTools}
					showSystem={showSystem}
					forceExpanded={expandAll}
					onZoomImage={onZoomImage}
					pagesByUrl={pagesByUrl}
				/>
			)}
		</>
	);
}
