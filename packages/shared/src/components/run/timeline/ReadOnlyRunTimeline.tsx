import { FastForward } from 'lucide-react';
import { memo, useMemo } from 'react';
import type {
	DecisionRecord,
	ImageAttachment,
	RunTrace,
	TraceEvent,
	Turn,
} from '../../../lib/types.ts';
import { formatDeltaDuration, formatUtcTimestamp } from '../../../lib/utils.ts';
import { Badge } from '../../ui/badge.tsx';
import { Separator } from '../../ui/separator.tsx';
import { ImageThumbnails } from '../blocks/ImageThumbnails.tsx';
import { RetryTurnsRow } from '../blocks/RetryTurnsRow.tsx';
import { TurnDivider, UserPrompt } from './Prompt.tsx';
import { TurnSection } from './TurnSection.tsx';

type WorldPage = NonNullable<RunTrace['worldState']>['pages'][number];
type GroupedEntry = TraceEvent | { kind: 'retries'; id: string; turns: Turn[] };

export interface StepLinks {
	highlightedStep: number | null;
	getStepUrl: (turnIndex: number) => string;
	onSelectStep: (turnIndex: number) => void;
}

interface ReadOnlyRunTimelineProps {
	visibleTimeline: TraceEvent[];
	hasLiveContinuation?: boolean;
	showThinking: boolean;
	showTools: boolean;
	showSystem: boolean;
	expandAll: boolean | null;
	pagesByUrl: Map<string, WorldPage>;
	turnTimingsByIndex: Map<
		number,
		{ guestMs: number; realMs: number; pausedMs: number }
	>;
	decisionsByTurnIndex: Map<number, DecisionRecord[]>;
	onZoomImage: (img: ImageAttachment) => void;
	stepLinks?: StepLinks;
}

export const ReadOnlyRunTimeline = memo(function ReadOnlyRunTimeline({
	visibleTimeline,
	hasLiveContinuation = false,
	showThinking,
	showTools,
	showSystem,
	expandAll,
	pagesByUrl,
	turnTimingsByIndex,
	decisionsByTurnIndex,
	onZoomImage,
	stepLinks,
}: ReadOnlyRunTimelineProps) {
	const groupedTimeline = useMemo(() => {
		const grouped: GroupedEntry[] = [];
		let pendingErrors: TraceEvent[] = [];

		const flushPending = (asRetries: boolean) => {
			if (pendingErrors.length === 0) return;
			if (asRetries) {
				const turns = pendingErrors.flatMap((e) =>
					e.kind === 'assistant' ? [e.turn] : [],
				);
				if (turns[0]) {
					grouped.push({
						kind: 'retries',
						id: `retries-${turns[0].id}`,
						turns,
					});
				}
			} else {
				grouped.push(...pendingErrors);
			}
			pendingErrors = [];
		};

		for (const entry of visibleTimeline) {
			if (entry.kind === 'user' || entry.kind === 'time_jump') {
				flushPending(false);
				grouped.push(entry);
				continue;
			}
			const isEmptyError =
				entry.turn.stopReason === 'error' &&
				entry.turn.blocks.length === 0 &&
				(decisionsByTurnIndex.get(entry.turn.index)?.length ?? 0) === 0;
			if (isEmptyError) {
				pendingErrors.push(entry);
			} else {
				flushPending(true);
				grouped.push(entry);
			}
		}
		flushPending(hasLiveContinuation);

		return grouped;
	}, [visibleTimeline, decisionsByTurnIndex, hasLiveContinuation]);

	return (
		<>
			{groupedTimeline.map((item, itemIdx) => {
				if (item.kind === 'retries') {
					return (
						<div key={item.id}>
							<RetryTurnsRow turns={item.turns} forceExpanded={expandAll} />
						</div>
					);
				}
				if (item.kind === 'time_jump') {
					const { jump } = item;
					return (
						<div key={jump.id} className="py-2 space-y-2">
							<div className="flex items-center gap-3">
								<Separator className="flex-1" />
								<Badge
									variant="secondary"
									className="gap-1.5 px-2.5 py-1 font-mono text-xs font-medium"
								>
									<FastForward
										className="size-3.5 text-wonderland-gold"
										strokeWidth={1.75}
									/>
									<span>{formatDeltaDuration(jump.deltaMs)}</span>
									<span className="text-muted-foreground">→</span>
									<span>{formatUtcTimestamp(jump.to)}</span>
								</Badge>
								<Separator className="flex-1" />
							</div>
							{jump.note && (
								<div className="mx-auto max-w-xl rounded-md border bg-muted/40 px-3 py-2 text-center text-xs text-muted-foreground">
									<span className="font-medium text-foreground/80">
										World note:
									</span>{' '}
									{jump.note}
								</div>
							)}
						</div>
					);
				}
				if (item.kind === 'user') {
					const { message } = item;
					return (
						<section key={message.id} className="space-y-3">
							{itemIdx > 0 && <TurnDivider />}
							<UserPrompt
								index={message.index}
								timestamp={message.timestamp}
								text={message.text}
							>
								<ImageThumbnails images={message.images} onZoom={onZoomImage} />
							</UserPrompt>
						</section>
					);
				}

				return (
					<TurnSection
						key={item.turn.id}
						turn={item.turn}
						showDivider={itemIdx > 0}
						showThinking={showThinking}
						showTools={showTools}
						showSystem={showSystem}
						forceExpanded={expandAll}
						turnDecisions={decisionsByTurnIndex.get(item.turn.index) ?? []}
						timing={turnTimingsByIndex.get(item.turn.index)}
						pagesByUrl={pagesByUrl}
						onZoomImage={onZoomImage}
						anchorId={stepLinks ? `step-${item.turn.index}` : undefined}
						highlighted={stepLinks?.highlightedStep === item.turn.index}
						showAnchorLink={Boolean(stepLinks)}
						getStepUrl={stepLinks?.getStepUrl}
						onSelectStep={stepLinks?.onSelectStep}
					/>
				);
			})}
		</>
	);
});
