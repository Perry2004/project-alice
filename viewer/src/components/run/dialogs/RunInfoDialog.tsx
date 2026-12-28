import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import type { RunTrace } from '@/lib/types';
import {
	formatDuration,
	formatIsoShort,
	formatNumber,
	formatPremise,
} from '@/lib/utils';
import { formatBytes } from './FreeDiskDialog.tsx';

export function RunInfoDialog({
	open,
	onOpenChange,
	trace,
	worldPremise,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	trace: RunTrace;
	worldPremise?: string;
}) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
				<DialogHeader>
					<DialogTitle>Run Details</DialogTitle>
					<DialogDescription className="font-mono text-xs break-all">
						{trace.id}
					</DialogDescription>
				</DialogHeader>

				{worldPremise && (
					<>
						<div className="space-y-1.5 text-sm">
							<div className="text-xs font-medium text-muted-foreground">
								World Premise
							</div>
							<p className="leading-relaxed text-foreground whitespace-pre-line">
								{formatPremise(worldPremise)}
							</p>
						</div>
						<Separator />
					</>
				)}

				<dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
					<div>
						<dt className="text-muted-foreground">World</dt>
						<dd className="font-mono mt-0.5">{trace.world ?? 'Unknown'}</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">Model</dt>
						<dd className="font-mono mt-0.5 break-all">{trace.model}</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">Thinking</dt>
						<dd className="font-mono mt-0.5">{trace.thinkingLevel}</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">Guest Clock</dt>
						<dd className="font-mono mt-0.5">
							{formatIsoShort(trace.guestClock)}
						</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">Duration</dt>
						<dd className="font-mono mt-0.5">
							{formatDuration(trace.guestDurationMs)}
						</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">Tool Calls</dt>
						<dd className="font-mono mt-0.5">{trace.toolCallCount}</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">Total Tokens</dt>
						<dd className="font-mono mt-0.5">
							{formatNumber(trace.totalTokens)}
						</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">Reasoning Tokens</dt>
						<dd className="font-mono mt-0.5">
							{formatNumber(trace.reasoningTokens)}
						</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">Turns</dt>
						<dd className="font-mono mt-0.5">{trace.turns.length}</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">World Pages</dt>
						<dd className="font-mono mt-0.5">
							{trace.worldState?.pages.length ?? 0}
						</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">VM Disk</dt>
						<dd className="font-mono mt-0.5">
							{trace.hasDisk
								? formatBytes(trace.diskSizeBytes ?? 0)
								: 'Not saved'}
						</dd>
					</div>
					{trace.meta && (trace.meta.resumeCount ?? 0) > 0 && (
						<div>
							<dt className="text-muted-foreground">Resumes</dt>
							<dd className="font-mono mt-0.5">{trace.meta.resumeCount}</dd>
						</div>
					)}
				</dl>
			</DialogContent>
		</Dialog>
	);
}
