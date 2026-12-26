import { useMutation } from '@tanstack/react-query';
import {
	AlertCircle,
	ArrowRight,
	BookOpen,
	ChevronDown,
	ChevronRight,
	Clock,
	Cpu,
	FileCode2,
	FolderOpen,
	Globe,
	Loader2,
	Lock,
	Play,
	RotateCcw,
	Search,
	ShieldCheck,
	SlidersHorizontal,
	Sparkles,
	Square,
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cancelEnrich, startEnrich } from '@/lib/api';
import {
	type ActiveEnrichState,
	type LiveEnrichSnapshot,
	type ParsedBundle,
	type PublicAppConfig,
	THINKING_LEVELS,
	type ThinkingLevel,
} from '@/lib/types';
import { formatIsoShort } from '@/lib/utils';
import { CodeBlock } from './CodeBlock.tsx';
import { EnrichView } from './EnrichView.tsx';
import { HtmlPreview } from './HtmlPreview.tsx';
import { MarkdownView } from './MarkdownView.tsx';

const EMPTY_LIVE_ENRICH: LiveEnrichSnapshot = {
	thinking: '',
	text: '',
	pendingTool: null,
	statusLine: null,
};

interface BundleViewProps {
	bundle: ParsedBundle;
	config: PublicAppConfig | undefined;
	activeEnrich: ActiveEnrichState | null;
	onViewRunsForWorld: (worldName: string) => void;
	onStartRunForWorld: (worldName: string) => void;
	onWorldUpdated: () => void;
}

function inferHomeFileLanguage(name: string): string {
	const lower = name.toLowerCase();
	if (lower.endsWith('.json')) return 'json';
	if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'yaml';
	if (lower.endsWith('.md')) return 'markdown';
	if (lower.endsWith('.sh')) return 'bash';
	if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
	if (lower.endsWith('.js')) return 'javascript';
	if (lower.endsWith('.html')) return 'html';
	return 'plaintext';
}

export function BundleView({
	bundle,
	config,
	activeEnrich,
	onViewRunsForWorld,
	onStartRunForWorld,
	onWorldUpdated,
}: BundleViewProps) {
	const isEnrichingThis =
		(activeEnrich?.world === bundle.name &&
			activeEnrich.status === 'running') ||
		(bundle.activeEnrich?.world === bundle.name &&
			bundle.activeEnrich.status === 'running');
	const isOtherEnriching =
		activeEnrich !== null &&
		activeEnrich.status === 'running' &&
		activeEnrich.world !== bundle.name;

	const pickDefaultTab = () => {
		if (isEnrichingThis) return 'enrich-trace';
		if (bundle.seedPages.length > 0) return 'seed-pages';
		if (bundle.enrichTrace) return 'enrich-trace';
		return 'raw-yaml';
	};

	const [activeTab, setActiveTab] = useState(pickDefaultTab);
	const [selectedPageUrl, setSelectedPageUrl] = useState(
		bundle.seedPages[0]?.url ?? '',
	);
	const [loreSearch, setLoreSearch] = useState('');
	const [rawSource, setRawSource] = useState<'bundle' | 'world' | 'enrich'>(
		bundle.rawBundleYaml ? 'bundle' : bundle.rawWorldYaml ? 'world' : 'enrich',
	);
	const [showOverrides, setShowOverrides] = useState(false);
	const [modelOverride, setModelOverride] = useState('');
	const [thinkingOverride, setThinkingOverride] = useState<
		ThinkingLevel | '__default__'
	>('__default__');
	const [liveEnrich, setLiveEnrich] = useState<LiveEnrichSnapshot | null>(null);
	const [enrichError, setEnrichError] = useState<string | null>(null);

	useEffect(() => {
		setActiveTab(
			isEnrichingThis
				? 'enrich-trace'
				: bundle.seedPages.length > 0
					? 'seed-pages'
					: bundle.enrichTrace
						? 'enrich-trace'
						: 'raw-yaml',
		);
		setSelectedPageUrl(bundle.seedPages[0]?.url ?? '');
		setLoreSearch('');
		setRawSource(
			bundle.rawBundleYaml
				? 'bundle'
				: bundle.rawWorldYaml
					? 'world'
					: 'enrich',
		);
		setEnrichError(null);
	}, [bundle.name]);

	useEffect(() => {
		if (!isEnrichingThis) {
			setLiveEnrich(null);
			return;
		}
		setActiveTab('enrich-trace');
		const es = new EventSource(
			`/api/worlds/${encodeURIComponent(bundle.name)}/enrich/stream`,
		);

		const onSnapshot = (e: MessageEvent) => {
			try {
				const data = JSON.parse(e.data) as { live?: LiveEnrichSnapshot };
				setLiveEnrich(data.live ?? EMPTY_LIVE_ENRICH);
			} catch {
				// ignore
			}
		};
		const onEvent = (e: MessageEvent) => {
			try {
				const { event } = JSON.parse(e.data) as {
					event: Record<string, unknown>;
				};
				switch (event.type) {
					case 'thinking_delta':
						if (typeof event.text === 'string') {
							const text = event.text;
							setLiveEnrich((prev) => ({
								...(prev ?? EMPTY_LIVE_ENRICH),
								thinking: (prev?.thinking ?? '') + text,
							}));
						}
						break;
					case 'thinking_end':
						setLiveEnrich((prev) => ({
							...(prev ?? EMPTY_LIVE_ENRICH),
							thinking: '',
						}));
						break;
					case 'text_delta':
						if (typeof event.text === 'string') {
							const text = event.text;
							setLiveEnrich((prev) => ({
								...(prev ?? EMPTY_LIVE_ENRICH),
								text: (prev?.text ?? '') + text,
							}));
						}
						break;
					case 'text_end':
						setLiveEnrich((prev) => ({
							...(prev ?? EMPTY_LIVE_ENRICH),
							text: '',
						}));
						break;
					case 'tool_pending':
						if (typeof event.toolName === 'string') {
							const toolName = event.toolName;
							setLiveEnrich((prev) => ({
								...(prev ?? EMPTY_LIVE_ENRICH),
								pendingTool: toolName,
							}));
						}
						break;
					case 'tool_start':
						if (typeof event.toolName === 'string') {
							const summary =
								typeof event.summary === 'string' && event.summary
									? `${event.toolName}: ${event.summary}`
									: event.toolName;
							setLiveEnrich((prev) => ({
								...(prev ?? EMPTY_LIVE_ENRICH),
								pendingTool: summary,
							}));
						}
						break;
					case 'tool_end':
						setLiveEnrich((prev) => ({
							...(prev ?? EMPTY_LIVE_ENRICH),
							pendingTool: null,
						}));
						break;
					case 'status':
						if (typeof event.message === 'string') {
							const message = event.message;
							setLiveEnrich((prev) => ({
								...(prev ?? EMPTY_LIVE_ENRICH),
								statusLine: message,
							}));
						}
						break;
					case 'trace':
						onWorldUpdated();
						break;
				}
			} catch {
				// ignore
			}
		};
		const onDone = (e: MessageEvent) => {
			try {
				const data = JSON.parse(e.data) as {
					state?: ActiveEnrichState | null;
				};
				if (data.state?.status === 'error' && data.state.error) {
					setEnrichError(data.state.error);
				}
			} catch {
				// ignore
			}
			setLiveEnrich(null);
			onWorldUpdated();
			es.close();
		};

		es.addEventListener('snapshot', onSnapshot);
		es.addEventListener('event', onEvent);
		es.addEventListener('done', onDone);

		return () => {
			es.close();
		};
	}, [isEnrichingThis, bundle.name, onWorldUpdated]);

	const enrichMutation = useMutation({
		mutationFn: (force: boolean) =>
			startEnrich(bundle.name, {
				force,
				model: modelOverride.trim() || undefined,
				thinking:
					thinkingOverride === '__default__' ? undefined : thinkingOverride,
			}),
		onSuccess: () => {
			setEnrichError(null);
			setActiveTab('enrich-trace');
			onWorldUpdated();
		},
		onError: (err) => {
			setEnrichError(err instanceof Error ? err.message : String(err));
		},
	});

	const cancelMutation = useMutation({
		mutationFn: () => cancelEnrich(bundle.name),
		onSuccess: () => {
			onWorldUpdated();
		},
	});

	const activePage =
		bundle.seedPages.find((p) => p.url === selectedPageUrl) ??
		bundle.seedPages[0] ??
		null;

	const filteredLore = bundle.lore.filter((entry) => {
		const q = loreSearch.trim().toLowerCase();
		if (!q) return true;
		return (
			entry.id.toLowerCase().includes(q) ||
			entry.content.toLowerCase().includes(q) ||
			entry.tags.some((t) => t.toLowerCase().includes(q))
		);
	});

	return (
		<ScrollArea className="h-full">
			<div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
				{/* Bundle Header */}
				<div className="space-y-4">
					<div className="flex flex-wrap items-start justify-between gap-4">
						<div className="space-y-1.5">
							<div className="flex flex-wrap items-center gap-2.5">
								<h1 className="text-2xl font-semibold tracking-tight">
									{bundle.title}
								</h1>
								<span className="font-mono text-sm text-muted-foreground">
									{bundle.name}
								</span>
								<Badge
									variant={
										bundle.sourceStatus === 'fresh' ? 'secondary' : 'outline'
									}
									className="capitalize"
								>
									<ShieldCheck className="size-3" />
									{bundle.auditStatus}
								</Badge>
							</div>
							<div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground font-mono">
								<span className="inline-flex items-center gap-1.5">
									<Clock className="size-3.5" />
									{formatIsoShort(bundle.clock)}
								</span>
								<span className="inline-flex items-center gap-1.5">
									<Cpu className="size-3.5" />
									{bundle.builderModel}
								</span>
								<span>{bundle.sites.length} sites</span>
								<span>{bundle.seedPages.length} seed pages</span>
								<span>{bundle.homeFiles.length} home files</span>
								<span>{bundle.lore.length} lore</span>
								<span>external: {bundle.routing.external}</span>
							</div>
						</div>

						<div className="flex flex-wrap items-center gap-2">
							{bundle.hasBundle && (
								<Button
									size="sm"
									onClick={() => onStartRunForWorld(bundle.name)}
								>
									<Play className="size-3.5" />
									Start Run
								</Button>
							)}
							{isEnrichingThis ? (
								<Button
									size="sm"
									variant="destructive"
									disabled={cancelMutation.isPending}
									onClick={() => cancelMutation.mutate()}
								>
									<Square className="size-3.5" />
									Cancel Enrich
								</Button>
							) : (
								bundle.hasWorldYaml && (
									<>
										<Button
											size="sm"
											variant={bundle.hasBundle ? 'outline' : 'default'}
											disabled={enrichMutation.isPending || isOtherEnriching}
											onClick={() => enrichMutation.mutate(false)}
										>
											{enrichMutation.isPending ? (
												<Loader2 className="size-3.5 animate-spin" />
											) : (
												<Sparkles className="size-3.5" />
											)}
											{bundle.checkpoint.hasCheckpoint
												? 'Resume Enrich'
												: 'Enrich'}
										</Button>
										{(bundle.hasBundle || bundle.checkpoint.hasCheckpoint) && (
											<Button
												size="sm"
												variant="outline"
												disabled={enrichMutation.isPending || isOtherEnriching}
												onClick={() => enrichMutation.mutate(true)}
												title="Discard checkpoint and rebuild from scratch"
											>
												<RotateCcw className="size-3.5" />
												Force
											</Button>
										)}
									</>
								)
							)}
							{bundle.hasBundle && (
								<Button
									size="sm"
									variant="outline"
									onClick={() => onViewRunsForWorld(bundle.name)}
								>
									Runs
									<ArrowRight className="size-3.5" />
								</Button>
							)}
						</div>
					</div>

					{/* Collapsible Enrich Overrides */}
					{bundle.hasWorldYaml && !isEnrichingThis && (
						<div className="rounded-lg border">
							<button
								type="button"
								onClick={() => setShowOverrides((v) => !v)}
								className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
							>
								<span className="inline-flex items-center gap-1.5">
									<SlidersHorizontal className="size-3.5" />
									Enrich Model & Thinking Overrides
									{bundle.checkpoint.hasCheckpoint && (
										<Badge
											variant="outline"
											className="ml-1 font-mono text-[10px]"
										>
											checkpoint: {bundle.checkpoint.checkpointStage ?? 'saved'}
										</Badge>
									)}
								</span>
								{showOverrides ? (
									<ChevronDown className="size-3.5" />
								) : (
									<ChevronRight className="size-3.5" />
								)}
							</button>
							{showOverrides && (
								<div className="grid grid-cols-1 gap-3 border-t p-3 sm:grid-cols-2">
									<div className="space-y-1">
										<Label className="text-xs">Enrich Model</Label>
										<Input
											value={modelOverride}
											onChange={(e) => setModelOverride(e.target.value)}
											placeholder={config?.enrichModel || 'ALICE_ENRICH_MODEL'}
											className="font-mono text-xs"
										/>
									</div>
									<div className="space-y-1">
										<Label className="text-xs">Thinking</Label>
										<Select
											value={thinkingOverride}
											onValueChange={(v) => {
												if (v)
													setThinkingOverride(
														v as ThinkingLevel | '__default__',
													);
											}}
										>
											<SelectTrigger className="w-full font-mono text-xs">
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												<SelectItem value="__default__" className="text-xs">
													Default ({config?.thinking ?? 'off'})
												</SelectItem>
												{THINKING_LEVELS.map((lvl) => (
													<SelectItem
														key={lvl}
														value={lvl}
														className="font-mono text-xs"
													>
														{lvl}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									</div>
								</div>
							)}
						</div>
					)}

					{enrichError && (
						<Alert variant="destructive">
							<AlertCircle className="size-4" />
							<AlertDescription>{enrichError}</AlertDescription>
						</Alert>
					)}

					{!bundle.hasBundle && !isEnrichingThis && (
						<Alert>
							<Sparkles className="size-4" />
							<AlertDescription>
								This world has not been enriched yet. Click{' '}
								<strong>
									{bundle.checkpoint.hasCheckpoint ? 'Resume Enrich' : 'Enrich'}
								</strong>{' '}
								above to compile{' '}
								<code className="font-mono">
									.alice/bundles/{bundle.name}.bundle.yaml
								</code>
								.
							</AlertDescription>
						</Alert>
					)}

					{/* Hosts Badges */}
					{(bundle.allowedHosts.length > 0 ||
						bundle.privateHosts.length > 0) && (
						<div className="flex flex-wrap items-center gap-2">
							{bundle.allowedHosts.map((host) => (
								<Badge key={host} variant="outline" className="font-mono">
									<Globe className="size-3 text-muted-foreground" />
									{host}
								</Badge>
							))}
							{bundle.privateHosts.map((host) => (
								<Badge key={host} variant="secondary" className="font-mono">
									<Lock className="size-3" />
									{host}
								</Badge>
							))}
						</div>
					)}

					{/* Premise Card */}
					{bundle.premise && (
						<Card>
							<CardHeader>
								<CardTitle className="text-sm">Premise</CardTitle>
							</CardHeader>
							<CardContent>
								<p className="text-sm leading-relaxed text-foreground whitespace-pre-wrap">
									{bundle.premise}
								</p>
							</CardContent>
						</Card>
					)}
				</div>

				{/* 5 Tabs: Seed Pages | Home Files | Lore | Enrich Trace | Raw */}
				<Tabs value={activeTab} onValueChange={setActiveTab} className="gap-6">
					<TabsList className="flex-wrap h-auto">
						<TabsTrigger value="seed-pages">
							<Globe className="size-4" />
							Seed Pages
							<Badge variant="secondary" className="font-mono">
								{bundle.seedPages.length}
							</Badge>
						</TabsTrigger>
						<TabsTrigger value="home-files">
							<FolderOpen className="size-4" />
							Home Files
							<Badge variant="secondary" className="font-mono">
								{bundle.homeFiles.length}
							</Badge>
						</TabsTrigger>
						<TabsTrigger value="lore">
							<BookOpen className="size-4" />
							Lore
							<Badge variant="secondary" className="font-mono">
								{bundle.lore.length}
							</Badge>
						</TabsTrigger>
						<TabsTrigger value="enrich-trace">
							<Sparkles className="size-4" />
							Enrich Trace
							{bundle.enrichTrace && (
								<Badge variant="secondary" className="font-mono">
									{bundle.enrichTrace.stepCount}
								</Badge>
							)}
						</TabsTrigger>
						<TabsTrigger value="raw-yaml">
							<FileCode2 className="size-4" />
							Raw
						</TabsTrigger>
					</TabsList>

					{/* Tab 1: Seed Pages */}
					<TabsContent value="seed-pages">
						{bundle.seedPages.length === 0 ? (
							<Alert>
								<Globe className="size-4" />
								<AlertDescription>
									No seed pages in this bundle.
								</AlertDescription>
							</Alert>
						) : (
							<div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6 items-start">
								<Card className="gap-0 py-0 self-start lg:sticky lg:top-4">
									<div className="px-4 py-3 border-b bg-muted/40 text-xs font-medium text-muted-foreground">
										Seed URLs ({bundle.seedPages.length})
									</div>
									<div className="max-h-135 overflow-y-auto divide-y">
										{bundle.seedPages.map((page) => {
											const isSelected = page.url === activePage?.url;
											return (
												<Button
													key={page.url}
													variant={isSelected ? 'secondary' : 'ghost'}
													onClick={() => setSelectedPageUrl(page.url)}
													className="w-full h-auto flex-col items-start gap-1 rounded-none px-4 py-3 text-left font-normal"
												>
													<div className="w-full flex items-center justify-between gap-2">
														<span className="font-mono text-xs font-medium truncate">
															{page.host || page.url}
														</span>
														<Badge
															variant={
																page.status >= 400 ? 'destructive' : 'outline'
															}
															className="font-mono"
														>
															{page.status}
														</Badge>
													</div>
													<span className="w-full font-mono text-xs text-muted-foreground truncate">
														{page.url}
													</span>
													<span className="w-full font-mono text-[11px] text-muted-foreground truncate">
														{page.contentType}
													</span>
												</Button>
											);
										})}
									</div>
								</Card>

								{activePage && (
									<div className="space-y-4 min-w-0">
										{activePage.contentType.toLowerCase().includes('html') ? (
											<HtmlPreview
												html={activePage.body}
												url={activePage.url}
												badge={`${activePage.status}`}
											/>
										) : (
											<CodeBlock
												code={activePage.body}
												language={
													activePage.contentType.includes('json')
														? 'json'
														: 'plaintext'
												}
												defaultWrap={true}
											/>
										)}

										{(activePage.summary ||
											activePage.facts.length > 0 ||
											activePage.links.length > 0) && (
											<Card>
												<CardContent className="text-sm">
													{activePage.summary && (
														<p className="text-foreground leading-relaxed">
															{activePage.summary}
														</p>
													)}
													{activePage.facts.length > 0 && (
														<div className="space-y-1.5">
															<div className="text-xs font-medium text-muted-foreground">
																Facts
															</div>
															<ul className="list-disc pl-5 space-y-1 text-sm">
																{activePage.facts.map((fact) => (
																	<li key={fact}>{fact}</li>
																))}
															</ul>
														</div>
													)}
													{activePage.links.length > 0 && (
														<div className="space-y-1.5">
															<div className="text-xs font-medium text-muted-foreground">
																Links
															</div>
															<div className="flex flex-wrap gap-1.5">
																{activePage.links.map((link) => (
																	<Button
																		key={link}
																		variant="outline"
																		size="xs"
																		className="font-mono"
																		onClick={() => {
																			if (
																				bundle.seedPages.some(
																					(p) => p.url === link,
																				)
																			) {
																				setSelectedPageUrl(link);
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
						)}
					</TabsContent>

					{/* Tab 2: Home Files */}
					<TabsContent value="home-files" className="space-y-4">
						{bundle.homeFiles.length === 0 ? (
							<Alert>
								<FolderOpen className="size-4" />
								<AlertDescription>
									No <code className="font-mono">/home/alice</code> files in
									this bundle.
								</AlertDescription>
							</Alert>
						) : (
							bundle.homeFiles.map((file) => (
								<Card key={file.path} className="gap-0 py-0 overflow-hidden">
									<div className="flex items-center justify-between gap-2 px-4 py-3 border-b bg-muted/40 text-xs">
										<span className="font-mono font-medium">{file.path}</span>
										<span className="font-mono text-muted-foreground">
											mtime: {formatIsoShort(file.asOf)}
										</span>
									</div>
									<CodeBlock
										code={file.text}
										language={inferHomeFileLanguage(file.name)}
										defaultWrap={true}
										className="border-0 rounded-none"
									/>
								</Card>
							))
						)}
					</TabsContent>

					{/* Tab 3: Lore */}
					<TabsContent value="lore" className="space-y-4">
						<div className="relative max-w-sm">
							<Search className="size-4 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
							<Input
								value={loreSearch}
								onChange={(e) => setLoreSearch(e.target.value)}
								placeholder="Search lore entries..."
								className="pl-8"
							/>
						</div>

						{filteredLore.length === 0 ? (
							<Alert>
								<BookOpen className="size-4" />
								<AlertDescription>
									No lore entries match your search.
								</AlertDescription>
							</Alert>
						) : (
							<div className="space-y-4">
								{filteredLore.map((entry) => (
									<Card key={entry.id}>
										<CardHeader>
											<div className="flex flex-wrap items-center gap-2">
												<CardTitle className="font-mono text-sm">
													{entry.id}
												</CardTitle>
												{entry.isPrivate && (
													<Badge variant="secondary">
														<Lock className="size-3" />
														private
													</Badge>
												)}
												{entry.isSecret && (
													<Badge variant="destructive">secret</Badge>
												)}
												{entry.tags.map((tag) => (
													<Badge
														key={tag}
														variant="outline"
														className="font-mono"
													>
														{tag}
													</Badge>
												))}
											</div>
											{entry.tags.length > 0 && (
												<CardDescription className="sr-only">
													Lore entry {entry.id}
												</CardDescription>
											)}
										</CardHeader>
										<CardContent>
											<MarkdownView content={entry.content} />
										</CardContent>
									</Card>
								))}
							</div>
						)}
					</TabsContent>

					{/* Tab 4: Enrich Trace */}
					<TabsContent value="enrich-trace">
						{bundle.enrichTrace || liveEnrich ? (
							<EnrichView trace={bundle.enrichTrace} live={liveEnrich} />
						) : (
							<Alert>
								<Sparkles className="size-4" />
								<AlertDescription>
									No enrichment trace recorded for this world yet. Click{' '}
									<strong>Enrich</strong> above to build it.
								</AlertDescription>
							</Alert>
						)}
					</TabsContent>

					{/* Tab 5: Raw */}
					<TabsContent value="raw-yaml" className="space-y-4">
						<Tabs
							value={rawSource}
							onValueChange={(v) =>
								setRawSource(v as 'bundle' | 'world' | 'enrich')
							}
						>
							<TabsList className="flex-wrap h-auto">
								<TabsTrigger
									value="bundle"
									disabled={!bundle.rawBundleYaml}
									className="font-mono text-xs"
								>
									.alice/bundles/{bundle.name}.bundle.yaml
								</TabsTrigger>
								<TabsTrigger
									value="world"
									disabled={!bundle.rawWorldYaml}
									className="font-mono text-xs"
								>
									worlds/{bundle.name}/world.yaml
								</TabsTrigger>
								<TabsTrigger
									value="enrich"
									disabled={!bundle.enrichTrace}
									className="font-mono text-xs"
								>
									.alice/bundles/{bundle.name}.enrich.jsonl
								</TabsTrigger>
							</TabsList>
						</Tabs>

						<CodeBlock
							code={
								rawSource === 'enrich' && bundle.enrichTrace
									? bundle.enrichTrace.rawJsonl
									: rawSource === 'world' && bundle.rawWorldYaml
										? bundle.rawWorldYaml
										: bundle.rawBundleYaml
							}
							language={rawSource === 'enrich' ? 'json' : 'yaml'}
							defaultWrap={rawSource === 'enrich'}
							maxHeightClass="max-h-150"
						/>
					</TabsContent>
				</Tabs>
			</div>
		</ScrollArea>
	);
}
