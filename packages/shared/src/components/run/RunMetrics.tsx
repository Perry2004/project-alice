import { Clock3, Cpu, Wrench } from 'lucide-react';
import type { RunTrace } from '../../lib/types.ts';
import {
	formatDuration,
	formatNumber,
	formatUtcTimestamp,
} from '../../lib/utils.ts';
import { Badge } from '../ui/badge.tsx';

export function RunMetrics({
	trace,
	model = trace.model,
	showConfiguration = false,
}: {
	trace: RunTrace;
	model?: string;
	showConfiguration?: boolean;
}) {
	return (
		<div className="flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-xs text-muted-foreground">
			{model && model !== 'unknown' && (
				<span
					className="inline-flex min-w-0 items-center gap-1.5 font-medium text-wonderland-teal"
					title={model}
				>
					<Cpu className="size-3.5 shrink-0" />
					<span className="truncate">{model}</span>
				</span>
			)}
			{showConfiguration && (
				<>
					{trace.meta?.worldModel && (
						<Badge variant="outline" className="max-w-full font-normal">
							<span className="truncate">world: {trace.meta.worldModel}</span>
						</Badge>
					)}
					<Badge variant="outline" className="font-normal">
						thinking: {trace.thinkingLevel}
					</Badge>
				</>
			)}
			{trace.guestDurationMs !== null && (
				<span
					className="inline-flex items-center gap-1.5"
					title="Guest duration"
				>
					<Clock3 className="size-3.5 text-wonderland-gold" />
					{formatDuration(trace.guestDurationMs)} VM time
				</span>
			)}
			<span className="inline-flex items-center gap-1.5">
				<Wrench className="size-3.5 text-wonderland-gold" />
				{trace.toolCallCount} tool{' '}
				{trace.toolCallCount === 1 ? 'call' : 'calls'}
			</span>
			<span>{formatNumber(trace.totalTokens)} tokens</span>
			{showConfiguration && (
				<>
					<span>
						{trace.turns.length} {trace.turns.length === 1 ? 'turn' : 'turns'}
					</span>
					{trace.guestClock && (
						<span>start {formatUtcTimestamp(trace.guestClock)}</span>
					)}
				</>
			)}
		</div>
	);
}
