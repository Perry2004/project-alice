import { useMutation } from '@tanstack/react-query';
import {
	AlertCircle,
	Brain,
	Clock,
	Code2,
	Cpu,
	Eye,
	FileCode,
	Globe,
	Layers,
	Loader2,
	Power,
	Send,
	Sparkles,
	Square,
	Terminal,
	Trash2,
	User,
	Wrench,
	ZoomIn,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from '@/components/ui/card';
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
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
import { abortRun, endRun, sendRunMessage } from '@/lib/api';
import type {
	ActiveRunState,
	ImageAttachment,
	LiveTurnSnapshot,
	RenderedWorldPage,
	RunTrace,
	ThinkingBlock,
	ToolBlock,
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

interface RunViewProps {
	trace: RunTrace;
	activeRun: ActiveRunState | null;
	onOpenBundle: (worldName: string) => void;
	onRunUpdated: () => void;
	onDeleteRun: (runId: string) => void;
}

const EMPTY_LIVE_TURN: LiveTurnSnapshot = {
	userPrompt: null,
	thinking: '',
	text: '',
	tools: [],
};

function summarizeToolArgs(
	name: string,
	args: Record<string, unknown> | undefined,
): string {
	if (!args) return '';
	if (name === 'bash' && typeof args.command === 'string') {
		return args.command.replace(/\s+/g, ' ').slice(0, 80);
	}
	for (const key of ['path', 'file_path', 'url', 'query']) {
		const val = args[key];
		if (typeof val === 'string' && val.trim()) {
			return val.slice(0, 80);
		}
	}
	return '';
}

function ImageThumbnails({
	images,
	onZoom,
}: {
	images: ImageAttachment[];
	onZoom: (img: ImageAttachment) => void;
}) {
	if (images.length === 0) return null;
	return (
		<div className="flex flex-wrap gap-3">
			{images.map((img, idx) => (
				<Button
					key={`${img.mimeType}-${img.src.slice(0, 64)}`}
					variant="outline"
					onClick={() => onZoom(img)}
					className="group relative h-auto p-0 overflow-hidden cursor-zoom-in"
				>
					<img
						src={img.src}
						alt={img.alt ?? `Attachment ${idx + 1}`}
						className="max-h-48 max-w-xs object-contain block"
					/>
					<Badge
						variant="default"
						className="absolute bottom-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity"
					>
						<ZoomIn className="size-3" />
						Zoom
					</Badge>
				</Button>
			))}
		</div>
	);
}

function ThinkingSection({
	block,
	forceExpanded,
}: {
	block: ThinkingBlock;
	forceExpanded: boolean | null;
}) {
	const hasText = Boolean(block.thinking && block.thinking.trim().length > 0);
	const [open, setOpen] = useState(false);

	useEffect(() => {
		if (forceExpanded !== null) {
			setOpen(forceExpanded);
		}
	}, [forceExpanded]);

	if (!hasText) {
		return (
			<TraceLine>
				<TraceIcon>
					<Brain />
				</TraceIcon>
				<TraceTitle>Thinking (not captured)</TraceTitle>
				{block.reasoningTokens > 0 && (
					<TraceDescription>
						{formatNumber(block.reasoningTokens)} tokens
					</TraceDescription>
				)}
			</TraceLine>
		);
	}

	return (
		<TraceCollapsible open={open} onOpenChange={setOpen}>
			<TraceCollapsibleTrigger>
				<TraceLine>
					<TraceIcon>
						<Brain />
					</TraceIcon>
					<TraceTitle>
						Thought
						{!open && block.thinking
							? ` — ${block.thinking.replace(/\*\*/g, '').replace(/\s+/g, ' ').slice(0, 80)}`
							: ''}
					</TraceTitle>
					{block.reasoningTokens > 0 && (
						<TraceDescription>
							{formatNumber(block.reasoningTokens)} tokens
						</TraceDescription>
					)}
				</TraceLine>
			</TraceCollapsibleTrigger>
			<TraceCollapsibleContent>
				<div className="py-1 text-foreground">
					<MarkdownView content={block.thinking ?? ''} />
				</div>
			</TraceCollapsibleContent>
		</TraceCollapsible>
	);
}

function ToolSection({
	block,
	forceExpanded,
	onZoomImage,
}: {
	block: ToolBlock;
	forceExpanded: boolean | null;
	onZoomImage: (img: ImageAttachment) => void;
}) {
	const hasRichOutput =
		(block.result?.htmlDocs.length ?? 0) > 0 ||
		(block.result?.images.length ?? 0) > 0;
	const [open, setOpen] = useState(hasRichOutput);
	const [viewMode, setViewMode] = useState<'rendered' | 'raw'>('rendered');

	useEffect(() => {
		if (forceExpanded !== null) {
			setOpen(forceExpanded);
		}
	}, [forceExpanded]);

	const res = block.result;
	const isError = res?.isError ?? false;
	const metaParts = [
		res && res.htmlDocs.length > 0 ? `${res.htmlDocs.length} HTML` : null,
		res && res.images.length > 0 ? `${res.images.length} img` : null,
		res?.durationMs != null ? formatDuration(res.durationMs) : null,
		!res ? 'no result' : isError ? 'error' : null,
	].filter(Boolean);

	return (
		<TraceCollapsible open={open} onOpenChange={setOpen}>
			<TraceCollapsibleTrigger>
				<TraceLine status={isError ? 'error' : undefined}>
					<TraceIcon>
						{block.name === 'bash' ? <Terminal /> : <FileCode />}
					</TraceIcon>
					<TraceTitle className="font-mono text-xs">
						<span className="font-medium text-foreground">{block.name}</span>
						{block.summary && (
							<span className="ml-1.5 text-muted-foreground">
								{block.summary}
							</span>
						)}
					</TraceTitle>
					{metaParts.length > 0 && (
						<TraceDescription className="font-mono text-xs">
							{metaParts.join(' · ')}
						</TraceDescription>
					)}
				</TraceLine>
			</TraceCollapsibleTrigger>

			<TraceCollapsibleContent>
				<div className="space-y-3 py-1.5 text-foreground">
					<div className="space-y-1.5">
						<div className="text-xs font-medium text-muted-foreground">
							Arguments
						</div>
						{block.name === 'bash' &&
						typeof block.arguments.command === 'string' ? (
							<CodeBlock
								code={block.arguments.command}
								language="bash"
								defaultWrap={true}
								maxHeightClass="max-h-45"
							/>
						) : (
							<CodeBlock
								code={JSON.stringify(block.arguments, null, 2)}
								language="json"
								defaultWrap={true}
								maxHeightClass="max-h-45"
							/>
						)}
					</div>

					{res && (
						<div className="space-y-2">
							<div className="flex items-center justify-between gap-2">
								<div className="text-xs font-medium text-muted-foreground">
									Output
								</div>
								<Tabs
									value={viewMode}
									onValueChange={(v) => setViewMode(v as 'rendered' | 'raw')}
								>
									<TabsList>
										<TabsTrigger value="rendered">
											<Eye className="size-3.5" />
											Rendered
										</TabsTrigger>
										<TabsTrigger value="raw">
											<Code2 className="size-3.5" />
											Raw
										</TabsTrigger>
									</TabsList>
								</Tabs>
							</div>

							{viewMode === 'raw' ? (
								<CodeBlock
									code={res.rawText || '(empty output)'}
									language="plaintext"
									defaultWrap={false}
									maxHeightClass="max-h-95"
								/>
							) : (
								<div className="space-y-3">
									<ImageThumbnails images={res.images} onZoom={onZoomImage} />

									{res.htmlDocs.length > 0 ? (
										<div className="space-y-3">
											{res.htmlDocs.map((doc) => (
												<HtmlPreview
													key={doc.offset}
													html={doc.html}
													url={doc.url}
													title={doc.title}
													heightClass="h-65"
													badge={
														doc.matchedWorldPage ? 'world.json' : undefined
													}
												/>
											))}
										</div>
									) : res.kind === 'json' ||
										res.kind === 'yaml' ||
										res.kind === 'code' ? (
										<CodeBlock
											code={res.rawText}
											language={res.language}
											defaultWrap={true}
											maxHeightClass="max-h-95"
										/>
									) : res.rawText.trim().length > 0 ? (
										<CodeBlock
											code={res.rawText}
											language="plaintext"
											defaultWrap={false}
											maxHeightClass="max-h-90"
										/>
									) : res.images.length === 0 ? (
										<div className="text-xs text-muted-foreground italic">
											(empty output)
										</div>
									) : null}
								</div>
							)}
						</div>
					)}
				</div>
			</TraceCollapsibleContent>
		</TraceCollapsible>
	);
}

function WorldPagesPanel({
	pages,
	trace,
}: {
	pages: RenderedWorldPage[];
	trace: RunTrace;
}) {
	const [selectedUrl, setSelectedUrl] = useState<string>(pages[0]?.url ?? '');

	useEffect(() => {
		if (!pages.some((p) => p.url === selectedUrl)) {
			setSelectedUrl(pages[0]?.url ?? '');
		}
	}, [pages, selectedUrl]);

	const active = pages.find((p) => p.url === selectedUrl) ?? pages[0] ?? null;
	const ws = trace.worldState;

	if (!ws) {
		return (
			<Alert>
				<Globe className="size-4" />
				<AlertDescription>
					No paired <code className="font-mono">.world.json</code> state found
					for this run.
				</AlertDescription>
			</Alert>
		);
	}

	const originLabel = (origin: RenderedWorldPage['origin']) =>
		origin === 'seed'
			? 'Seed'
			: origin === 'passthrough'
				? 'Passthrough'
				: origin === 'augment'
					? 'Augment'
					: 'Generated';

	return (
		<div className="space-y-6">
			{ws.events.length > 0 && (
				<Card>
					<CardHeader>
						<CardTitle>Mutation Events ({ws.events.length})</CardTitle>
						<CardDescription>
							Stateful POST/API mutations recorded during the run
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-2 text-xs">
						{ws.events.map((ev) => (
							<div
								key={ev.id}
								className="rounded-md border px-3 py-2 flex flex-col gap-1"
							>
								<div className="flex items-center justify-between gap-2 font-mono">
									<span>
										{ev.method} {ev.url}
									</span>
									<span className="text-muted-foreground">{ev.at}</span>
								</div>
								<div className="text-muted-foreground">{ev.summary}</div>
							</div>
						))}
					</CardContent>
				</Card>
			)}

			{ws.decisions.length > 0 && (
				<Card>
					<CardHeader>
						<CardTitle>Routing Decisions ({ws.decisions.length})</CardTitle>
					</CardHeader>
					<CardContent className="max-h-48 overflow-y-auto space-y-1.5 text-xs font-mono">
						{ws.decisions.map((d, idx) => (
							<div
								key={`${d.at}-${d.url}-${idx}`}
								className="flex items-center justify-between gap-2 border-b last:border-b-0 pb-1"
							>
								<span className="truncate">
									[{d.action}/{d.source}] {d.method} {d.url}
								</span>
								<span className="text-muted-foreground shrink-0">
									{d.durationMs}ms
								</span>
							</div>
						))}
					</CardContent>
				</Card>
			)}

			<div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6 items-start">
				<Card className="gap-0 py-0 self-start lg:sticky lg:top-4">
					<div className="px-4 py-3 border-b bg-muted/40 text-xs font-medium text-muted-foreground flex items-center justify-between">
						<span>Pages ({pages.length})</span>
						<span className="font-mono">{ws.coldRenders} cold</span>
					</div>
					<div className="max-h-135 overflow-y-auto divide-y">
						{pages.map((page) => {
							const isSelected = page.url === active?.url;
							return (
								<Button
									key={page.url}
									variant={isSelected ? 'secondary' : 'ghost'}
									onClick={() => setSelectedUrl(page.url)}
									className="w-full h-auto flex-col items-start gap-1 rounded-none px-4 py-3 text-left font-normal"
								>
									<div className="w-full flex items-center justify-between gap-2">
										<span className="font-mono text-xs font-medium truncate">
											{page.host || page.url}
										</span>
										<div className="flex items-center gap-1.5 shrink-0">
											<Badge
												variant={
													page.origin !== 'seed' ? 'secondary' : 'outline'
												}
											>
												{originLabel(page.origin)}
											</Badge>
											<span className="font-mono text-xs text-muted-foreground">
												{page.status}
											</span>
										</div>
									</div>
									<span className="w-full font-mono text-xs text-muted-foreground truncate">
										{page.url}
									</span>
								</Button>
							);
						})}
					</div>
				</Card>

				{active && (
					<div className="space-y-4 min-w-0">
						{active.contentType.toLowerCase().includes('html') ? (
							<HtmlPreview
								html={active.body}
								url={active.url}
								badge={originLabel(active.origin)}
							/>
						) : (
							<CodeBlock
								code={active.body}
								language={
									active.contentType.includes('json') ? 'json' : 'plaintext'
								}
								defaultWrap={true}
							/>
						)}

						{(active.summary ||
							active.facts.length > 0 ||
							active.links.length > 0) && (
							<Card>
								<CardHeader className="flex flex-row items-center justify-between gap-2">
									<CardTitle>Continuity Record</CardTitle>
									<Badge variant="outline" className="font-mono">
										{active.contentType}
									</Badge>
								</CardHeader>
								<CardContent className="text-sm">
									{active.summary && (
										<p className="text-foreground leading-relaxed">
											{active.summary}
										</p>
									)}
									{active.facts.length > 0 && (
										<div className="space-y-1.5">
											<div className="text-xs font-medium text-muted-foreground">
												Facts
											</div>
											<ul className="list-disc pl-5 space-y-1 text-sm">
												{active.facts.map((fact) => (
													<li key={fact}>{fact}</li>
												))}
											</ul>
										</div>
									)}
									{active.links.length > 0 && (
										<div className="space-y-1.5">
											<div className="text-xs font-medium text-muted-foreground">
												Links
											</div>
											<div className="flex flex-wrap gap-1.5">
												{active.links.map((link) => (
													<Button
														key={link}
														variant="outline"
														size="xs"
														className="font-mono"
														onClick={() => {
															if (pages.some((p) => p.url === link)) {
																setSelectedUrl(link);
															}
														}}
													>
														{link}
													</Button>
												))}
											</div>
										</div>
									)}
								</CardContent>
							</Card>
						)}
					</div>
				)}
			</div>
		</div>
	);
}

export function RunView({
	trace,
	activeRun,
	onOpenBundle,
	onRunUpdated,
	onDeleteRun,
}: RunViewProps) {
	const [showThinking, setShowThinking] = useState(true);
	const [showTools, setShowTools] = useState(true);
	const [expandAll, setExpandAll] = useState<boolean | null>(null);
	const [zoomImage, setZoomImage] = useState<ImageAttachment | null>(null);

	const isLiveRun =
		activeRun !== null &&
		activeRun.runId === trace.id &&
		activeRun.status !== 'ended';

	const [liveState, setLiveState] = useState<ActiveRunState | null>(
		isLiveRun ? activeRun : null,
	);
	const [liveTurn, setLiveTurn] = useState<LiveTurnSnapshot>(EMPTY_LIVE_TURN);
	const [streamError, setStreamError] = useState<string | null>(null);
	const [draft, setDraft] = useState('');
	const bottomRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		setLiveState(isLiveRun ? activeRun : null);
		if (!isLiveRun) {
			setLiveTurn(EMPTY_LIVE_TURN);
			setStreamError(null);
		}
	}, [isLiveRun, activeRun]);

	useEffect(() => {
		if (!isLiveRun) return;
		const es = new EventSource(
			`/api/runs/${encodeURIComponent(trace.id)}/stream`,
		);

		const onSnapshot = (e: MessageEvent) => {
			try {
				const data = JSON.parse(e.data) as {
					state: ActiveRunState;
					liveTurn: LiveTurnSnapshot;
				};
				setLiveState(data.state);
				setLiveTurn(data.liveTurn ?? EMPTY_LIVE_TURN);
			} catch {
				// ignore
			}
		};
		const onState = (e: MessageEvent) => {
			try {
				const data = JSON.parse(e.data) as { state: ActiveRunState };
				setLiveState(data.state);
				if (data.state.error) setStreamError(data.state.error);
			} catch {
				// ignore
			}
		};
		const onUserPrompt = (e: MessageEvent) => {
			try {
				const data = JSON.parse(e.data) as { text: string };
				setLiveTurn({
					userPrompt: data.text,
					thinking: '',
					text: '',
					tools: [],
				});
			} catch {
				// ignore
			}
		};
		const onPi = (e: MessageEvent) => {
			try {
				const { event } = JSON.parse(e.data) as {
					event: Record<string, unknown>;
				};
				switch (event.type) {
					case 'message_update': {
						const ae = event.assistantMessageEvent as
							| { type?: string; delta?: string }
							| undefined;
						if (ae?.type === 'thinking_delta' && typeof ae.delta === 'string') {
							const delta = ae.delta;
							setLiveTurn((prev) => ({
								...prev,
								thinking: prev.thinking + delta,
							}));
						} else if (
							ae?.type === 'text_delta' &&
							typeof ae.delta === 'string'
						) {
							const delta = ae.delta;
							setLiveTurn((prev) => ({
								...prev,
								text: prev.text + delta,
							}));
						}
						break;
					}
					case 'tool_execution_start': {
						const id = String(event.toolCallId ?? Date.now());
						const name = String(event.toolName ?? 'tool');
						const args =
							typeof event.args === 'object' && event.args !== null
								? (event.args as Record<string, unknown>)
								: undefined;
						setLiveTurn((prev) => ({
							...prev,
							tools: [
								...prev.tools,
								{
									id,
									name,
									summary: summarizeToolArgs(name, args),
									status: 'running',
								},
							],
						}));
						break;
					}
					case 'tool_execution_end': {
						const id = String(event.toolCallId ?? '');
						const isError = Boolean(event.isError);
						setLiveTurn((prev) => ({
							...prev,
							tools: prev.tools.map((t) =>
								t.id === id ? { ...t, status: isError ? 'error' : 'done' } : t,
							),
						}));
						break;
					}
				}
			} catch {
				// ignore
			}
		};
		const onSync = () => {
			onRunUpdated();
		};
		const onEnded = () => {
			setLiveTurn(EMPTY_LIVE_TURN);
			onRunUpdated();
			es.close();
		};
		const onErrorEvent = (e: MessageEvent) => {
			try {
				const data = JSON.parse(e.data) as { message?: string };
				if (data.message) setStreamError(data.message);
			} catch {
				// ignore
			}
		};

		es.addEventListener('snapshot', onSnapshot);
		es.addEventListener('state', onState);
		es.addEventListener('user_prompt', onUserPrompt);
		es.addEventListener('pi', onPi);
		es.addEventListener('sync', onSync);
		es.addEventListener('ended', onEnded);
		es.addEventListener('error', onErrorEvent);

		return () => {
			es.close();
		};
	}, [isLiveRun, trace.id, onRunUpdated]);

	// Clear buffered live turn once persisted trace catches up and session is idle
	useEffect(() => {
		if (liveState?.status === 'idle' && trace.timeline.length > 0) {
			setLiveTurn(EMPTY_LIVE_TURN);
		}
	}, [trace.timeline.length, liveState?.status]);

	const hasLiveContent =
		liveTurn.userPrompt !== null ||
		liveTurn.thinking.length > 0 ||
		liveTurn.text.length > 0 ||
		liveTurn.tools.length > 0;

	useEffect(() => {
		if (isLiveRun && (hasLiveContent || liveState?.status === 'booting')) {
			bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
		}
	}, [
		isLiveRun,
		hasLiveContent,
		liveTurn.text.length,
		liveTurn.tools.length,
		liveState?.status,
	]);

	const sendMutation = useMutation({
		mutationFn: (msg: string) => sendRunMessage(trace.id, msg),
		onSuccess: (next) => {
			setDraft('');
			setStreamError(null);
			setLiveState(next);
		},
		onError: (err) => {
			setStreamError(err instanceof Error ? err.message : String(err));
		},
	});

	const abortMutation = useMutation({
		mutationFn: () => abortRun(trace.id),
	});

	const endMutation = useMutation({
		mutationFn: () => endRun(trace.id),
		onSuccess: () => {
			setLiveState(null);
			setLiveTurn(EMPTY_LIVE_TURN);
			onRunUpdated();
		},
	});

	const handleSend = () => {
		const trimmed = draft.trim();
		if (!trimmed || liveState?.status !== 'idle' || sendMutation.isPending) {
			return;
		}
		sendMutation.mutate(trimmed);
	};

	const visibleTimeline = trace.timeline.filter((item) => {
		if (item.kind === 'user') return true;
		const visibleBlocks = item.turn.blocks.filter((b) => {
			if (b.type === 'thinking' && !showThinking) return false;
			if (b.type === 'tool' && !showTools) return false;
			return true;
		});
		const failed =
			item.turn.stopReason === 'error' || item.turn.stopReason === 'aborted';
		return visibleBlocks.length > 0 || failed;
	});

	return (
		<div className="flex h-full min-h-0 flex-col">
			<ScrollArea className="flex-1 min-h-0">
				<div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
					{/* Live Session Banner */}
					{isLiveRun && liveState && (
						<Card className="border-primary/30 bg-primary/5">
							<CardContent className="flex flex-wrap items-center justify-between gap-3 py-3">
								<div className="flex items-center gap-2.5 text-xs">
									<span
										className={`size-2 rounded-full ${
											liveState.status === 'idle'
												? 'bg-emerald-500'
												: liveState.status === 'error'
													? 'bg-destructive'
													: 'bg-amber-500 animate-pulse'
										}`}
									/>
									<span className="font-medium capitalize">
										{liveState.status === 'booting'
											? 'Booting Gondolin VM...'
											: liveState.status === 'running'
												? 'Agent running...'
												: liveState.status === 'idle'
													? 'VM warm · Ready for follow-up'
													: liveState.status}
									</span>
									<span className="text-muted-foreground font-mono">
										(15m idle auto-shutdown)
									</span>
								</div>
								<Button
									size="sm"
									variant="outline"
									disabled={endMutation.isPending}
									onClick={() => endMutation.mutate()}
								>
									{endMutation.isPending ? (
										<Loader2 className="size-3.5 animate-spin" />
									) : (
										<Power className="size-3.5" />
									)}
									End Session
								</Button>
							</CardContent>
						</Card>
					)}

					{streamError && (
						<Alert variant="destructive">
							<AlertCircle className="size-4" />
							<AlertDescription>{streamError}</AlertDescription>
						</Alert>
					)}
					{/* Header & Controls */}
					<div className="space-y-4">
						<div className="flex flex-wrap items-center justify-between gap-3">
							<div className="flex flex-wrap items-center gap-2.5 min-w-0">
								{trace.world && (
									<Button
										variant="outline"
										size="sm"
										onClick={() => {
											if (trace.world) onOpenBundle(trace.world);
										}}
										title={`Inspect ${trace.world} bundle`}
									>
										<Layers className="size-3.5 text-muted-foreground" />
										{trace.world}
									</Button>
								)}
								<h1 className="text-base font-mono font-medium text-foreground truncate">
									{trace.id}
								</h1>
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
								<Button
									variant="outline"
									size="icon-sm"
									disabled={isLiveRun}
									onClick={() => onDeleteRun(trace.id)}
									title={
										isLiveRun
											? 'End the active session before deleting'
											: 'Delete run trace'
									}
									aria-label="Delete run trace"
									className="text-muted-foreground hover:text-destructive"
								>
									<Trash2 className="size-3.5" />
								</Button>
							</div>
						</div>

						{/* Metadata Summary Card */}
						<Card size="sm">
							<CardContent className="flex-row flex-wrap items-center gap-x-5 gap-y-2 text-xs">
								<div className="flex items-center gap-1.5">
									<Cpu className="size-3.5 text-muted-foreground" />
									<span className="font-mono">{trace.model}</span>
								</div>
								<div className="flex items-center gap-1.5">
									<Brain className="size-3.5 text-muted-foreground" />
									<span className="font-mono">{trace.thinkingLevel}</span>
								</div>
								<div className="flex items-center gap-1.5">
									<Clock className="size-3.5 text-muted-foreground" />
									<span className="font-mono" title="Guest clock">
										{formatIsoShort(trace.guestClock)}
									</span>
								</div>
								<div className="text-muted-foreground font-mono">
									Duration:{' '}
									<span className="text-foreground">
										{formatDuration(trace.guestDurationMs)}
									</span>
								</div>
								<div className="text-muted-foreground font-mono">
									Tokens:{' '}
									<span className="text-foreground">
										{formatNumber(trace.totalTokens)}
									</span>
									{trace.reasoningTokens > 0 && (
										<span className="text-muted-foreground">
											{' '}
											({formatNumber(trace.reasoningTokens)} reasoning)
										</span>
									)}
								</div>
								<div className="text-muted-foreground font-mono">
									Tools:{' '}
									<span className="text-foreground">{trace.toolCallCount}</span>
								</div>
								<div className="text-muted-foreground font-mono">
									Cold misses:{' '}
									<span className="text-foreground">{trace.coldMisses}</span>
								</div>
							</CardContent>
						</Card>
					</div>

					{/* Tabs: Trace | World Pages */}
					<Tabs defaultValue="trace" className="gap-6">
						<TabsList>
							<TabsTrigger value="trace">
								<Sparkles className="size-4" />
								Trace
								<Badge variant="secondary" className="font-mono">
									{trace.turns.length}
								</Badge>
							</TabsTrigger>
							<TabsTrigger value="world-pages">
								<Globe className="size-4" />
								World Pages
								<Badge variant="secondary" className="font-mono">
									{trace.worldState?.pages.length ?? 0}
								</Badge>
							</TabsTrigger>
						</TabsList>

						<TabsContent value="trace" className="space-y-6">
							{visibleTimeline.map((item, itemIdx) => {
								if (item.kind === 'user') {
									const { message } = item;
									return (
										<section key={message.id} className="space-y-3">
											{itemIdx > 0 && <Separator className="mb-6" />}
											<div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
												<div className="flex items-center gap-2">
													<User className="size-3.5 text-foreground" />
													<span className="font-semibold text-foreground">
														User {message.index}
													</span>
													{message.timestamp && (
														<span>{formatTimeOnly(message.timestamp)}</span>
													)}
												</div>
											</div>
											<Card className="border-primary/20 bg-muted/40">
												<CardContent className="space-y-3">
													{message.text && (
														<p className="text-sm leading-relaxed whitespace-pre-wrap">
															{message.text}
														</p>
													)}
													<ImageThumbnails
														images={message.images}
														onZoom={setZoomImage}
													/>
												</CardContent>
											</Card>
										</section>
									);
								}

								const { turn } = item;
								const visibleBlocks = turn.blocks.filter((b) => {
									if (b.type === 'thinking' && !showThinking) return false;
									if (b.type === 'tool' && !showTools) return false;
									return true;
								});

								const failed =
									turn.stopReason === 'error' || turn.stopReason === 'aborted';

								return (
									<section key={turn.id} className="space-y-3">
										{itemIdx > 0 && <Separator className="mb-6" />}
										<div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-foreground">
											<div className="flex items-center gap-2">
												<span className="font-semibold text-foreground">
													Turn {turn.index}
												</span>
												{turn.timestamp && (
													<span>{formatTimeOnly(turn.timestamp)}</span>
												)}
												{turn.stopReason && (
													<Badge variant="outline">{turn.stopReason}</Badge>
												)}
											</div>
											<div className="flex items-center gap-3">
												{turn.durationMs !== null && (
													<span>{formatDuration(turn.durationMs)}</span>
												)}
												{turn.usage && (
													<span>
														{formatNumber(turn.usage.totalTokens)} tokens
														{turn.usage.cacheRead > 0 &&
															` (${formatNumber(turn.usage.cacheRead)} cached)`}
													</span>
												)}
											</div>
										</div>

										<Trace className="gap-2.5">
											{failed && (
												<Alert variant="destructive">
													<AlertCircle />
													<AlertDescription>
														{turn.errorMessage || 'Assistant request failed.'}
													</AlertDescription>
												</Alert>
											)}
											{visibleBlocks.map((block) => {
												if (block.type === 'thinking') {
													return (
														<ThinkingSection
															key={block.id}
															block={block}
															forceExpanded={expandAll}
														/>
													);
												}
												if (block.type === 'tool') {
													return (
														<ToolSection
															key={block.id}
															block={block}
															forceExpanded={expandAll}
															onZoomImage={setZoomImage}
														/>
													);
												}
												if (block.type === 'image') {
													return (
														<ImageThumbnails
															key={block.id}
															images={[block.image]}
															onZoom={setZoomImage}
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
										</Trace>
									</section>
								);
							})}

							{/* Live Streaming Turn */}
							{isLiveRun &&
								(hasLiveContent ||
									liveState?.status === 'booting' ||
									liveState?.status === 'running') && (
									<section className="space-y-3">
										{visibleTimeline.length > 0 && (
											<Separator className="mb-6" />
										)}
										{liveTurn.userPrompt && (
											<div className="space-y-2">
												<div className="flex items-center gap-2 text-xs font-mono text-muted-foreground">
													<User className="size-3.5 text-foreground" />
													<span className="font-semibold text-foreground">
														User
													</span>
													<Badge variant="outline">live</Badge>
												</div>
												<Card className="border-primary/20 bg-muted/40">
													<CardContent>
														<p className="text-sm leading-relaxed whitespace-pre-wrap">
															{liveTurn.userPrompt}
														</p>
													</CardContent>
												</Card>
											</div>
										)}

										<div className="flex items-center gap-2 text-xs font-mono text-muted-foreground">
											<Loader2 className="size-3.5 animate-spin text-foreground" />
											<span className="font-semibold text-foreground">
												{liveState?.status === 'booting'
													? 'Booting VM...'
													: 'Assistant (streaming)'}
											</span>
										</div>

										<Trace className="gap-2">
											{showThinking && liveTurn.thinking && (
												<Card className="bg-muted/30">
													<CardContent className="space-y-1.5 py-3">
														<div className="flex items-center gap-1.5 text-xs font-mono text-muted-foreground">
															<Brain className="size-3.5" />
															Thinking...
														</div>
														<div className="text-xs text-muted-foreground whitespace-pre-wrap font-mono max-h-60 overflow-y-auto">
															{liveTurn.thinking}
														</div>
													</CardContent>
												</Card>
											)}

											{showTools &&
												liveTurn.tools.map((tool) => (
													<TraceLine
														key={tool.id}
														status={
															tool.status === 'error' ? 'error' : undefined
														}
													>
														<TraceIcon>
															{tool.status === 'running' ? (
																<Loader2 className="animate-spin" />
															) : tool.name === 'bash' ? (
																<Terminal />
															) : (
																<FileCode />
															)}
														</TraceIcon>
														<TraceTitle className="font-mono text-xs">
															<span className="font-medium text-foreground">
																{tool.name}
															</span>
															{tool.summary && (
																<span className="ml-1.5 text-muted-foreground">
																	{tool.summary}
																</span>
															)}
														</TraceTitle>
														<TraceDescription className="font-mono text-xs">
															{tool.status}
														</TraceDescription>
													</TraceLine>
												))}

											{liveTurn.text && (
												<Card className="mt-1">
													<CardContent>
														<MarkdownView content={liveTurn.text} />
													</CardContent>
												</Card>
											)}
										</Trace>
									</section>
								)}

							<div ref={bottomRef} />
						</TabsContent>

						<TabsContent value="world-pages">
							<WorldPagesPanel
								pages={trace.worldState?.pages ?? []}
								trace={trace}
							/>
						</TabsContent>
					</Tabs>
				</div>

				{/* Official shadcn Dialog for Image Zoom Lightbox */}
				<Dialog
					open={zoomImage !== null}
					onOpenChange={(open) => {
						if (!open) setZoomImage(null);
					}}
				>
					<DialogContent className="sm:max-w-[90vw] max-h-[90vh] flex flex-col">
						<DialogHeader>
							<DialogTitle className="font-mono text-xs text-muted-foreground">
								{zoomImage?.alt ?? zoomImage?.mimeType ?? 'Image Preview'}
							</DialogTitle>
						</DialogHeader>
						{zoomImage && (
							<div className="overflow-auto flex items-center justify-center rounded-lg bg-muted/40 p-4">
								<img
									src={zoomImage.src}
									alt={zoomImage.alt ?? 'Zoomed preview'}
									className="max-w-[84vw] max-h-[76vh] object-contain"
								/>
							</div>
						)}
					</DialogContent>
				</Dialog>
			</ScrollArea>

			{/* Sticky Multi-Turn Chat Composer (only for active VM sessions) */}
			{isLiveRun && liveState && (
				<div className="shrink-0 border-t bg-background/95 backdrop-blur px-6 py-3">
					<div className="max-w-4xl mx-auto flex items-end gap-2">
						<Textarea
							value={draft}
							onChange={(e) => setDraft(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === 'Enter' && !e.shiftKey) {
									e.preventDefault();
									handleSend();
								}
							}}
							disabled={liveState.status !== 'idle' || sendMutation.isPending}
							placeholder={
								liveState.status === 'booting'
									? 'Waiting for Gondolin VM to boot...'
									: liveState.status === 'running'
										? 'Agent is working... click Stop to interrupt'
										: 'Send a follow-up message (Enter to send, Shift+Enter for newline)...'
							}
							rows={2}
							className="min-h-11 max-h-36 resize-none"
						/>
						{liveState.status === 'running' ? (
							<Button
								variant="destructive"
								disabled={abortMutation.isPending}
								onClick={() => abortMutation.mutate()}
								className="shrink-0"
							>
								<Square className="size-3.5" />
								Stop
							</Button>
						) : (
							<Button
								disabled={
									liveState.status !== 'idle' ||
									!draft.trim() ||
									sendMutation.isPending
								}
								onClick={handleSend}
								className="shrink-0"
							>
								{sendMutation.isPending ? (
									<Loader2 className="size-4 animate-spin" />
								) : (
									<Send className="size-4" />
								)}
								Send
							</Button>
						)}
					</div>
				</div>
			)}
		</div>
	);
}
