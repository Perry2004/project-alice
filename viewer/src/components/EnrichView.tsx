import {
	AlertCircle,
	Archive,
	Brain,
	CheckCircle2,
	Clock,
	Cpu,
	FileCode,
	FileText,
	Loader2,
	ShieldCheck,
	Wrench,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Toggle } from '@/components/ui/toggle';
import {
	Trace,
	TraceCollapsible,
	TraceCollapsibleContent,
	TraceCollapsibleTrigger,
	TraceDescription,
	TraceIcon,
	TraceLine,
	TraceTitle,
} from '@/components/ui/trace';
import type {
	EnrichToolCall,
	EnrichTrace,
	LiveEnrichSnapshot,
} from '@/lib/types';
import {
	formatDuration,
	formatIsoShort,
	formatNumber,
	formatTimeOnly,
} from '@/lib/utils';
import { CodeBlock } from './CodeBlock.tsx';
import { HtmlPreview } from './HtmlPreview.tsx';
import { MarkdownView } from './MarkdownView.tsx';

function CollapsibleTextRow({
	icon,
	title,
	description,
	content,
	markdown = true,
	forceExpanded,
}: {
	icon: React.ReactNode;
	title: string;
	description?: string;
	content: string;
	markdown?: boolean;
	forceExpanded: boolean | null;
}) {
	const [open, setOpen] = useState(false);

	useEffect(() => {
		if (forceExpanded !== null) setOpen(forceExpanded);
	}, [forceExpanded]);

	return (
		<TraceCollapsible open={open} onOpenChange={setOpen}>
			<TraceCollapsibleTrigger>
				<TraceLine>
					<TraceIcon>{icon}</TraceIcon>
					<TraceTitle>{title}</TraceTitle>
					{description && <TraceDescription>{description}</TraceDescription>}
				</TraceLine>
			</TraceCollapsibleTrigger>
			<TraceCollapsibleContent>
				<div className="py-1 text-foreground">
					{markdown ? (
						<MarkdownView content={content} />
					) : (
						<CodeBlock
							code={content}
							language="plaintext"
							defaultWrap={true}
							maxHeightClass="max-h-90"
						/>
					)}
				</div>
			</TraceCollapsibleContent>
		</TraceCollapsible>
	);
}

function EnrichToolRow({
	call,
	forceExpanded,
}: {
	call: EnrichToolCall;
	forceExpanded: boolean | null;
}) {
	const [open, setOpen] = useState(false);

	useEffect(() => {
		if (forceExpanded !== null) setOpen(forceExpanded);
	}, [forceExpanded]);

	const meta = [
		call.htmlPreview ? 'HTML' : null,
		call.isError ? 'error' : null,
	].filter(Boolean);

	return (
		<TraceCollapsible open={open} onOpenChange={setOpen}>
			<TraceCollapsibleTrigger>
				<TraceLine status={call.isError ? 'error' : undefined}>
					<TraceIcon>
						<FileCode />
					</TraceIcon>
					<TraceTitle className="font-mono text-xs">
						<span className="font-medium text-foreground">{call.toolName}</span>
						{call.summary && (
							<span className="ml-1.5 text-muted-foreground">
								{call.summary}
							</span>
						)}
					</TraceTitle>
					{meta.length > 0 && (
						<TraceDescription className="font-mono text-xs">
							{meta.join(' · ')}
						</TraceDescription>
					)}
				</TraceLine>
			</TraceCollapsibleTrigger>
			<TraceCollapsibleContent>
				<div className="space-y-3 py-1.5 text-foreground">
					{call.htmlPreview && (
						<HtmlPreview
							html={call.htmlPreview.html}
							url={call.htmlPreview.url}
							title={call.htmlPreview.title}
							badge={call.htmlPreview.badge}
							heightClass="h-65"
						/>
					)}
					<div className="space-y-1.5">
						<div className="text-xs font-medium text-muted-foreground">
							Arguments
						</div>
						<CodeBlock
							code={JSON.stringify(call.input, null, 2)}
							language="json"
							defaultWrap={true}
							maxHeightClass="max-h-60"
						/>
					</div>
					{call.output !== undefined && (
						<div className="space-y-1.5">
							<div className="text-xs font-medium text-muted-foreground">
								Result
							</div>
							<CodeBlock
								code={JSON.stringify(call.output, null, 2)}
								language="json"
								defaultWrap={true}
								maxHeightClass="max-h-60"
							/>
						</div>
					)}
				</div>
			</TraceCollapsibleContent>
		</TraceCollapsible>
	);
}

export function EnrichView({
	trace,
	live,
}: {
	trace: EnrichTrace | null;
	live?: LiveEnrichSnapshot | null;
}) {
	const [showThinking, setShowThinking] = useState(true);
	const [showTools, setShowTools] = useState(true);
	const [expandAll, setExpandAll] = useState<boolean | null>(null);

	const statusBadge = !trace
		? { label: 'Running', variant: 'secondary' as const }
		: trace.status === 'error'
			? { label: 'Error', variant: 'destructive' as const }
			: trace.status === 'incomplete'
				? { label: 'Incomplete', variant: 'outline' as const }
				: trace.auditPassed === false
					? { label: 'Audit warnings', variant: 'outline' as const }
					: { label: 'Passed', variant: 'secondary' as const };

	return (
		<div className="space-y-6">
			{trace && (
				<div className="space-y-3">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex flex-wrap items-center gap-2 text-xs font-mono text-muted-foreground">
							<Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
							<span className="inline-flex items-center gap-1.5 text-foreground">
								<Cpu className="size-3.5 text-muted-foreground" />
								{trace.model}
							</span>
							<span className="inline-flex items-center gap-1">
								<Brain className="size-3.5" />
								{trace.thinkingLevel}
							</span>
							{trace.timestamp && (
								<span className="inline-flex items-center gap-1">
									<Clock className="size-3.5" />
									{formatIsoShort(trace.timestamp)}
								</span>
							)}
						</div>

						<div className="flex items-center gap-2">
							<Toggle
								variant="outline"
								size="sm"
								pressed={showThinking}
								onPressedChange={setShowThinking}
							>
								<Brain className="size-3.5" />
								Thinking
							</Toggle>
							<Toggle
								variant="outline"
								size="sm"
								pressed={showTools}
								onPressedChange={setShowTools}
							>
								<Wrench className="size-3.5" />
								Tools
							</Toggle>
							<Button
								variant={expandAll === true ? 'default' : 'outline'}
								size="sm"
								onClick={() => setExpandAll((prev) => prev !== true)}
							>
								{expandAll === true ? 'Collapse All' : 'Expand All'}
							</Button>
						</div>
					</div>

					<Card size="sm">
						<CardContent className="flex-row flex-wrap items-center gap-x-5 gap-y-1.5 text-xs font-mono text-muted-foreground">
							{trace.elapsedMs !== null && (
								<div>
									Duration:{' '}
									<span className="text-foreground">
										{formatDuration(trace.elapsedMs)}
									</span>
								</div>
							)}
							<div>
								Steps:{' '}
								<span className="text-foreground">{trace.stepCount}</span>
							</div>
							<div>
								Tools:{' '}
								<span className="text-foreground">{trace.toolCallCount}</span>
							</div>
							<div>
								Audits:{' '}
								<span className="text-foreground">{trace.auditCount}</span>
							</div>
							{trace.compactionCount > 0 && (
								<div>
									Compactions:{' '}
									<span className="text-foreground">
										{trace.compactionCount}
									</span>
								</div>
							)}
							<div>
								Tokens:{' '}
								<span className="text-foreground">
									{formatNumber(trace.totalTokens)}
								</span>
								{trace.reasoningTokens > 0 && (
									<span>
										{' '}
										({formatNumber(trace.reasoningTokens)} reasoning)
									</span>
								)}
							</div>
						</CardContent>
					</Card>
				</div>
			)}

			{trace && (trace.systemPrompt || trace.userPrompt) && (
				<Trace>
					{trace.systemPrompt && (
						<CollapsibleTextRow
							icon={<FileText />}
							title="System prompt"
							description={`${formatNumber(trace.systemPrompt.length)} chars`}
							content={trace.systemPrompt}
							markdown={false}
							forceExpanded={expandAll}
						/>
					)}
					{trace.userPrompt && (
						<CollapsibleTextRow
							icon={<FileText />}
							title={`Source prompt (${trace.worldPath || trace.title})`}
							description={`${formatNumber(trace.userPrompt.length)} chars`}
							content={trace.userPrompt}
							markdown={false}
							forceExpanded={expandAll}
						/>
					)}
				</Trace>
			)}

			{trace?.events.map((ev, idx) => {
				if (ev.kind === 'step') {
					return (
						<section key={ev.id} className="space-y-2.5">
							{idx > 0 && <Separator className="mb-5" />}
							<div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
								<div className="flex items-center gap-2">
									<span className="font-semibold text-foreground">
										Step {ev.step + 1}
									</span>
									<Badge
										variant={ev.phase === 'repair' ? 'secondary' : 'outline'}
									>
										{ev.phase}
									</Badge>
									{ev.at && <span>{formatTimeOnly(ev.at)}</span>}
									{ev.finishReason && (
										<Badge variant="outline">{ev.finishReason}</Badge>
									)}
								</div>
								{ev.usage && (
									<span>
										{formatNumber(ev.usage.totalTokens)} tokens
										{ev.usage.cacheReadTokens > 0 &&
											` (${formatNumber(ev.usage.cacheReadTokens)} cached)`}
									</span>
								)}
							</div>

							<Trace className="gap-2">
								{showThinking && ev.reasoning && (
									<CollapsibleTextRow
										icon={<Brain />}
										title={`Thought — ${ev.reasoning.replace(/\s+/g, ' ').slice(0, 80)}`}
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
										<EnrichToolRow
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
				}

				if (ev.kind === 'audit') {
					return (
						<section key={ev.id} className="space-y-2.5">
							{idx > 0 && <Separator className="mb-5" />}
							<div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
								<div className="flex items-center gap-2">
									<ShieldCheck className="size-3.5 text-foreground" />
									<span className="font-semibold text-foreground">
										Semantic Audit #{ev.pass}
									</span>
									<Badge variant={ev.passed ? 'secondary' : 'destructive'}>
										{ev.passed ? 'passed' : `${ev.issues.length} issue(s)`}
									</Badge>
									{ev.durationMs !== null && (
										<span>{formatDuration(ev.durationMs)}</span>
									)}
								</div>
								{ev.usage && (
									<span>{formatNumber(ev.usage.totalTokens)} tokens</span>
								)}
							</div>

							<Trace className="gap-2">
								{showThinking && ev.reasoning && (
									<CollapsibleTextRow
										icon={<Brain />}
										title="Audit reasoning"
										description={
											ev.usage && ev.usage.reasoningTokens > 0
												? `${formatNumber(ev.usage.reasoningTokens)} tokens`
												: undefined
										}
										content={ev.reasoning}
										forceExpanded={expandAll}
									/>
								)}
								{ev.issues.length > 0 && (
									<div className="space-y-1.5">
										{ev.issues.map((issue) => (
											<Alert
												key={`${issue.category}-${issue.location}-${issue.description.slice(0, 40)}`}
												variant="destructive"
											>
												<AlertCircle className="size-4" />
												<AlertDescription>
													<span className="font-mono font-medium">
														[{issue.category}] {issue.location}:
													</span>{' '}
													{issue.description}
												</AlertDescription>
											</Alert>
										))}
									</div>
								)}
							</Trace>
						</section>
					);
				}

				if (ev.kind === 'compact') {
					return (
						<section key={ev.id} className="space-y-2">
							{idx > 0 && <Separator className="mb-5" />}
							<Trace>
								{ev.summary ? (
									<CollapsibleTextRow
										icon={<Archive />}
										title={`Compacted ${ev.phase} context at step ${ev.step + 1} (${ev.olderMessages} → summary, kept ${ev.recentMessages})`}
										description={`${formatNumber(ev.inputTokens)} tokens`}
										content={ev.summary}
										forceExpanded={expandAll}
									/>
								) : (
									<TraceLine>
										<TraceIcon>
											<Archive />
										</TraceIcon>
										<TraceTitle>
											Compacted {ev.phase} context at step {ev.step + 1} (draft
											snapshot fallback)
										</TraceTitle>
										<TraceDescription>
											{formatNumber(ev.inputTokens)} tokens
										</TraceDescription>
									</TraceLine>
								)}
							</Trace>
						</section>
					);
				}

				if (ev.kind === 'complete') {
					return (
						<section key={ev.id} className="space-y-2">
							{idx > 0 && <Separator className="mb-5" />}
							<Alert>
								<CheckCircle2 className="size-4" />
								<AlertDescription className="space-y-1">
									<div>
										Wrote <code className="font-mono">{ev.outPath}</code> in{' '}
										{formatDuration(ev.elapsedMs)} ({ev.counts.sites} sites,{' '}
										{ev.counts.lore} lore, {ev.counts.home} home files,{' '}
										{ev.counts.pages} seed pages, external={ev.external}).
									</div>
									{ev.warnings.length > 0 && (
										<div className="text-xs text-muted-foreground">
											Warnings: {ev.warnings.join('; ')}
										</div>
									)}
								</AlertDescription>
							</Alert>
						</section>
					);
				}

				return (
					<section key={ev.id} className="space-y-2">
						{idx > 0 && <Separator className="mb-5" />}
						<Alert variant="destructive">
							<AlertCircle className="size-4" />
							<AlertDescription>{ev.message}</AlertDescription>
						</Alert>
					</section>
				);
			})}

			{live && (
				<section className="space-y-3">
					{(trace?.events.length ?? 0) > 0 && <Separator className="mb-5" />}
					<div className="flex items-center gap-2 text-xs font-mono text-muted-foreground">
						<Loader2 className="size-3.5 animate-spin text-foreground" />
						<span className="font-semibold text-foreground">
							{live.statusLine || 'Enriching...'}
						</span>
					</div>

					<Trace className="gap-2">
						{showThinking && live.thinking && (
							<Card className="bg-muted/30">
								<CardContent className="space-y-1.5 py-3">
									<div className="flex items-center gap-1.5 text-xs font-mono text-muted-foreground">
										<Brain className="size-3.5" />
										Thinking...
									</div>
									<div className="text-xs text-muted-foreground whitespace-pre-wrap font-mono max-h-60 overflow-y-auto">
										{live.thinking}
									</div>
								</CardContent>
							</Card>
						)}
						{showTools && live.pendingTool && (
							<TraceLine>
								<TraceIcon>
									<Loader2 className="animate-spin" />
								</TraceIcon>
								<TraceTitle className="font-mono text-xs">
									{live.pendingTool}
								</TraceTitle>
							</TraceLine>
						)}
						{live.text && (
							<Card className="mt-1">
								<CardContent>
									<MarkdownView content={live.text} />
								</CardContent>
							</Card>
						)}
					</Trace>
				</section>
			)}
		</div>
	);
}
