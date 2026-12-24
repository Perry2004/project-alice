import {
	AlertCircle,
	Brain,
	CheckCircle2,
	ChevronDown,
	ChevronRight,
	Clock,
	Code2,
	Cpu,
	Eye,
	FileCode,
	Globe,
	Layers,
	Sparkles,
	Terminal,
	User,
	Wrench,
	ZoomIn,
} from 'lucide-react';
import { useEffect, useState } from 'react';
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
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Toggle } from '@/components/ui/toggle';
import type {
	ImageAttachment,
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
	onOpenBundle: (worldName: string) => void;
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
	const [open, setOpen] = useState(hasText);

	useEffect(() => {
		if (forceExpanded !== null) {
			setOpen(forceExpanded);
		}
	}, [forceExpanded]);

	if (!hasText) {
		return (
			<Alert>
				<Brain className="size-4" />
				<AlertDescription>
					{formatNumber(block.reasoningTokens)} reasoning tokens recorded —
					thinking text not captured in this trace.
				</AlertDescription>
			</Alert>
		);
	}

	return (
		<Collapsible open={open} onOpenChange={setOpen}>
			<Card className="gap-0 py-0 bg-muted/30">
				<CollapsibleTrigger className="w-full flex items-center justify-between gap-3 px-4 py-3 text-sm text-left hover:bg-muted/50 transition-colors cursor-pointer">
					<div className="flex items-center gap-2 min-w-0">
						{open ? (
							<ChevronDown className="size-4 text-muted-foreground shrink-0" />
						) : (
							<ChevronRight className="size-4 text-muted-foreground shrink-0" />
						)}
						<Brain className="size-4 text-muted-foreground shrink-0" />
						<span className="font-medium">Thinking</span>
						{!open && block.thinking && (
							<span className="text-xs text-muted-foreground truncate font-normal">
								— {block.thinking.replace(/\*\*/g, '').slice(0, 90)}
							</span>
						)}
					</div>
					{block.reasoningTokens > 0 && (
						<Badge variant="outline" className="font-mono shrink-0">
							{formatNumber(block.reasoningTokens)} tok
						</Badge>
					)}
				</CollapsibleTrigger>
				<CollapsibleContent>
					<Separator />
					<CardContent className="px-4 py-4">
						<MarkdownView content={block.thinking ?? ''} />
					</CardContent>
				</CollapsibleContent>
			</Card>
		</Collapsible>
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

	return (
		<Collapsible open={open} onOpenChange={setOpen}>
			<Card className="gap-0 py-0">
				<CollapsibleTrigger className="w-full flex items-center justify-between gap-3 px-4 py-3 text-sm text-left hover:bg-muted/40 transition-colors cursor-pointer">
					<div className="flex items-center gap-2 min-w-0">
						{open ? (
							<ChevronDown className="size-4 text-muted-foreground shrink-0" />
						) : (
							<ChevronRight className="size-4 text-muted-foreground shrink-0" />
						)}
						<Badge variant="secondary" className="font-mono shrink-0">
							{block.name === 'bash' ? (
								<Terminal className="size-3" />
							) : (
								<FileCode className="size-3" />
							)}
							{block.name}
						</Badge>
						<span className="font-mono text-xs text-muted-foreground truncate">
							{block.summary}
						</span>
					</div>
					<div className="flex items-center gap-2 shrink-0 font-mono text-xs">
						{res && res.htmlDocs.length > 0 && (
							<Badge variant="outline">{res.htmlDocs.length} HTML</Badge>
						)}
						{res && res.images.length > 0 && (
							<Badge variant="outline">{res.images.length} img</Badge>
						)}
						{res?.durationMs !== null && res?.durationMs !== undefined && (
							<span className="text-muted-foreground">
								{formatDuration(res.durationMs)}
							</span>
						)}
						{res ? (
							isError ? (
								<Badge variant="destructive">
									<AlertCircle className="size-3" />
									Error
								</Badge>
							) : (
								<CheckCircle2 className="size-4 text-muted-foreground" />
							)
						) : (
							<span className="text-muted-foreground italic">no result</span>
						)}
					</div>
				</CollapsibleTrigger>

				<CollapsibleContent>
					<Separator />
					<CardContent className="px-4 py-4 gap-4 bg-muted/20">
						<div className="space-y-2">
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
							<div className="space-y-2.5">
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
					</CardContent>
				</CollapsibleContent>
			</Card>
		</Collapsible>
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

	return (
		<div className="space-y-6">
			{(ws.compactedPublicSummary || ws.compactedPrivateSummary) && (
				<Card>
					<CardHeader>
						<CardTitle>Compacted Continuity</CardTitle>
						<CardDescription>
							{ws.compactedCount} older records summarized
						</CardDescription>
					</CardHeader>
					<CardContent>
						{ws.compactedPublicSummary && (
							<CodeBlock
								code={ws.compactedPublicSummary}
								language="markdown"
								defaultWrap={true}
								maxHeightClass="max-h-45"
							/>
						)}
						{ws.compactedPrivateSummary && (
							<CodeBlock
								code={ws.compactedPrivateSummary}
								language="markdown"
								defaultWrap={true}
								maxHeightClass="max-h-45"
							/>
						)}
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
													page.origin === 'dynamic' ? 'secondary' : 'outline'
												}
											>
												{page.origin === 'dynamic' ? 'Dynamic' : 'Seed'}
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
								badge={active.origin === 'dynamic' ? 'Dynamic' : 'Seed'}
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

export function RunView({ trace, onOpenBundle }: RunViewProps) {
	const [showThinking, setShowThinking] = useState(true);
	const [showTools, setShowTools] = useState(true);
	const [expandAll, setExpandAll] = useState<boolean | null>(null);
	const [zoomImage, setZoomImage] = useState<ImageAttachment | null>(null);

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
		<ScrollArea className="h-full">
			<div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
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
													{formatNumber(turn.usage.totalTokens)} tok
													{turn.usage.cacheRead > 0 &&
														` (${formatNumber(turn.usage.cacheRead)} cached)`}
												</span>
											)}
										</div>
									</div>

									<div className="space-y-3">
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
												<Card key={block.id}>
													<CardContent>
														<MarkdownView content={block.text} />
													</CardContent>
												</Card>
											);
										})}
									</div>
								</section>
							);
						})}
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
	);
}
