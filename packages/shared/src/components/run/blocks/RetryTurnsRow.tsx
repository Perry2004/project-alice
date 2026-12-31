import { RotateCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Turn } from '../../../lib/types.ts';
import {
	formatDuration,
	formatErrorMessage,
	formatTimeOnly,
} from '../../../lib/utils.ts';
import {
	Trace,
	TraceCollapsible,
	TraceCollapsibleContent,
	TraceCollapsibleTrigger,
	TraceDescription,
	TraceIcon,
	TraceLine,
	TraceTitle,
} from '../../ui/trace.tsx';

export function RetryTurnsRow({
	turns,
	forceExpanded,
}: {
	turns: Turn[];
	forceExpanded: boolean | null;
}) {
	const [open, setOpen] = useState(Boolean(forceExpanded));

	useEffect(() => {
		if (forceExpanded !== null) setOpen(forceExpanded);
	}, [forceExpanded]);

	const count = turns.length;
	const latest = turns[count - 1];
	const summaryError = formatErrorMessage(latest?.errorMessage);
	const totalMs = turns.reduce((acc, t) => acc + (t.durationMs ?? 0), 0);

	return (
		<Trace>
			<TraceCollapsible open={open} onOpenChange={setOpen}>
				<TraceCollapsibleTrigger>
					<TraceLine status="error">
						<TraceIcon>
							<RotateCw />
						</TraceIcon>
						<TraceTitle className="font-mono text-xs min-w-0 truncate">
							<span className="font-medium">Retried {count}×</span>
							<span className="ml-1.5 opacity-80">— {summaryError}</span>
						</TraceTitle>
						{totalMs > 0 && (
							<TraceDescription className="font-mono text-xs shrink-0 ml-2">
								{formatDuration(totalMs)}
							</TraceDescription>
						)}
					</TraceLine>
				</TraceCollapsibleTrigger>
				<TraceCollapsibleContent>
					<div className="space-y-1.5 py-1 font-mono text-xs text-muted-foreground">
						{turns.map((turn) => (
							<div
								key={turn.id}
								className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"
							>
								<span className="text-foreground font-medium">
									Turn {turn.index}
								</span>
								{turn.timestamp && (
									<span>{formatTimeOnly(turn.timestamp)}</span>
								)}
								{turn.durationMs !== null && (
									<span>{formatDuration(turn.durationMs)}</span>
								)}
								<span className="text-destructive break-words">
									{formatErrorMessage(turn.errorMessage)}
								</span>
							</div>
						))}
					</div>
				</TraceCollapsibleContent>
			</TraceCollapsible>
		</Trace>
	);
}
