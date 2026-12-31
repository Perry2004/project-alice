import { AlertCircle, Check, Link2 } from 'lucide-react';
import { useState } from 'react';
import type {
	DecisionRecord,
	ImageAttachment,
	RunTrace,
	ToolBlock,
	Turn,
} from '../../../lib/types.ts';
import {
	cn,
	formatDuration,
	formatErrorMessage,
	formatNumber,
	formatTimeOnly,
} from '../../../lib/utils.ts';
import { MarkdownView } from '../../MarkdownView.tsx';
import { Alert, AlertDescription } from '../../ui/alert.tsx';
import { Badge } from '../../ui/badge.tsx';
import { Button } from '../../ui/button.tsx';
import { Card, CardContent } from '../../ui/card.tsx';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip.tsx';
import { Trace } from '../../ui/trace.tsx';
import { ImageThumbnails } from '../blocks/ImageThumbnails.tsx';
import { SystemEventRow } from '../blocks/SystemEventRow.tsx';
import { ThinkingSection } from '../blocks/ThinkingSection.tsx';
import { ToolSection } from '../blocks/ToolSection.tsx';
import { TurnDivider } from './Prompt.tsx';
import { mapTurnDecisionsToTools } from './runDecisionMapping.ts';

type WorldPage = NonNullable<RunTrace['worldState']>['pages'][number];

function resolveDecisionPage(
	decision: DecisionRecord,
	pagesByUrl: Map<string, WorldPage>,
): WorldPage | undefined {
	if (decision.response) {
		let host = '';
		try {
			host = new URL(decision.url).hostname.toLowerCase();
		} catch {
			host = '';
		}
		return {
			url: decision.url,
			host,
			isPrivate: false,
			status: decision.response.status,
			contentType: decision.response.contentType,
			title: decision.response.title,
			body: decision.response.body,
			origin: decision.response.origin,
			summary: decision.response.summary ?? '',
			facts: [],
			links: [],
		};
	}
	if (decision.method !== 'GET' && decision.method !== 'HEAD') {
		return undefined;
	}
	return pagesByUrl.get(decision.url);
}

interface TurnSectionProps {
	turn: Turn;
	showDivider: boolean;
	showThinking: boolean;
	showTools: boolean;
	showSystem: boolean;
	forceExpanded: boolean | null;
	turnDecisions: DecisionRecord[];
	timing?: { guestMs: number; realMs: number; pausedMs: number };
	pagesByUrl: Map<string, WorldPage>;
	onZoomImage: (img: ImageAttachment) => void;
	anchorId?: string;
	highlighted?: boolean;
	showAnchorLink?: boolean;
	getStepUrl?: (turnIndex: number) => string;
	onSelectStep?: (turnIndex: number) => void;
}

export function TurnSection({
	turn,
	showDivider,
	showThinking,
	showTools,
	showSystem,
	forceExpanded,
	turnDecisions,
	timing,
	pagesByUrl,
	onZoomImage,
	anchorId,
	highlighted = false,
	showAnchorLink = false,
	getStepUrl,
	onSelectStep,
}: TurnSectionProps) {
	const [copiedLink, setCopiedLink] = useState(false);
	const effectiveExpanded = highlighted ? true : forceExpanded;
	const visibleBlocks = turn.blocks.filter((b) => {
		if (b.type === 'thinking' && !showThinking) return false;
		if (b.type === 'tool' && !showTools) return false;
		return true;
	});
	const turnToolBlocks = turn.blocks.filter(
		(b): b is ToolBlock => b.type === 'tool',
	);
	const { byToolId: decisionsByToolId, unmapped: unmappedDecisions } =
		mapTurnDecisionsToTools(turnToolBlocks, turnDecisions);
	const trailingDecisions = showTools ? unmappedDecisions : turnDecisions;
	const failed = turn.stopReason === 'error' || turn.stopReason === 'aborted';

	async function handleCopyAnchor() {
		if (!anchorId || typeof window === 'undefined') return;
		const url = getStepUrl
			? getStepUrl(turn.index)
			: `${window.location.origin}${window.location.pathname}#${anchorId}`;
		try {
			await navigator.clipboard.writeText(url);
		} catch {
			// clipboard unavailable
		}
		if (onSelectStep) {
			onSelectStep(turn.index);
		} else {
			window.history.replaceState(null, '', `#${anchorId}`);
		}
		setCopiedLink(true);
		setTimeout(() => setCopiedLink(false), 1500);
	}

	return (
		<section
			id={anchorId}
			className={cn(
				'space-y-3 scroll-mt-24 transition-all duration-300',
				highlighted &&
					'rounded-xl bg-wonderland-gold/8 ring-1 ring-wonderland-gold/55 p-4 -mx-4 shadow-sm',
			)}
		>
			{showDivider && !highlighted && <TurnDivider />}
			<div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
				<div className="flex flex-wrap items-center gap-2">
					<span className="font-serif text-base font-semibold text-foreground">
						Turn {turn.index}
					</span>
					{turn.timestamp && <span>{formatTimeOnly(turn.timestamp)}</span>}
					{showAnchorLink && anchorId && (
						<Button
							type="button"
							variant="ghost"
							size="xs"
							onClick={handleCopyAnchor}
							aria-label={`Copy link to Turn ${turn.index}`}
							className="h-5 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
						>
							{copiedLink ? (
								<>
									<Check className="size-3 text-wonderland-teal" />
									<span>Copied</span>
								</>
							) : (
								<>
									<Link2 className="size-3" />
									<span>#{anchorId}</span>
								</>
							)}
						</Button>
					)}
					{turn.stopReason &&
						turn.stopReason !== 'stop' &&
						turn.stopReason !== 'toolUse' && (
							<Badge variant="outline">{turn.stopReason}</Badge>
						)}
				</div>
				<div className="flex items-center gap-3">
					{timing ? (
						<Tooltip>
							<TooltipTrigger render={<span className="cursor-default" />}>
								{formatDuration(timing.guestMs)} VM /{' '}
								{formatDuration(timing.realMs)} real
							</TooltipTrigger>
							<TooltipContent className="font-mono text-xs">
								In-VM: {formatDuration(timing.guestMs)} · Real:{' '}
								{formatDuration(timing.realMs)} · Paused:{' '}
								{formatDuration(timing.pausedMs)}
							</TooltipContent>
						</Tooltip>
					) : turn.durationMs !== null ? (
						<span>{formatDuration(turn.durationMs)}</span>
					) : null}
					{turn.usage &&
						(turn.usage.cacheRead > 0 ? (
							<Tooltip>
								<TooltipTrigger
									render={
										<span className="cursor-default underline decoration-dotted underline-offset-2" />
									}
								>
									{formatNumber(turn.usage.totalTokens)} tokens
								</TooltipTrigger>
								<TooltipContent className="font-mono text-xs">
									{formatNumber(turn.usage.cacheRead)} cached
								</TooltipContent>
							</Tooltip>
						) : (
							<span>{formatNumber(turn.usage.totalTokens)} tokens</span>
						))}
				</div>
			</div>

			<Trace className="gap-2.5">
				{failed && (
					<Alert variant="destructive">
						<AlertCircle strokeWidth={1.75} />
						<AlertDescription>
							{formatErrorMessage(turn.errorMessage)}
						</AlertDescription>
					</Alert>
				)}
				{visibleBlocks.map((block) => {
					if (block.type === 'thinking') {
						return (
							<ThinkingSection
								key={block.id}
								block={block}
								forceExpanded={effectiveExpanded}
							/>
						);
					}
					if (block.type === 'tool') {
						const toolDecisions = decisionsByToolId.get(block.id) ?? [];
						return (
							<div
								key={block.id}
								className="flex flex-col w-full min-w-0 gap-1.5"
							>
								<ToolSection
									block={block}
									forceExpanded={effectiveExpanded}
									onZoomImage={onZoomImage}
								/>
								{showSystem && toolDecisions.length > 0 && (
									<div className="ml-2 pl-4 border-l border-border/60 flex flex-col min-w-0 gap-1.5">
										{toolDecisions.map((d, idx) => (
											<SystemEventRow
												key={`${block.id}-sys-${d.at}-${idx}`}
												method={d.method}
												url={d.url}
												action={d.action}
												source={d.source}
												durationMs={d.durationMs}
												reason={d.reason}
												page={resolveDecisionPage(d, pagesByUrl)}
												forceExpanded={effectiveExpanded}
											/>
										))}
									</div>
								)}
							</div>
						);
					}
					if (block.type === 'image') {
						return (
							<ImageThumbnails
								key={block.id}
								images={[block.image]}
								onZoom={onZoomImage}
							/>
						);
					}
					return (
						<Card key={block.id} className="mt-1">
							<CardContent>
								<MarkdownView content={block.text} />
							</CardContent>
						</Card>
					);
				})}
				{showSystem &&
					trailingDecisions.map((d, idx) => (
						<SystemEventRow
							key={`${turn.id}-sys-${d.at}-${idx}`}
							method={d.method}
							url={d.url}
							action={d.action}
							source={d.source}
							durationMs={d.durationMs}
							reason={d.reason}
							page={resolveDecisionPage(d, pagesByUrl)}
							forceExpanded={forceExpanded}
						/>
					))}
			</Trace>
		</section>
	);
}
