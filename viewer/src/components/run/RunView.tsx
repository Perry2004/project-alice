import type { ActiveRunState, PublicAppConfig, RunTrace } from '@alice/shared';
import {
	availableRunTab,
	cn,
	RunMetrics,
	RunPausedPill,
	RunTabs,
	RunWorld,
	WorldPremise,
} from '@alice/shared';
import { Alert, AlertDescription } from '@alice/shared/components/ui/alert';
import { Button } from '@alice/shared/components/ui/button';
import { ScrollArea } from '@alice/shared/components/ui/scroll-area';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowDown } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useRunStream } from '@/hooks/use-run-stream';
import { useStickToBottom } from '@/hooks/use-stick-to-bottom';
import {
	abortRun,
	endRun,
	fetchRunWorld,
	freeRunDisk,
	keepAliveRun,
	sendRunMessage,
} from '@/lib/api';
import { useUiStore } from '@/lib/store';
import { FreeDiskDialog } from './dialogs/FreeDiskDialog.tsx';
import { IdleTimeoutDialog } from './dialogs/IdleTimeoutDialog.tsx';
import { ResumeRunDialog } from './dialogs/ResumeRunDialog.tsx';
import { RunInfoDialog } from './dialogs/RunInfoDialog.tsx';
import { RunComposer } from './RunComposer.tsx';
import { RunHeader } from './RunHeader.tsx';
import { LiveContinuation } from './timeline/LiveContinuation.tsx';

interface RunViewProps {
	trace: RunTrace;
	activeRun: ActiveRunState | null;
	globalActiveRun: ActiveRunState | null;
	config?: PublicAppConfig;
	worldTitle?: string;
	worldPremise?: string;
	onOpenBundle: (worldName: string) => void;
	onRunUpdated: () => void;
	onRerun: (trace: RunTrace) => void;
	onDeleteRun: (runId: string) => void;
}

export function RunView({
	trace,
	activeRun,
	globalActiveRun,
	config,
	worldTitle,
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

	const [infoOpen, setInfoOpen] = useState(false);
	const [resumeOpen, setResumeOpen] = useState(false);
	const [freeDiskOpen, setFreeDiskOpen] = useState(false);
	const [draft, setDraft] = useState('');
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

	const hasRecording = Boolean(
		trace.hasBundleSnapshot || trace.worldState?.sourceHash,
	);
	const snapshot = useQuery({
		queryKey: [
			'run-world',
			trace.id,
			trace.meta?.resumeCount,
			trace.worldState?.sourceHash,
		],
		queryFn: () =>
			fetchRunWorld(trace.id, trace.world ?? worldTitle ?? 'World'),
		enabled: hasRecording,
		staleTime: Infinity,
	});
	const recorded = snapshot.data;
	const premise = hasRecording ? recorded?.world.premise : worldPremise;
	const effectiveTab = availableRunTab(activeTab, trace);
	const model =
		trace.model && trace.model !== 'unknown' ? trace.model : liveState?.model;

	const { viewportRef, contentRef, showScrollToBottom, scrollToBottom } =
		useStickToBottom(isLiveRun && effectiveTab === 'trace', {
			stick: stickToBottom,
			onStickChange: setStickToBottom,
		});

	useEffect(() => {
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
							worldTitle={recorded?.world.title || worldTitle}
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
								'mx-auto max-w-4xl space-y-5 px-4 pt-3 pb-6 sm:px-6',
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

							<div className="space-y-3">
								<RunMetrics trace={trace} model={model} />
								{recorded ? (
									<RunWorld
										key={trace.id}
										name={trace.world ?? recorded.world.title}
										{...recorded}
									/>
								) : premise ? (
									<WorldPremise key={trace.id} premise={premise} />
								) : hasRecording && !snapshot.isLoading ? (
									<p className="text-sm text-muted-foreground">
										{snapshot.isError
											? 'Could not load the recorded world.'
											: 'This recording has no matching world snapshot.'}
									</p>
								) : null}
							</div>
							<RunTabs
								key={trace.id}
								trace={trace}
								activeTab={effectiveTab}
								onTabChange={setActiveTab}
								showThinking={showThinking}
								setShowThinking={setShowThinking}
								showTools={showTools}
								setShowTools={setShowTools}
								showSystem={showSystem}
								setShowSystem={setShowSystem}
								expandAll={expandAll}
								toggleExpandAll={toggleExpandAll}
								hasLiveContinuation={
									isLiveRun &&
									(liveState?.status === 'running' || hasLiveContent)
								}
								renderLive={(context) =>
									isLiveRun && (
										<LiveContinuation
											{...context}
											liveState={liveState}
											liveTurn={liveTurn}
											hasLiveContent={hasLiveContent}
											showThinking={showThinking}
											showTools={showTools}
											showSystem={showSystem}
											expandAll={expandAll}
										/>
									)
								}
							/>
						</div>
					</div>

					<RunInfoDialog
						open={infoOpen}
						onOpenChange={setInfoOpen}
						trace={trace}
						worldPremise={premise}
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
