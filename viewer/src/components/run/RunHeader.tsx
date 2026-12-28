import {
	ChevronDown,
	ChevronUp,
	Info,
	Layers,
	Loader2,
	Pause,
	Power,
	Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from '@/components/ui/tooltip';
import type { ActiveRunState, RunTrace } from '@/lib/types';
import { formatDuration, formatPremise } from '@/lib/utils';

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
	liveState: ActiveRunState | null;
	pauseElapsedMs: number;
	worldPremise?: string;
	premiseExpanded: boolean;
	onTogglePremise: () => void;
	onOpenBundle: (worldName: string) => void;
	onEndSession: () => void;
	isEndingSession: boolean;
	onOpenInfo: () => void;
	onDeleteRun: (runId: string) => void;
}

export function RunHeader({
	trace,
	isLiveRun,
	liveState,
	pauseElapsedMs,
	worldPremise,
	premiseExpanded,
	onTogglePremise,
	onOpenBundle,
	onEndSession,
	isEndingSession,
	onOpenInfo,
	onDeleteRun,
}: RunHeaderProps) {
	const statusUi = liveState ? RUN_STATUS_UI[liveState.status] : null;

	return (
		<div className="space-y-2">
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div className="space-y-1 min-w-0">
					<div className="flex flex-wrap items-center gap-2">
						{trace.world ? (
							<Button
								variant="outline"
								size="sm"
								onClick={() => {
									if (trace.world) onOpenBundle(trace.world);
								}}
								title={`Open ${trace.world}`}
							>
								<Layers className="size-3.5 text-muted-foreground" />
								{trace.world}
							</Button>
						) : (
							<h1 className="text-base font-semibold">Run</h1>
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
										<Pause className="size-3 text-blue-500 animate-pulse" />
										VM paused
									</TooltipTrigger>
									<TooltipContent>
										<div className="space-y-0.5 text-xs min-w-0">
											<div className="break-all">
												{liveState.vmPauseDetail ??
													'Paused for host generation'}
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
									<span
										className={`size-2 rounded-full ${statusUi.dotClass}`}
									/>
									{statusUi.label}
								</Badge>
							))}
					</div>
					<div className="text-xs text-muted-foreground font-mono">
						{formatDuration(trace.guestDurationMs)}
					</div>
				</div>

				<div className="flex flex-wrap items-center gap-2 shrink-0">
					{isLiveRun && (
						<Button
							size="sm"
							variant="outline"
							disabled={isEndingSession}
							onClick={onEndSession}
						>
							{isEndingSession ? (
								<Loader2 className="size-3.5 animate-spin" />
							) : (
								<Power className="size-3.5" />
							)}
							End Session
						</Button>
					)}
					<Tooltip>
						<TooltipTrigger
							render={
								<Button
									variant="outline"
									size="icon-sm"
									onClick={onOpenInfo}
									aria-label="Run details"
								/>
							}
						>
							<Info className="size-3.5" />
						</TooltipTrigger>
						<TooltipContent>Run details</TooltipContent>
					</Tooltip>
					<Tooltip>
						<TooltipTrigger render={<span className="inline-flex" />}>
							<Button
								variant="outline"
								size="icon-sm"
								disabled={isLiveRun}
								onClick={() => onDeleteRun(trace.id)}
								aria-label="Delete run"
								className="text-muted-foreground hover:text-destructive"
							>
								<Trash2 className="size-3.5" />
							</Button>
						</TooltipTrigger>
						<TooltipContent>
							{isLiveRun ? 'End session before deleting' : 'Delete run'}
						</TooltipContent>
					</Tooltip>
				</div>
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
								? 'flex-1 min-w-0 whitespace-pre-line'
								: 'flex-1 min-w-0 line-clamp-2'
						}
					>
						{formatPremise(worldPremise)}
					</span>
					{premiseExpanded ? (
						<ChevronUp className="size-3.5 shrink-0 mt-0.5 text-muted-foreground/70 group-hover:text-foreground" />
					) : (
						<ChevronDown className="size-3.5 shrink-0 mt-0.5 text-muted-foreground/70 group-hover:text-foreground" />
					)}
				</button>
			)}
		</div>
	);
}
