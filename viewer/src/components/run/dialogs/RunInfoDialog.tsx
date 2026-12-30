import type { RunTrace } from '@alice/shared';
import {
	formatDuration,
	formatIsoShort,
	formatNumber,
	formatPremise,
} from '@alice/shared';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from '@alice/shared/components/ui/dialog';
import { Separator } from '@alice/shared/components/ui/separator';
import { formatBytes } from './FreeDiskDialog.tsx';

function InfoField({
	label,
	value,
}: {
	label: string;
	value: string | number;
}) {
	return (
		<div className="min-w-0">
			<dt className="text-muted-foreground">{label}</dt>
			<dd className="font-mono mt-0.5 wrap-anywhere">{value}</dd>
		</div>
	);
}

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
	const vm = trace.meta?.vm;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
				<DialogHeader className="min-w-0">
					<DialogTitle>Run Details</DialogTitle>
					<DialogDescription className="font-mono text-xs wrap-anywhere">
						{trace.id}
					</DialogDescription>
				</DialogHeader>

				{worldPremise && (
					<>
						<div className="min-w-0 space-y-1.5 text-sm">
							<div className="text-xs font-medium text-muted-foreground">
								World Premise
							</div>
							<p className="leading-relaxed text-foreground whitespace-pre-line wrap-anywhere">
								{formatPremise(worldPremise)}
							</p>
						</div>
						<Separator />
					</>
				)}

				<dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs min-w-0">
					<InfoField label="World" value={trace.world ?? 'Unknown'} />
					<InfoField label="Model" value={trace.model} />
					<InfoField label="Thinking" value={trace.thinkingLevel} />
					<InfoField
						label="Guest Clock"
						value={formatIsoShort(trace.guestClock)}
					/>
					<InfoField
						label="Duration"
						value={formatDuration(trace.guestDurationMs)}
					/>
					<InfoField label="Tool Calls" value={trace.toolCallCount} />
					<InfoField
						label="Total Tokens"
						value={formatNumber(trace.totalTokens)}
					/>
					<InfoField
						label="Reasoning Tokens"
						value={formatNumber(trace.reasoningTokens)}
					/>
					<InfoField label="Turns" value={trace.turns.length} />
					<InfoField
						label="World Pages"
						value={trace.worldState?.pages.length ?? 0}
					/>
					<InfoField
						label="VM Disk"
						value={
							trace.hasDisk
								? formatBytes(trace.diskSizeBytes ?? 0)
								: 'Not saved'
						}
					/>
					{trace.meta && (trace.meta.resumeCount ?? 0) > 0 && (
						<InfoField label="Resumes" value={trace.meta.resumeCount ?? 0} />
					)}
				</dl>

				{vm && (
					<>
						<Separator />
						<div className="min-w-0 space-y-2.5">
							<div className="text-xs font-medium text-muted-foreground">
								VM Environment
							</div>
							<dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs min-w-0">
								<InfoField label="Guest User" value={vm.username} />
								<InfoField label="Hostname" value={vm.hostname} />
								<InfoField label="VM Model Alias" value={vm.modelAlias} />
								<InfoField label="Inference URL" value={vm.inferenceUrl} />
							</dl>
						</div>
					</>
				)}
			</DialogContent>
		</Dialog>
	);
}
