import type { ActiveRunState, RunTrace } from '@alice/shared';
import { formatDuration, formatPremise } from '@alice/shared';
import { Badge } from '@alice/shared/components/ui/badge';
import { Button } from '@alice/shared/components/ui/button';
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from '@alice/shared/components/ui/tooltip';
import {
	ChevronDown,
	ChevronUp,
	Cpu,
	HardDrive,
	Info,
	Layers,
	Loader2,
	Pause,
	Play,
	Power,
	RotateCcw,
	Trash2,
} from 'lucide-react';
import { formatBytes } from './dialogs/FreeDiskDialog.tsx';
import { TimeJumpPopover } from './TimeJumpPopover.tsx';

const RUN_STATUS_UI: Record<
	ActiveRunState['status'],
	{ dotClass: string; label: string }
> = {
	booting: { dotClass: 'bg-amber-500 animate-pulse', label: 'Booting VM...' },
	running: { dotClass: 'bg-amber-500 animate-pulse', label: 'Running...' },
	idle: { dotClass: 'bg-emerald-500', label: 'VM ready' },
	error: { dotClass: 'bg-destructive', label: 'Error' },
	ended: { dotClass: 'bg-muted-foreground', label: 'Ended' },
};

interface RunHeaderProps {
	trace: RunTrace;
	isLiveRun: boolean;
	hasOtherActiveRun: boolean;
	liveState: ActiveRunState | null;
	pauseElapsedMs: number;
	onOpenBundle: (worldName: string) => void;
	onTimeAdvanced: (next: ActiveRunState) => void;
	onEndSession: () => void;
	isEndingSession: boolean;
	onOpenResume: () => void;
	onRerun: () => void;
	onOpenFreeDisk: () => void;
	onOpenInfo: () => void;
	onDeleteRun: (runId: string) => void;
}

interface RunHeaderMetaProps {
	guestDurationMs: RunTrace['guestDurationMs'];
	worldPremise?: string;
	premiseExpanded: boolean;
	onTogglePremise: () => void;
}

function resumeDisabledReason(
	trace: RunTrace,
	hasOtherActiveRun: boolean,
): string | null {
	if (trace.isLocked) return 'Run is currently active in CLI';
	if (hasOtherActiveRun) return 'End the active session before resuming';
	if (trace.resumable) return null;
	if (!trace.meta) return 'Legacy run without saved session state';
	if (trace.meta.status !== 'ended') {
		return `Run status is "${trace.meta.status}" (only cleanly ended runs can resume)`;
	}
	if (!trace.hasDisk) return 'VM disk was freed; cannot resume in-place';
	return 'Run is not resumable';
}

export function RunHeader({
	trace,
	isLiveRun,
	hasOtherActiveRun,
	liveState,
	pauseElapsedMs,
	onOpenBundle,
	onTimeAdvanced,
	onEndSession,
	isEndingSession,
	onOpenResume,
	onRerun,
	onOpenFreeDisk,
	onOpenInfo,
	onDeleteRun,
}: RunHeaderProps) {
	const statusUi = liveState ? RUN_STATUS_UI[liveState.status] : null;
	const isExternalRun = !isLiveRun && Boolean(trace.isLocked);
	const resumeReason = resumeDisabledReason(trace, hasOtherActiveRun);
	const modelName =
		(trace.model && trace.model !== 'unknown'
			? trace.model
			: liveState?.model) || trace.model;

	return (
		<div className="sticky top-0 z-20 border-b border-border/60 bg-background/85 backdrop-blur-md wonderland-header-rule">
			<div className="max-w-4xl mx-auto px-6 py-2 flex flex-wrap items-center justify-between gap-2">
				<div className="flex flex-wrap items-center gap-2 min-w-0">
					{trace.world ? (
						<Button
							variant="outline"
							size="sm"
							onClick={() => {
								if (trace.world) onOpenBundle(trace.world);
							}}
							title={`Open ${trace.world}`}
							className="font-serif text-[14px] font-semibold tracking-tight"
						>
							<Layers
								className="size-3.5 text-wonderland-gold"
								strokeWidth={1.75}
							/>
							{trace.world}
						</Button>
					) : (
						<h1 className="font-serif text-base font-semibold">Run</h1>
					)}
					{modelName && modelName !== 'unknown' && (
						<Tooltip>
							<TooltipTrigger
								render={
									<Badge
										variant="outline"
										className="gap-1.5 font-mono text-xs font-normal max-w-[240px] sm:max-w-[300px] min-w-0 cursor-default"
									/>
								}
							>
								<Cpu
									className="size-3 text-wonderland-indigo/80 shrink-0"
									strokeWidth={1.75}
								/>
								<span className="truncate">{modelName}</span>
							</TooltipTrigger>
							<TooltipContent className="font-mono text-xs">
								{modelName}
							</TooltipContent>
						</Tooltip>
					)}
					{isLiveRun &&
						statusUi &&
						(liveState?.vmPaused ? (
							<Tooltip>
								<TooltipTrigger
									render={
										<Badge
											variant="secondary"
											className="gap-1.5 font-normal cursor-default"
										/>
									}
								>
									<Pause
										className="size-3 text-wonderland-indigo animate-pulse"
										strokeWidth={1.75}
									/>
									VM paused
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
						) : (
							<Badge variant="secondary" className="gap-1.5 font-normal">
								<span className={`size-2 rounded-full ${statusUi.dotClass}`} />
								{statusUi.label}
							</Badge>
						))}
					{isExternalRun && (
						<Badge variant="secondary" className="gap-1.5 font-normal">
							<span className="size-2 rounded-full bg-amber-500 animate-pulse" />
							Running (CLI)
						</Badge>
					)}
				</div>

				<div className="flex flex-wrap items-center gap-2 shrink-0">
					{isLiveRun ? (
						<>
							{liveState && (
								<TimeJumpPopover
									liveState={liveState}
									onTimeAdvanced={onTimeAdvanced}
								/>
							)}
							<Button
								size="sm"
								variant="outline"
								disabled={isEndingSession}
								onClick={onEndSession}
							>
								{isEndingSession ? (
									<Loader2
										className="size-3.5 animate-spin"
										strokeWidth={1.75}
									/>
								) : (
									<Power className="size-3.5" strokeWidth={1.75} />
								)}
								End Session
							</Button>
						</>
					) : (
						<>
							<Tooltip>
								<TooltipTrigger render={<span className="inline-flex" />}>
									<Button
										size="sm"
										variant="default"
										disabled={resumeReason !== null}
										onClick={onOpenResume}
									>
										<Play className="size-3.5" strokeWidth={1.75} />
										Resume
									</Button>
								</TooltipTrigger>
								<TooltipContent>
									{resumeReason ?? 'Resume this session in-place'}
								</TooltipContent>
							</Tooltip>
							<Tooltip>
								<TooltipTrigger render={<span className="inline-flex" />}>
									<Button size="sm" variant="outline" onClick={onRerun}>
										<RotateCcw className="size-3.5" strokeWidth={1.75} />
										Re-run
									</Button>
								</TooltipTrigger>
								<TooltipContent>
									Start a fresh run with these settings
								</TooltipContent>
							</Tooltip>
							{trace.hasDisk && (
								<Tooltip>
									<TooltipTrigger render={<span className="inline-flex" />}>
										<Button
											variant="outline"
											size="icon-sm"
											disabled={isExternalRun}
											onClick={onOpenFreeDisk}
											aria-label="Free VM disk"
											className="text-muted-foreground hover:text-foreground"
										>
											<HardDrive className="size-3.5" strokeWidth={1.75} />
										</Button>
									</TooltipTrigger>
									<TooltipContent>
										{isExternalRun
											? 'Cannot free VM disk while running in CLI'
											: `Free VM disk (${formatBytes(trace.diskSizeBytes ?? 0)})`}
									</TooltipContent>
								</Tooltip>
							)}
						</>
					)}
					<Tooltip>
						<TooltipTrigger
							render={
								<Button
									variant="outline"
									size="icon-sm"
									onClick={onOpenInfo}
									aria-label="Run details"
									className="text-muted-foreground hover:text-foreground"
								/>
							}
						>
							<Info className="size-3.5" strokeWidth={1.75} />
						</TooltipTrigger>
						<TooltipContent>Run details</TooltipContent>
					</Tooltip>
					<Tooltip>
						<TooltipTrigger render={<span className="inline-flex" />}>
							<Button
								variant="outline"
								size="icon-sm"
								disabled={isLiveRun || isExternalRun}
								onClick={() => onDeleteRun(trace.id)}
								aria-label="Delete run"
								className="text-muted-foreground hover:text-destructive"
							>
								<Trash2 className="size-3.5" strokeWidth={1.75} />
							</Button>
						</TooltipTrigger>
						<TooltipContent>
							{isLiveRun
								? 'End session before deleting'
								: isExternalRun
									? 'Cannot delete while running in CLI'
									: 'Delete run'}
						</TooltipContent>
					</Tooltip>
				</div>
			</div>
		</div>
	);
}

export function RunHeaderMeta({
	guestDurationMs,
	worldPremise,
	premiseExpanded,
	onTogglePremise,
}: RunHeaderMetaProps) {
	return (
		<div className="space-y-2">
			<div className="text-xs text-muted-foreground font-mono">
				{formatDuration(guestDurationMs)}
			</div>

			{worldPremise && (
				<button
					type="button"
					onClick={onTogglePremise}
					aria-expanded={premiseExpanded}
					className="group flex w-full items-start gap-1.5 text-left text-xs text-muted-foreground leading-relaxed hover:text-foreground transition-colors cursor-pointer"
				>
					<span
						className={
							premiseExpanded
								? 'flex-1 min-w-0 whitespace-pre-line wrap-anywhere'
								: 'flex-1 min-w-0 line-clamp-2 wrap-anywhere'
						}
					>
						{formatPremise(worldPremise)}
					</span>
					{premiseExpanded ? (
						<ChevronUp
							className="size-3.5 shrink-0 mt-0.5 text-muted-foreground/70 group-hover:text-foreground"
							strokeWidth={1.75}
						/>
					) : (
						<ChevronDown
							className="size-3.5 shrink-0 mt-0.5 text-muted-foreground/70 group-hover:text-foreground"
							strokeWidth={1.75}
						/>
					)}
				</button>
			)}
		</div>
	);
}
