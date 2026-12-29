import { FastForward, Sparkles, User } from 'lucide-react';
import { useMemo } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import type {
	ActiveRunState,
	DecisionRecord,
	ImageAttachment,
	LiveTurnSnapshot,
	RunTrace,
	TraceEvent,
	Turn,
} from '@/lib/types';
import {
	formatDeltaDuration,
	formatTimeOnly,
	formatUtcTimestamp,
} from '@/lib/utils';
import { ImageThumbnails } from '../blocks/ImageThumbnails.tsx';
import { RetryTurnsRow } from '../blocks/RetryTurnsRow.tsx';
import { LiveTurnSection } from './LiveTurnSection.tsx';
import { TurnSection } from './TurnSection.tsx';

type WorldPage = NonNullable<RunTrace['worldState']>['pages'][number];
type GroupedEntry = TraceEvent | { kind: 'retries'; id: string; turns: Turn[] };

interface RunTimelineProps {
	trace: RunTrace;
	isLiveRun: boolean;
	liveState: ActiveRunState | null;
	liveTurn: LiveTurnSnapshot;
	hasLiveContent: boolean;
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
}

export function RunTimeline({
	trace,
	isLiveRun,
	liveState,
	liveTurn,
	hasLiveContent,
	showThinking,
	showTools,
	showSystem,
	expandAll,
	pagesByUrl,
	turnTimingsByIndex,
	decisionsByTurnIndex,
	onZoomImage,
}: RunTimelineProps) {
	const hasLiveContinuation =
		isLiveRun && (liveState?.status === 'running' || hasLiveContent);

	const { visibleTimeline, groupedTimeline } = useMemo(() => {
		const visible = trace.timeline.filter((item) => {
			if (item.kind === 'user' || item.kind === 'time_jump') return true;
			const hasVisibleBlocks = item.turn.blocks.some((b) => {
				if (b.type === 'thinking' && !showThinking) return false;
				if (b.type === 'tool' && !showTools) return false;
				return true;
			});
			const hasSystemEvents =
				showSystem &&
				(decisionsByTurnIndex.get(item.turn.index)?.length ?? 0) > 0;
			const failed =
				item.turn.stopReason === 'error' || item.turn.stopReason === 'aborted';
			return hasVisibleBlocks || hasSystemEvents || failed;
		});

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

		for (const entry of visible) {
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

		return { visibleTimeline: visible, groupedTimeline: grouped };
	}, [
		trace.timeline,
		showThinking,
		showTools,
		showSystem,
		decisionsByTurnIndex,
		hasLiveContinuation,
	]);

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
							{itemIdx > 0 && (
								<div className="mb-6 flex items-center gap-3">
									<Separator className="flex-1 bg-gradient-to-r from-transparent via-border to-wonderland-gold/35" />
									<span
										className="text-[10px] leading-none text-wonderland-gold/75 select-none"
										aria-hidden
									>
										✦
									</span>
									<Separator className="flex-1 bg-gradient-to-l from-transparent via-border to-wonderland-gold/35" />
								</div>
							)}
							<div className="flex flex-wrap items-center gap-2 text-xs font-mono text-muted-foreground">
								<User
									className="size-3.5 text-wonderland-indigo"
									strokeWidth={1.75}
								/>
								<span className="font-semibold text-foreground">
									User {message.index}
								</span>
								{message.timestamp && (
									<span>{formatTimeOnly(message.timestamp)}</span>
								)}
							</div>
							<Card className="border-primary/20 bg-secondary/45 dark:bg-secondary/35">
								<CardContent className="space-y-3">
									{message.text && (
										<p className="text-sm leading-relaxed whitespace-pre-wrap">
											{message.text}
										</p>
									)}
									<ImageThumbnails
										images={message.images}
										onZoom={onZoomImage}
									/>
								</CardContent>
							</Card>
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
					/>
				);
			})}

			{isLiveRun &&
				liveState?.status === 'idle' &&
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

			{isLiveRun &&
				(hasLiveContent ||
					liveState?.status === 'booting' ||
					liveState?.status === 'running') && (
					<LiveTurnSection
						liveState={liveState}
						liveTurn={liveTurn}
						hideUserPrompt={promptAlreadyPersisted}
						showDivider={
							visibleTimeline.length > 0 && !lastItemIsPersistedPrompt
						}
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
