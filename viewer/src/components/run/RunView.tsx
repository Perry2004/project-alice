import { useMutation } from '@tanstack/react-query';
import { AlertCircle, ArrowDown, Globe, Pause, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from '@/components/ui/tooltip';
import { useRunStream } from '@/hooks/use-run-stream';
import { useStickToBottom } from '@/hooks/use-stick-to-bottom';
import { abortRun, endRun, keepAliveRun, sendRunMessage } from '@/lib/api';
import { type RunTab, useUiStore } from '@/lib/store';
import type { ActiveRunState, ImageAttachment, RunTrace } from '@/lib/types';
import { cn, formatDuration } from '@/lib/utils';
import { IdleTimeoutDialog } from './dialogs/IdleTimeoutDialog.tsx';
import { RunInfoDialog } from './dialogs/RunInfoDialog.tsx';
import { RunComposer } from './RunComposer.tsx';
import { RunHeader } from './RunHeader.tsx';
import { RunTimeline } from './timeline/RunTimeline.tsx';
import { WorldPagesPanel } from './WorldPagesPanel.tsx';

interface RunViewProps {
	trace: RunTrace;
	activeRun: ActiveRunState | null;
	worldPremise?: string;
	onOpenBundle: (worldName: string) => void;
	onRunUpdated: () => void;
	onDeleteRun: (runId: string) => void;
}

function groupDecisionsByTurn(
	decisions: NonNullable<RunTrace['worldState']>['decisions'],
	turns: RunTrace['turns'],
) {
	const map = new Map<number, typeof decisions>();
	if (decisions.length === 0 || turns.length === 0) return map;

	const turnsWithTs = turns.map((turn) => ({
		index: turn.index,
		ts: turn.timestamp ? Date.parse(turn.timestamp) : Number.NaN,
	}));

	for (const d of decisions) {
		let targetIndex = d.turnIndex;
		if (targetIndex === undefined) {
			const ts = Date.parse(d.at);
			targetIndex = turnsWithTs[0]?.index ?? 1;
			if (!Number.isNaN(ts)) {
				for (const t of turnsWithTs) {
					if (!Number.isNaN(t.ts) && t.ts <= ts) {
						targetIndex = t.index;
					}
				}
			}
		}
		const bucket = map.get(targetIndex);
		if (bucket) bucket.push(d);
		else map.set(targetIndex, [d]);
	}
	return map;
}

export function RunView({
	trace,
	activeRun,
	worldPremise,
	onOpenBundle,
	onRunUpdated,
	onDeleteRun,
}: RunViewProps) {
	const activeTab = useUiStore((s) => s.runActiveTab);
	const setActiveTab = useUiStore((s) => s.setRunActiveTab);
	const showThinking = useUiStore((s) => s.runShowThinking);
	const setShowThinking = useUiStore((s) => s.setRunShowThinking);
	const showTools = useUiStore((s) => s.runShowTools);
	const setShowTools = useUiStore((s) => s.setRunShowTools);
	const showSystem = useUiStore((s) => s.runShowSystem);
	const setShowSystem = useUiStore((s) => s.setRunShowSystem);
	const expandAll = useUiStore((s) => s.runExpandAll);
	const toggleExpandAll = useUiStore((s) => s.toggleRunExpandAll);
	const stickToBottom = useUiStore((s) => s.runStickToBottom);
	const setStickToBottom = useUiStore((s) => s.setRunStickToBottom);

	const [zoomImage, setZoomImage] = useState<ImageAttachment | null>(null);
	const [infoOpen, setInfoOpen] = useState(false);
	const [premiseExpanded, setPremiseExpanded] = useState(false);
	const [draft, setDraft] = useState('');
	const [selectedWorldPageUrl, setSelectedWorldPageUrl] = useState<
		string | undefined
	>(undefined);
	const [pauseElapsedMs, setPauseElapsedMs] = useState(0);

	const {
		isLiveRun,
		liveState,
		setLiveState,
		liveTurn,
		hasLiveContent,
		streamError,
		setStreamError,
		clearLive,
	} = useRunStream({
		runId: trace.id,
		activeRun,
		timelineLength: trace.timeline.length,
		onRunUpdated,
	});

	const worldPagesCount = trace.worldState?.pages.length ?? 0;
	const worldPagesEmpty = worldPagesCount === 0;
	const effectiveTab: RunTab =
		activeTab === 'world-pages' && worldPagesEmpty ? 'trace' : activeTab;

	const { viewportRef, contentRef, showScrollToBottom, scrollToBottom } =
		useStickToBottom(isLiveRun && effectiveTab === 'trace', {
			stick: stickToBottom,
			onStickChange: setStickToBottom,
		});

	useEffect(() => {
		setPremiseExpanded(false);
		setDraft('');
	}, [trace.id]);

	useEffect(() => {
		if (!liveState?.vmPaused || !liveState.vmPausedSince) {
			setPauseElapsedMs(0);
			return;
		}
		const since = liveState.vmPausedSince;
		const update = () => setPauseElapsedMs(Math.max(0, Date.now() - since));
		update();
		const id = window.setInterval(update, 250);
		return () => window.clearInterval(id);
	}, [liveState?.vmPaused, liveState?.vmPausedSince]);

	const pagesByUrl = useMemo(() => {
		const map = new Map<
			string,
			NonNullable<RunTrace['worldState']>['pages'][number]
		>();
		for (const page of trace.worldState?.pages ?? []) {
			map.set(page.url, page);
		}
		return map;
	}, [trace.worldState?.pages]);

	const turnTimingsByIndex = useMemo(() => {
		const map = new Map<
			number,
			{ guestMs: number; realMs: number; pausedMs: number }
		>();
		for (const timing of trace.worldState?.turnTimings ?? []) {
			map.set(timing.turnIndex, timing);
		}
		return map;
	}, [trace.worldState?.turnTimings]);

	const decisionsByTurnIndex = useMemo(
		() => groupDecisionsByTurn(trace.worldState?.decisions ?? [], trace.turns),
		[trace.worldState?.decisions, trace.turns],
	);

	const sendMutation = useMutation({
		mutationFn: (msg: string) => sendRunMessage(trace.id, msg),
		onSuccess: (next) => {
			setDraft('');
			setStreamError(null);
			setLiveState(next);
			scrollToBottom();
		},
		onError: (err) => {
			setStreamError(err instanceof Error ? err.message : String(err));
		},
	});

	const abortMutation = useMutation({
		mutationFn: () => abortRun(trace.id),
	});

	const endMutation = useMutation({
		mutationFn: () => endRun(trace.id),
		onSuccess: () => {
			clearLive();
			onRunUpdated();
		},
	});

	const keepAliveMutation = useMutation({
		mutationFn: () => keepAliveRun(trace.id),
		onSuccess: (next) => {
			setLiveState(next);
		},
	});

	const handleSend = () => {
		const trimmed = draft.trim();
		if (!trimmed || liveState?.status !== 'idle' || sendMutation.isPending) {
			return;
		}
		sendMutation.mutate(trimmed);
	};

	return (
		<div className="flex h-full min-h-0 flex-col">
			<div className="relative flex-1 min-h-0">
				<ScrollArea className="h-full" viewportRef={viewportRef}>
					<div
						ref={contentRef}
						className={cn(
							'max-w-4xl mx-auto px-6 py-6 space-y-5',
							isLiveRun &&
								liveState?.vmPaused &&
								effectiveTab === 'trace' &&
								'pb-16',
						)}
					>
						{streamError && (
							<Alert variant="destructive">
								<AlertCircle className="size-4" />
								<AlertDescription>{streamError}</AlertDescription>
							</Alert>
						)}

						<RunHeader
							trace={trace}
							isLiveRun={isLiveRun}
							liveState={liveState}
							pauseElapsedMs={pauseElapsedMs}
							worldPremise={worldPremise}
							premiseExpanded={premiseExpanded}
							onTogglePremise={() => setPremiseExpanded((v) => !v)}
							onOpenBundle={onOpenBundle}
							onEndSession={() => endMutation.mutate()}
							isEndingSession={endMutation.isPending}
							onOpenInfo={() => setInfoOpen(true)}
							onDeleteRun={onDeleteRun}
						/>

						<Tabs
							value={effectiveTab}
							onValueChange={(v) => setActiveTab(v as RunTab)}
							className="gap-5"
						>
							<div className="flex flex-wrap items-center justify-between gap-2">
								<TabsList>
									<TabsTrigger value="trace">
										<Sparkles className="size-4" />
										Trace
										<Badge variant="secondary" className="font-mono">
											{trace.turns.length}
										</Badge>
									</TabsTrigger>
									{worldPagesEmpty ? (
										<Tooltip>
											<TooltipTrigger render={<span className="inline-flex" />}>
												<TabsTrigger value="world-pages" disabled>
													<Globe className="size-4" />
													World Pages
													<Badge variant="secondary" className="font-mono">
														0
													</Badge>
												</TabsTrigger>
											</TooltipTrigger>
											<TooltipContent>
												No world pages recorded for this run yet
											</TooltipContent>
										</Tooltip>
									) : (
										<TabsTrigger value="world-pages">
											<Globe className="size-4" />
											World Pages
											<Badge variant="secondary" className="font-mono">
												{worldPagesCount}
											</Badge>
										</TabsTrigger>
									)}
								</TabsList>

								{effectiveTab === 'trace' && (
									<div className="flex flex-wrap items-center gap-2">
										<div className="inline-flex flex-wrap items-center gap-x-3 gap-y-1.5 min-h-8 rounded-md border border-input bg-background px-2.5 py-1 shadow-xs">
											<Label
												className={cn(
													'flex items-center gap-1.5 text-xs font-medium cursor-pointer select-none transition-colors',
													showThinking
														? 'text-foreground'
														: 'text-muted-foreground',
												)}
											>
												<Switch
													size="sm"
													checked={showThinking}
													onCheckedChange={setShowThinking}
												/>
												Thinking
											</Label>
											<Label
												className={cn(
													'flex items-center gap-1.5 text-xs font-medium cursor-pointer select-none transition-colors',
													showTools
														? 'text-foreground'
														: 'text-muted-foreground',
												)}
											>
												<Switch
													size="sm"
													checked={showTools}
													onCheckedChange={setShowTools}
												/>
												Tools
											</Label>
											<Label
												className={cn(
													'flex items-center gap-1.5 text-xs font-medium cursor-pointer select-none transition-colors',
													showSystem
														? 'text-foreground'
														: 'text-muted-foreground',
												)}
											>
												<Switch
													size="sm"
													checked={showSystem}
													onCheckedChange={setShowSystem}
												/>
												System
											</Label>
										</div>
										<Button
											variant={expandAll === true ? 'secondary' : 'outline'}
											size="sm"
											onClick={toggleExpandAll}
										>
											{expandAll === true ? 'Collapse All' : 'Expand All'}
										</Button>
									</div>
								)}
							</div>

							<TabsContent value="trace" className="space-y-6">
								<RunTimeline
									trace={trace}
									isLiveRun={isLiveRun}
									liveState={liveState}
									liveTurn={liveTurn}
									hasLiveContent={hasLiveContent}
									showThinking={showThinking}
									showTools={showTools}
									showSystem={showSystem}
									expandAll={expandAll}
									pagesByUrl={pagesByUrl}
									turnTimingsByIndex={turnTimingsByIndex}
									decisionsByTurnIndex={decisionsByTurnIndex}
									onZoomImage={setZoomImage}
								/>
							</TabsContent>

							<TabsContent value="world-pages">
								<WorldPagesPanel
									pages={trace.worldState?.pages ?? []}
									trace={trace}
									selectedUrl={selectedWorldPageUrl}
									onSelectUrl={setSelectedWorldPageUrl}
								/>
							</TabsContent>
						</Tabs>
					</div>

					<Dialog
						open={zoomImage !== null}
						onOpenChange={(open) => {
							if (!open) setZoomImage(null);
						}}
					>
						<DialogContent className="sm:max-w-[90vw] max-h-[90vh] flex flex-col">
							<DialogHeader>
								<DialogTitle className="font-mono text-xs font-normal text-muted-foreground">
									{zoomImage?.mimeType}
								</DialogTitle>
							</DialogHeader>
							{zoomImage && (
								<div className="overflow-auto flex-1 flex items-center justify-center">
									<img
										src={zoomImage.src}
										alt={zoomImage.alt ?? 'Full-size capture'}
										className="max-w-full max-h-[78vh] object-contain rounded"
									/>
								</div>
							)}
						</DialogContent>
					</Dialog>

					<RunInfoDialog
						open={infoOpen}
						onOpenChange={setInfoOpen}
						trace={trace}
						worldPremise={worldPremise}
					/>

					<IdleTimeoutDialog
						liveState={isLiveRun ? liveState : null}
						onKeepAlive={() => keepAliveMutation.mutate()}
						onEndSession={() => endMutation.mutate()}
						isKeepingAlive={keepAliveMutation.isPending}
						isEnding={endMutation.isPending}
					/>
				</ScrollArea>
				{isLiveRun && liveState?.vmPaused && effectiveTab === 'trace' && (
					<div className="pointer-events-none absolute bottom-4 inset-x-0 z-20 flex justify-center px-16">
						<Tooltip>
							<TooltipTrigger
								render={
									<div className="pointer-events-auto flex items-center gap-2 min-w-0 max-w-md rounded-full border bg-background/95 backdrop-blur px-3.5 py-1.5 text-xs shadow-md cursor-default" />
								}
							>
								<Pause className="size-3.5 shrink-0 text-blue-500 animate-pulse" />
								<span className="truncate font-mono text-foreground">
									{liveState.vmPauseDetail ?? 'VM paused'}
								</span>
								{pauseElapsedMs > 0 && (
									<span className="shrink-0 font-mono text-muted-foreground tabular-nums">
										{formatDuration(pauseElapsedMs)}
									</span>
								)}
							</TooltipTrigger>
							<TooltipContent>
								<div className="space-y-0.5 text-xs min-w-0">
									<div className="break-all">
										{liveState.vmPauseDetail ?? 'Paused for host generation'}
									</div>
									{pauseElapsedMs > 0 && (
										<div className="font-mono opacity-80">
											{formatDuration(pauseElapsedMs)} paused
										</div>
									)}
								</div>
							</TooltipContent>
						</Tooltip>
					</div>
				)}
				{showScrollToBottom && effectiveTab === 'trace' && (
					<Button
						type="button"
						size="icon"
						variant="secondary"
						onClick={() => scrollToBottom('smooth')}
						aria-label="Scroll to bottom"
						title="Scroll to bottom"
						className="absolute bottom-4 right-6 z-20 rounded-full border shadow-md"
					>
						<ArrowDown className="size-4" />
					</Button>
				)}
			</div>

			{isLiveRun && liveState && (
				<RunComposer
					status={liveState.status}
					draft={draft}
					onDraftChange={setDraft}
					onSend={handleSend}
					onAbort={() => abortMutation.mutate()}
					isSending={sendMutation.isPending}
					isAborting={abortMutation.isPending}
				/>
			)}
		</div>
	);
}
