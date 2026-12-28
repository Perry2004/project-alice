import { useMutation } from '@tanstack/react-query';
import { AlertCircle, ArrowDown } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { useRunStream } from '@/hooks/use-run-stream';
import { useStickToBottom } from '@/hooks/use-stick-to-bottom';
import {
	abortRun,
	endRun,
	freeRunDisk,
	keepAliveRun,
	sendRunMessage,
} from '@/lib/api';
import { type RunTab, useUiStore } from '@/lib/store';
import type {
	ActiveRunState,
	ImageAttachment,
	PublicAppConfig,
	RunTrace,
} from '@/lib/types';
import { cn } from '@/lib/utils';
import { FreeDiskDialog } from './dialogs/FreeDiskDialog.tsx';
import { IdleTimeoutDialog } from './dialogs/IdleTimeoutDialog.tsx';
import { ResumeRunDialog } from './dialogs/ResumeRunDialog.tsx';
import { RunInfoDialog } from './dialogs/RunInfoDialog.tsx';
import { ZoomImageDialog } from './dialogs/ZoomImageDialog.tsx';
import { RunComposer } from './RunComposer.tsx';
import { RunHeader, RunHeaderMeta } from './RunHeader.tsx';
import { RunPausedPill, RunTabsHeader } from './RunViewControls.tsx';
import { RunTimeline } from './timeline/RunTimeline.tsx';
import { WorldPagesPanel } from './WorldPagesPanel.tsx';

interface RunViewProps {
	trace: RunTrace;
	activeRun: ActiveRunState | null;
	globalActiveRun: ActiveRunState | null;
	config?: PublicAppConfig;
	worldPremise?: string;
	onOpenBundle: (worldName: string) => void;
	onRunUpdated: () => void;
	onRerun: (trace: RunTrace) => void;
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
	globalActiveRun,
	config,
	worldPremise,
	onOpenBundle,
	onRunUpdated,
	onRerun,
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
	const [resumeOpen, setResumeOpen] = useState(false);
	const [freeDiskOpen, setFreeDiskOpen] = useState(false);
	const [premiseExpanded, setPremiseExpanded] = useState(false);
	const [draft, setDraft] = useState('');
	const [selectedWorldPageUrl, setSelectedWorldPageUrl] = useState<
		string | undefined
	>(undefined);
	const [pauseElapsedMs, setPauseElapsedMs] = useState(0);
	const [endError, setEndError] = useState<string | null>(null);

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
		setEndError(null);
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
		onMutate: () => {
			setEndError(null);
		},
		onSuccess: () => {
			setEndError(null);
			clearLive();
			onRunUpdated();
		},
		onError: (err) => {
			setEndError(err instanceof Error ? err.message : String(err));
			onRunUpdated();
		},
	});

	const keepAliveMutation = useMutation({
		mutationFn: () => keepAliveRun(trace.id),
		onSuccess: (next) => {
			setLiveState(next);
		},
	});

	const freeDiskMutation = useMutation({
		mutationFn: () => freeRunDisk(trace.id),
		onSuccess: () => {
			setFreeDiskOpen(false);
			onRunUpdated();
		},
	});

	const hasOtherActiveRun =
		globalActiveRun !== null &&
		globalActiveRun.status !== 'ended' &&
		globalActiveRun.status !== 'error' &&
		globalActiveRun.runId !== trace.id;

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
					<div ref={contentRef}>
						<RunHeader
							trace={trace}
							isLiveRun={isLiveRun}
							hasOtherActiveRun={hasOtherActiveRun}
							liveState={liveState}
							pauseElapsedMs={pauseElapsedMs}
							onOpenBundle={onOpenBundle}
							onTimeAdvanced={(next) => {
								setStreamError(null);
								setLiveState(next);
								onRunUpdated();
							}}
							onEndSession={() => endMutation.mutate()}
							isEndingSession={endMutation.isPending}
							onOpenResume={() => setResumeOpen(true)}
							onRerun={() => onRerun(trace)}
							onOpenFreeDisk={() => {
								freeDiskMutation.reset();
								setFreeDiskOpen(true);
							}}
							onOpenInfo={() => setInfoOpen(true)}
							onDeleteRun={onDeleteRun}
						/>

						<div
							className={cn(
								'max-w-4xl mx-auto px-6 pt-3 pb-6 space-y-5',
								isLiveRun &&
									liveState?.vmPaused &&
									effectiveTab === 'trace' &&
									'pb-16',
							)}
						>
							{(endError ?? streamError) && (
								<Alert variant="destructive">
									<AlertCircle className="size-4" />
									<AlertDescription>{endError ?? streamError}</AlertDescription>
								</Alert>
							)}

							<RunHeaderMeta
								guestDurationMs={trace.guestDurationMs}
								worldPremise={worldPremise}
								premiseExpanded={premiseExpanded}
								onTogglePremise={() => setPremiseExpanded((v) => !v)}
							/>

							<Tabs
								value={effectiveTab}
								onValueChange={(v) => setActiveTab(v as RunTab)}
								className="gap-5"
							>
								<RunTabsHeader
									effectiveTab={effectiveTab}
									turnsCount={trace.turns.length}
									worldPagesCount={worldPagesCount}
									showThinking={showThinking}
									setShowThinking={setShowThinking}
									showTools={showTools}
									setShowTools={setShowTools}
									showSystem={showSystem}
									setShowSystem={setShowSystem}
									expandAll={expandAll}
									toggleExpandAll={toggleExpandAll}
								/>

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
					</div>

					<ZoomImageDialog
						image={zoomImage}
						onClose={() => setZoomImage(null)}
					/>

					<RunInfoDialog
						open={infoOpen}
						onOpenChange={setInfoOpen}
						trace={trace}
						worldPremise={worldPremise}
					/>

					<ResumeRunDialog
						open={resumeOpen}
						onOpenChange={setResumeOpen}
						trace={trace}
						config={config}
						activeRun={globalActiveRun}
						onResumed={onRunUpdated}
					/>

					<FreeDiskDialog
						open={freeDiskOpen}
						onOpenChange={setFreeDiskOpen}
						diskSizeBytes={trace.diskSizeBytes ?? 0}
						isPending={freeDiskMutation.isPending}
						error={
							freeDiskMutation.isError
								? freeDiskMutation.error instanceof Error
									? freeDiskMutation.error.message
									: String(freeDiskMutation.error)
								: null
						}
						onConfirm={() => freeDiskMutation.mutate()}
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
					<RunPausedPill
						detail={liveState.vmPauseDetail}
						pauseElapsedMs={pauseElapsedMs}
					/>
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
