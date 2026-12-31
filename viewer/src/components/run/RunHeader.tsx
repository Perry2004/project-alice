import type { ActiveRunState, RunTrace } from '@alice/shared';
import { formatDuration } from '@alice/shared';
import { Badge } from '@alice/shared/components/ui/badge';
import { Button } from '@alice/shared/components/ui/button';
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from '@alice/shared/components/ui/tooltip';
import {
	ArrowUpRight,
	HardDrive,
	Info,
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
	worldTitle?: string;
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
	worldTitle,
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
	const world = trace.world;

	return (
		<div className="alice-run-header sticky top-0 z-20 backdrop-blur-xl">
			<div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 pt-4 pb-3 sm:px-6">
				<div className="flex min-w-0 flex-wrap items-center gap-2">
					<h1 className="min-w-0 font-serif text-[1.75rem] font-semibold leading-tight tracking-tight sm:text-[2rem]">
						{world ? (
							<button
								type="button"
								className="group flex max-w-full cursor-pointer items-center gap-1.5 rounded text-left transition-colors hover:text-wonderland-teal"
								onClick={() => onOpenBundle(world)}
								title={`Open ${world}`}
							>
								<span className="truncate">{worldTitle || world}</span>
								<ArrowUpRight className="size-5 shrink-0 text-wonderland-gold transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
							</button>
						) : (
							'Run'
						)}
					</h1>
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
								<TooltipContent side="bottom">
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

				<div className="flex max-w-full flex-wrap items-center gap-1.5 max-[360px]:gap-1 max-[360px]:[&_button]:text-xs sm:gap-2">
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
								className="max-[360px]:px-1.5"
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
										variant="gilt"
										disabled={resumeReason !== null}
										onClick={onOpenResume}
									>
										<Play className="size-3.5" strokeWidth={1.75} />
										Resume
									</Button>
								</TooltipTrigger>
								<TooltipContent side="bottom">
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
								<TooltipContent side="bottom">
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
									<TooltipContent side="bottom">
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
						<TooltipContent side="bottom">Run details</TooltipContent>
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
						<TooltipContent side="bottom">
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
