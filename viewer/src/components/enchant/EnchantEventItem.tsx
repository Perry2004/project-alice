import type { EnchantTrace } from '@alice/shared';
import {
	formatDuration,
	formatNumber,
	formatTimeOnly,
	MarkdownView,
} from '@alice/shared';
import { Alert, AlertDescription } from '@alice/shared/components/ui/alert';
import { Badge } from '@alice/shared/components/ui/badge';
import { Card, CardContent } from '@alice/shared/components/ui/card';
import { Separator } from '@alice/shared/components/ui/separator';
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from '@alice/shared/components/ui/tooltip';
import {
	Trace,
	TraceIcon,
	TraceLine,
	TraceTitle,
} from '@alice/shared/components/ui/trace';
import {
	AlertCircle,
	Archive,
	Brain,
	CheckCircle2,
	ShieldCheck,
	Wrench,
} from 'lucide-react';
import { CollapsibleTextRow } from './CollapsibleTextRow.tsx';
import { EnchantToolRow } from './EnchantToolRow.tsx';

const PHASE_BADGE_VARIANT: Record<string, 'default' | 'secondary' | 'outline'> =
	{
		review: 'default',
		repair: 'secondary',
		build: 'outline',
	};

export function EnchantEventItem({
	event: ev,
	index,
	showThinking,
	showTools,
	expandAll,
}: {
	event: EnchantTrace['events'][number];
	index: number;
	showThinking: boolean;
	showTools: boolean;
	expandAll: boolean | null;
}) {
	const divider = index > 0 ? <Separator className="mb-5" /> : null;

	switch (ev.kind) {
		case 'step':
			return (
				<section className="space-y-2.5">
					{divider}
					<div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
						<div className="flex flex-wrap items-center gap-2">
							<Badge variant="outline" className="font-mono tabular-nums">
								#{ev.step + 1}
							</Badge>
							<Badge variant={PHASE_BADGE_VARIANT[ev.phase] ?? 'outline'}>
								{ev.phase}
							</Badge>
							{ev.at && <span>{formatTimeOnly(ev.at)}</span>}
							{ev.finishReason &&
								ev.finishReason !== 'stop' &&
								ev.finishReason !== 'tool-calls' && (
									<Badge variant="outline">{ev.finishReason}</Badge>
								)}
						</div>
						{ev.usage &&
							(ev.usage.cacheReadTokens > 0 ? (
								<Tooltip>
									<TooltipTrigger
										render={
											<span className="cursor-default underline decoration-dotted underline-offset-2" />
										}
									>
										{formatNumber(ev.usage.totalTokens)} tokens
									</TooltipTrigger>
									<TooltipContent className="font-mono text-xs">
										{formatNumber(ev.usage.cacheReadTokens)} cached
									</TooltipContent>
								</Tooltip>
							) : (
								<span>{formatNumber(ev.usage.totalTokens)} tokens</span>
							))}
					</div>

					<Trace className="gap-2">
						{showThinking && ev.reasoning && (
							<CollapsibleTextRow
								icon={<Brain />}
								title={`Thought -- ${ev.reasoning.replace(/\s+/g, ' ').slice(0, 80)}`}
								description={
									ev.usage && ev.usage.reasoningTokens > 0
										? `${formatNumber(ev.usage.reasoningTokens)} tokens`
										: undefined
								}
								content={ev.reasoning}
								forceExpanded={expandAll}
							/>
						)}
						{showTools &&
							ev.toolCalls.map((call) => (
								<EnchantToolRow
									key={call.toolCallId}
									call={call}
									forceExpanded={expandAll}
								/>
							))}
						{ev.text && (
							<Card className="mt-1">
								<CardContent>
									<MarkdownView content={ev.text} />
								</CardContent>
							</Card>
						)}
					</Trace>
				</section>
			);

		case 'review': {
			const approved = ev.verdict === 'approved';
			return (
				<section className="space-y-2.5">
					{divider}
					<div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
						<div className="flex flex-wrap items-center gap-2">
							<ShieldCheck className="size-3.5 text-foreground" />
							<span className="font-semibold text-foreground">
								Review Verdict #{ev.round}
							</span>
							<Badge variant={approved ? 'secondary' : 'destructive'}>
								{approved
									? 'approved'
									: `${ev.openIssues.length} open ${ev.openIssues.length === 1 ? 'issue' : 'issues'}`}
							</Badge>
							{ev.durationMs !== null && (
								<span>{formatDuration(ev.durationMs)}</span>
							)}
						</div>
					</div>

					<Card className="bg-muted/20">
						<CardContent className="text-sm wrap-anywhere">
							{ev.summary && <MarkdownView content={ev.summary} />}
							{ev.resolutions.length > 0 && (
								<div className="space-y-1.5">
									{ev.resolutions.map((res) => (
										<div
											key={`${res.issueId}-${res.status}`}
											className="flex flex-wrap items-baseline gap-2 text-xs"
										>
											<Badge
												variant={
													res.status === 'open' ? 'destructive' : 'secondary'
												}
												className="h-auto max-w-full whitespace-normal font-mono wrap-anywhere"
											>
												{res.issueId} · {res.status}
											</Badge>
											<span className="text-muted-foreground">{res.note}</span>
										</div>
									))}
								</div>
							)}
							{ev.openIssues.length > 0 && (
								<Trace className="gap-1.5">
									{ev.openIssues.map((issue) => (
										<CollapsibleTextRow
											key={issue.id}
											status="error"
											icon={<AlertCircle />}
											title={`[${issue.id} · ${issue.category}] ${issue.location}`}
											content={issue.description}
											forceExpanded={expandAll}
										/>
									))}
								</Trace>
							)}
						</CardContent>
					</Card>
				</section>
			);
		}

		case 'builder_response':
			return (
				<section className="space-y-2.5">
					{divider}
					<div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
						<div className="flex flex-wrap items-center gap-2">
							<Wrench className="size-3.5 text-foreground" />
							<span className="font-semibold text-foreground">
								Builder Response #{ev.round}
							</span>
							{ev.changedItems.length > 0 && (
								<Badge variant="outline">
									{ev.changedItems.length} updated
								</Badge>
							)}
						</div>
					</div>

					<Card className="bg-muted/20">
						<CardContent className="text-sm wrap-anywhere">
							{ev.summary && <MarkdownView content={ev.summary} />}
							{ev.dispositions.length > 0 && (
								<div className="space-y-1.5">
									{ev.dispositions.map((d) => (
										<div
											key={`${d.issueId}-${d.status}`}
											className="flex flex-wrap items-baseline gap-2 text-xs"
										>
											<Badge
												variant={
													d.status === 'disputed' ? 'outline' : 'secondary'
												}
												className="h-auto max-w-full whitespace-normal font-mono wrap-anywhere"
											>
												{d.issueId} · {d.status}
											</Badge>
											<span className="text-muted-foreground">{d.note}</span>
										</div>
									))}
								</div>
							)}
							{ev.changedItems.length > 0 && (
								<div className="flex flex-wrap gap-1.5 pt-1">
									{ev.changedItems.map((item) => (
										<Badge
											key={item}
											variant="outline"
											className="h-auto max-w-full rounded-md whitespace-normal font-mono text-[11px] wrap-anywhere"
										>
											{item}
										</Badge>
									))}
								</div>
							)}
						</CardContent>
					</Card>
				</section>
			);

		case 'compact':
			return (
				<section className="space-y-2">
					{divider}
					<Trace>
						{ev.summary ? (
							<CollapsibleTextRow
								icon={<Archive />}
								title="Context compacted"
								content={ev.summary}
								forceExpanded={expandAll}
							/>
						) : (
							<TraceLine>
								<TraceIcon>
									<Archive />
								</TraceIcon>
								<TraceTitle>Context compacted</TraceTitle>
							</TraceLine>
						)}
					</Trace>
				</section>
			);

		case 'complete':
			return (
				<section className="space-y-2">
					{divider}
					<Alert>
						<CheckCircle2 className="size-4" />
						<AlertDescription>
							{ev.elapsedMs > 0
								? `Enchant complete in ${formatDuration(ev.elapsedMs)}.`
								: 'Enchant complete.'}
						</AlertDescription>
					</Alert>
				</section>
			);

		case 'error':
			return (
				<section className="space-y-2">
					{divider}
					<Alert variant="destructive">
						<AlertCircle className="size-4" />
						<AlertDescription>{ev.message}</AlertDescription>
					</Alert>
				</section>
			);
	}
}
