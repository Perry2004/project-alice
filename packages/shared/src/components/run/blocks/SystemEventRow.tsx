import {
	Database,
	FileX2,
	Globe,
	Loader2,
	ShieldBan,
	Sparkles,
	WandSparkles,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
	DecisionAction,
	DecisionSource,
	RenderedWorldPage,
	WorldActivityStage,
} from '../../../lib/types.ts';
import { formatDuration } from '../../../lib/utils.ts';
import { CodeBlock } from '../../CodeBlock.tsx';
import { HtmlPreview } from '../../preview/HtmlPreview.tsx';
import { Badge } from '../../ui/badge.tsx';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip.tsx';
import {
	TraceCollapsible,
	TraceCollapsibleContent,
	TraceCollapsibleTrigger,
	TraceDescription,
	TraceIcon,
	TraceLine,
	TraceTitle,
} from '../../ui/trace.tsx';

const STAGE_LABELS: Record<WorldActivityStage, string> = {
	fetching: 'fetching',
	routing: 'routing',
	augmenting: 'augmenting',
	generating: 'generating',
	mutating: 'mutating',
	searching: 'searching',
};

interface ParsedDecisionReason {
	probabilities?: string;
	fallback?: string;
}

const DECISION_REASON_RE =
	/^(?:choice=[^\s;]+|forced=[^\s;]+)(?:\s+conf=[\d.]+)?(?:\s+\[([^\]]+)\])?(?:;\s*selected\s+(.+))?$/;

function parseDecisionReason(reason?: string): ParsedDecisionReason | null {
	if (!reason) return null;
	const m = reason.trim().match(DECISION_REASON_RE);
	if (!m) return { fallback: reason.trim() };
	return {
		probabilities: m[1]?.replaceAll(',', ', '),
	};
}

function resolveBadge(
	action?: DecisionAction,
	source?: DecisionSource,
): { label: string; variant: 'outline' | 'destructive' } {
	if (source === 'cache') return { label: 'cached', variant: 'outline' };
	if (source === 'static') return { label: 'static', variant: 'outline' };
	switch (action) {
		case 'unreachable':
			return { label: 'blocked', variant: 'destructive' };
		case 'not_found':
			return { label: '404', variant: 'outline' };
		case 'generate':
			return { label: 'generated', variant: 'outline' };
		case 'augment':
			return { label: 'augmented', variant: 'outline' };
		default:
			return { label: 'passthrough', variant: 'outline' };
	}
}

function resolveIcon(
	running: boolean,
	action?: DecisionAction,
	source?: DecisionSource,
) {
	if (running) {
		return (
			<Loader2
				className="animate-spin text-wonderland-indigo"
				strokeWidth={1.75}
			/>
		);
	}
	if (source === 'cache' || source === 'static') {
		return <Database className="text-wonderland-teal" strokeWidth={1.75} />;
	}
	switch (action) {
		case 'unreachable':
			return <ShieldBan strokeWidth={1.75} />;
		case 'not_found':
			return <FileX2 strokeWidth={1.75} />;
		case 'generate':
			return <Sparkles className="text-wonderland-gold" strokeWidth={1.75} />;
		case 'augment':
			return (
				<WandSparkles className="text-wonderland-gold" strokeWidth={1.75} />
			);
		default:
			return <Globe className="text-wonderland-teal" strokeWidth={1.75} />;
	}
}

export function SystemEventRow({
	method,
	url,
	running = false,
	stage,
	action,
	source,
	durationMs,
	reason,
	page,
	forceExpanded,
}: {
	method: string;
	url: string;
	running?: boolean;
	stage?: WorldActivityStage;
	action?: DecisionAction;
	source?: DecisionSource;
	durationMs?: number;
	reason?: string;
	page?: RenderedWorldPage;
	forceExpanded?: boolean | null;
}) {
	const [open, setOpen] = useState(Boolean(forceExpanded));

	useEffect(() => {
		if (forceExpanded !== undefined && forceExpanded !== null) {
			setOpen(forceExpanded);
		}
	}, [forceExpanded]);

	const badge = running
		? {
				label: stage ? STAGE_LABELS[stage] : 'processing',
				variant: 'outline' as const,
			}
		: resolveBadge(action, source);

	const canExpand = !running && Boolean(page || reason || source);
	const status = !running && action === 'unreachable' ? 'error' : undefined;

	const headerContent = (
		<>
			<TraceIcon>{resolveIcon(running, action, source)}</TraceIcon>
			<TraceTitle className="font-mono text-xs min-w-0 flex items-center gap-1.5">
				<Badge
					variant={badge.variant}
					className="font-mono text-[10px] px-1.5 py-0 h-4 shrink-0"
				>
					{badge.label}
				</Badge>
				<span className="text-muted-foreground shrink-0">{method}</span>
				<span className="truncate text-foreground">{url}</span>
			</TraceTitle>
			<TraceDescription className="font-mono text-xs shrink-0 ml-2">
				{running
					? 'host'
					: durationMs !== undefined
						? formatDuration(durationMs)
						: ''}
			</TraceDescription>
		</>
	);

	const line = <TraceLine status={status}>{headerContent}</TraceLine>;

	if (!canExpand) {
		return <div className="min-w-0 w-full">{line}</div>;
	}

	const parsedReason = parseDecisionReason(reason);
	const metaItems: React.ReactNode[] = [];
	metaItems.push(
		parsedReason?.probabilities ? (
			<Tooltip key="decision">
				<TooltipTrigger
					render={
						<span className="underline decoration-dotted underline-offset-2 cursor-default" />
					}
				>
					{badge.label}
				</TooltipTrigger>
				<TooltipContent className="font-mono text-xs">
					{parsedReason.probabilities}
				</TooltipContent>
			</Tooltip>
		) : (
			<span key="decision">{badge.label}</span>
		),
	);
	if (parsedReason?.fallback) {
		metaItems.push(<span key="reason">{parsedReason.fallback}</span>);
	}

	const isHtml = Boolean(page?.contentType.toLowerCase().includes('html'));

	return (
		<TraceCollapsible open={open} onOpenChange={setOpen}>
			<TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
			<TraceCollapsibleContent>
				<div className="space-y-2.5 pt-1">
					{!isHtml && (
						<div className="text-xs font-mono text-foreground break-all select-all">
							{url}
						</div>
					)}
					{metaItems.length > 0 && (
						<div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-mono text-muted-foreground">
							{metaItems.map((item, idx) => (
								<span key={idx} className="inline-flex items-center gap-1.5">
									{idx > 0 && <span className="opacity-50">·</span>}
									{item}
								</span>
							))}
						</div>
					)}
					{page?.summary && page.origin !== 'passthrough' && (
						<p className="text-xs text-muted-foreground leading-relaxed">
							{page.summary}
						</p>
					)}
					{page &&
						(isHtml ? (
							<HtmlPreview
								html={page.body}
								url={page.url}
								title={page.title}
								heightClass="h-65"
								badge={page.origin}
							/>
						) : (
							<CodeBlock
								code={page.body}
								language={
									page.contentType.includes('json') ? 'json' : 'plaintext'
								}
								defaultWrap={true}
								maxHeightClass="max-h-90"
							/>
						))}
				</div>
			</TraceCollapsibleContent>
		</TraceCollapsible>
	);
}
