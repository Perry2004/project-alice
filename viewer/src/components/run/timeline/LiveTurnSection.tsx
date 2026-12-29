import { Brain, Loader2, RotateCw, User } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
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
import { parseLiveToolResult } from '@/lib/parsers/parseRun';
import type {
	ActiveRunState,
	ImageAttachment,
	LiveToolItem,
	LiveTurnSnapshot,
	LiveWorldEvent,
	RenderedWorldPage,
	ToolBlock,
} from '@/lib/types';
import { formatDuration, formatErrorMessage } from '@/lib/utils';
import { MarkdownView } from '../../MarkdownView.tsx';
import { SystemEventRow } from '../blocks/SystemEventRow.tsx';
import { ToolSection } from '../blocks/ToolSection.tsx';

function toToolBlock(
	tool: LiveToolItem,
	pagesByUrl?: ReadonlyMap<string, RenderedWorldPage>,
): ToolBlock {
	const args = tool.args ?? {};
	return {
		type: 'tool',
		id: `live-tool-${tool.id}`,
		toolCallId: tool.id,
		name: tool.name,
		arguments: args,
		summary: tool.summary,
		result:
			tool.status === 'running'
				? null
				: parseLiveToolResult({
						toolCallId: tool.id,
						toolName: tool.name,
						toolArgs: args,
						rawResult: tool.result,
						isError: tool.status === 'error',
						durationMs: tool.durationMs,
						pagesByUrl,
					}),
	};
}

function LiveThinkingBlock({
	text,
	isStreaming,
	forceExpanded,
}: {
	text: string;
	isStreaming: boolean;
	forceExpanded: boolean | null;
}) {
	const [open, setOpen] = useState(isStreaming || Boolean(forceExpanded));

	useEffect(() => {
		if (forceExpanded !== null) setOpen(forceExpanded);
	}, [forceExpanded]);

	return (
		<TraceCollapsible open={open} onOpenChange={setOpen}>
			<TraceCollapsibleTrigger>
				<TraceLine>
					<TraceIcon>
						<Brain className="text-wonderland-indigo" strokeWidth={1.75} />
					</TraceIcon>
					<TraceTitle>
						{isStreaming ? 'Thinking...' : 'Thought'}
						{!open && text
							? ` -- ${text.replace(/\*\*/g, '').replace(/\s+/g, ' ').slice(0, 80)}`
							: ''}
					</TraceTitle>
				</TraceLine>
			</TraceCollapsibleTrigger>
			<TraceCollapsibleContent>
				<div className="py-1 text-xs text-muted-foreground whitespace-pre-wrap font-mono max-h-60 overflow-y-auto">
					{text}
				</div>
			</TraceCollapsibleContent>
		</TraceCollapsible>
	);
}

export function LiveTurnSection({
	liveState,
	liveTurn,
	hideUserPrompt = false,
	showDivider,
	showThinking,
	showTools,
	showSystem,
	forceExpanded = null,
	onZoomImage,
	pagesByUrl,
}: {
	liveState: ActiveRunState | null;
	liveTurn: LiveTurnSnapshot;
	hideUserPrompt?: boolean;
	showDivider: boolean;
	showThinking: boolean;
	showTools: boolean;
	showSystem: boolean;
	forceExpanded?: boolean | null;
	onZoomImage: (img: ImageAttachment) => void;
	pagesByUrl?: ReadonlyMap<string, RenderedWorldPage>;
}) {
	const isWorking =
		liveState?.status === 'booting' || liveState?.status === 'running';

	const toolsById = useMemo(() => {
		const map = new Map<string, LiveToolItem>();
		for (const tool of liveTurn.tools) map.set(tool.id, tool);
		return map;
	}, [liveTurn.tools]);

	const worldEventsById = useMemo(() => {
		const map = new Map<string, LiveWorldEvent>();
		for (const ev of liveTurn.worldEvents) map.set(ev.id, ev);
		return map;
	}, [liveTurn.worldEvents]);

	const worldEventsByToolId = useMemo(() => {
		const map = new Map<string, LiveWorldEvent[]>();
		for (const ev of liveTurn.worldEvents) {
			if (!ev.toolCallId) continue;
			const bucket = map.get(ev.toolCallId);
			if (bucket) {
				bucket.push(ev);
			} else {
				map.set(ev.toolCallId, [ev]);
			}
		}
		return map;
	}, [liveTurn.worldEvents]);

	const renderWorldRow = (ev: LiveWorldEvent) => (
		<SystemEventRow
			key={`world-${ev.id}`}
			method={ev.method}
			url={ev.url}
			running={ev.status === 'running'}
			stage={ev.stage}
			action={ev.action}
			source={ev.source}
			durationMs={ev.durationMs}
			reason={ev.reason}
			page={ev.status === 'done' ? pagesByUrl?.get(ev.url) : undefined}
			forceExpanded={forceExpanded}
		/>
	);

	return (
		<section className="space-y-3">
			{showDivider && <Separator className="mb-6" />}
			{!hideUserPrompt && liveTurn.userPrompt && (
				<div className="space-y-2">
					<div className="flex items-center gap-2 text-xs font-mono text-muted-foreground">
						<User
							className="size-3.5 text-wonderland-indigo"
							strokeWidth={1.75}
						/>
						<span className="font-semibold text-foreground">User</span>
					</div>
					<Card className="border-primary/20 bg-secondary/45 dark:bg-secondary/35">
						<CardContent>
							<p className="text-sm leading-relaxed whitespace-pre-wrap">
								{liveTurn.userPrompt}
							</p>
						</CardContent>
					</Card>
				</div>
			)}

			{isWorking && (
				<div className="flex items-center gap-2 text-xs font-mono text-muted-foreground">
					<Loader2
						className="size-3.5 animate-spin text-wonderland-indigo"
						strokeWidth={1.75}
					/>
					<span className="font-semibold text-foreground">
						{liveState.status === 'booting'
							? 'Booting VM...'
							: 'Assistant (streaming)'}
					</span>
				</div>
			)}

			<Trace className="gap-2">
				{liveTurn.blocks.map((block, idx) => {
					if (block.type === 'thinking') {
						if (!showThinking || !block.text) return null;
						const isLatestBlock = idx === liveTurn.blocks.length - 1;
						return (
							<LiveThinkingBlock
								key={block.id}
								text={block.text}
								isStreaming={isWorking && isLatestBlock}
								forceExpanded={forceExpanded}
							/>
						);
					}

					if (block.type === 'text') {
						if (!block.text) return null;
						return (
							<Card key={block.id} className="mt-1">
								<CardContent>
									<MarkdownView content={block.text} />
								</CardContent>
							</Card>
						);
					}

					if (block.type === 'world') {
						if (!showSystem) return null;
						const ev = worldEventsById.get(block.worldId);
						return ev ? renderWorldRow(ev) : null;
					}

					const tool = toolsById.get(block.toolId);
					if (!tool) return null;
					const childEvents = worldEventsByToolId.get(tool.id) ?? [];

					if (!showTools) {
						if (!showSystem || childEvents.length === 0) return null;
						return (
							<div
								key={block.id}
								className="flex flex-col w-full min-w-0 gap-1.5"
							>
								{childEvents.map(renderWorldRow)}
							</div>
						);
					}

					return (
						<div
							key={block.id}
							className="flex flex-col w-full min-w-0 gap-1.5"
						>
							{tool.status === 'running' ? (
								<div className="min-w-0 w-full">
									<TraceLine>
										<TraceIcon>
											<Loader2
												className="animate-spin text-wonderland-indigo"
												strokeWidth={1.75}
											/>
										</TraceIcon>
										<TraceTitle className="font-mono text-xs min-w-0 truncate">
											<span className="font-medium text-foreground">
												{tool.name}
											</span>
											{tool.summary && (
												<span className="ml-1.5 text-muted-foreground">
													{tool.summary}
												</span>
											)}
										</TraceTitle>
										<TraceDescription className="font-mono text-xs shrink-0 ml-2">
											running
										</TraceDescription>
									</TraceLine>
								</div>
							) : (
								<ToolSection
									block={toToolBlock(tool, pagesByUrl)}
									forceExpanded={forceExpanded}
									onZoomImage={onZoomImage}
								/>
							)}
							{showSystem && childEvents.length > 0 && (
								<div className="ml-2 pl-4 border-l border-border/60 flex flex-col min-w-0 gap-1.5">
									{childEvents.map(renderWorldRow)}
								</div>
							)}
						</div>
					);
				})}

				{liveTurn.retry && (
					<div className="min-w-0 w-full">
						<TraceLine status="error">
							<TraceIcon>
								<RotateCw className="animate-spin" strokeWidth={1.75} />
							</TraceIcon>
							<TraceTitle className="font-mono text-xs min-w-0 truncate">
								Retrying ({liveTurn.retry.attempt}
								{liveTurn.retry.maxAttempts
									? `/${liveTurn.retry.maxAttempts}`
									: ''}
								)
								{liveTurn.retry.delayMs !== undefined
									? ` in ${formatDuration(liveTurn.retry.delayMs)}`
									: ''}
								{liveTurn.retry.errorMessage
									? ` — ${formatErrorMessage(liveTurn.retry.errorMessage)}`
									: ''}
							</TraceTitle>
						</TraceLine>
					</div>
				)}
			</Trace>
		</section>
	);
}
