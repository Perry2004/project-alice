import {
	AlertCircle,
	Brain,
	Clock,
	FileUp,
	Layers,
	Loader2,
	Moon,
	Package,
	RefreshCw,
	Search,
	Sun,
	Terminal,
	X,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupContent,
	SidebarGroupLabel,
	SidebarHeader,
	SidebarInset,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarProvider,
	SidebarTrigger,
} from '@/components/ui/sidebar';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from '@/components/ui/tooltip';
import { BundleView } from './components/BundleView.tsx';
import { RunView } from './components/RunView.tsx';
import {
	fetchBundleDetail,
	fetchBundles,
	fetchRunDetail,
	fetchRuns,
} from './lib/api.ts';
import { parseBundleYamlString } from './lib/parseBundle.ts';
import { parseJsonlString, parseRunTrace } from './lib/parseRun.ts';
import type {
	BundleSummary,
	ParsedBundle,
	RunSummary,
	RunTrace,
} from './lib/types.ts';
import { cn, formatDuration, formatIsoShort } from './lib/utils.ts';

export function App() {
	const [dark, setDark] = useState<boolean>(() => {
		if (typeof window === 'undefined') return false;
		return localStorage.getItem('alice-viewer-theme') === 'dark';
	});

	const [mode, setMode] = useState<'runs' | 'bundles'>('runs');
	const [runs, setRuns] = useState<RunSummary[]>([]);
	const [bundles, setBundles] = useState<BundleSummary[]>([]);
	const [localRuns, setLocalRuns] = useState<Map<string, RunTrace>>(new Map());
	const [localBundles, setLocalBundles] = useState<Map<string, ParsedBundle>>(
		new Map(),
	);

	const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
	const [selectedBundleName, setSelectedBundleName] = useState<string | null>(
		null,
	);
	const [activeTrace, setActiveTrace] = useState<RunTrace | null>(null);
	const [activeBundle, setActiveBundle] = useState<ParsedBundle | null>(null);

	const [search, setSearch] = useState('');
	const [worldFilter, setWorldFilter] = useState<string | null>(null);
	const [loadingList, setLoadingList] = useState(true);
	const [loadingDetail, setLoadingDetail] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [dragging, setDragging] = useState(false);

	const fileInputRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		document.documentElement.classList.toggle('dark', dark);
		localStorage.setItem('alice-viewer-theme', dark ? 'dark' : 'light');
	}, [dark]);

	const loadLists = useCallback(async () => {
		setLoadingList(true);
		setError(null);
		try {
			const [runsData, bundlesData] = await Promise.all([
				fetchRuns(),
				fetchBundles(),
			]);
			setRuns((prev) => {
				const localOnly = prev.filter((r) => r.isLocal);
				return [
					...localOnly,
					...runsData.filter(
						(r) => !localOnly.some((local) => local.id === r.id),
					),
				];
			});
			setBundles((prev) => {
				const localOnly = prev.filter((b) => b.isLocal);
				return [
					...localOnly,
					...bundlesData.filter(
						(b) => !localOnly.some((local) => local.name === b.name),
					),
				];
			});

			setSelectedRunId((cur) => cur ?? runsData[0]?.id ?? null);
			setSelectedBundleName((cur) => cur ?? bundlesData[0]?.name ?? null);
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to load data');
		} finally {
			setLoadingList(false);
		}
	}, []);

	useEffect(() => {
		void loadLists();
	}, [loadLists]);

	useEffect(() => {
		if (mode !== 'runs' || loadingList) return;
		setLoadingDetail(false);
		setActiveTrace(null);
		if (!selectedRunId) return;
		const local = localRuns.get(selectedRunId);
		if (local) {
			setActiveTrace(local);
			setError(null);
			return;
		}
		let cancelled = false;
		setLoadingDetail(true);
		setError(null);
		fetchRunDetail(selectedRunId)
			.then((trace) => {
				if (!cancelled) setActiveTrace(trace);
			})
			.catch((err) => {
				if (!cancelled)
					setError(err instanceof Error ? err.message : 'Failed to load run');
			})
			.finally(() => {
				if (!cancelled) setLoadingDetail(false);
			});
		return () => {
			cancelled = true;
		};
	}, [mode, selectedRunId, localRuns, loadingList]);

	useEffect(() => {
		if (mode !== 'bundles' || loadingList) return;
		setLoadingDetail(false);
		setActiveBundle(null);
		if (!selectedBundleName) return;
		const local = localBundles.get(selectedBundleName);
		if (local) {
			setActiveBundle(local);
			setError(null);
			return;
		}
		let cancelled = false;
		setLoadingDetail(true);
		setError(null);
		fetchBundleDetail(selectedBundleName)
			.then((bundle) => {
				if (!cancelled) setActiveBundle(bundle);
			})
			.catch((err) => {
				if (!cancelled)
					setError(
						err instanceof Error ? err.message : 'Failed to load bundle',
					);
			})
			.finally(() => {
				if (!cancelled) setLoadingDetail(false);
			});
		return () => {
			cancelled = true;
		};
	}, [mode, selectedBundleName, localBundles, loadingList]);

	const handleLocalFiles = useCallback(async (fileList: FileList) => {
		const files = Array.from(fileList);
		if (files.length === 0) return;
		setError(null);

		try {
			let jsonlFile: { name: string; text: string } | null = null;
			let worldJsonData: unknown = null;
			const bundleFiles: Array<{ name: string; text: string }> = [];

			for (const file of files) {
				const text = await file.text();
				if (file.name.endsWith('.jsonl')) {
					jsonlFile = { name: file.name, text };
				} else if (
					file.name.endsWith('.world.json') ||
					file.name.endsWith('.json')
				) {
					worldJsonData = JSON.parse(text);
				} else if (file.name.endsWith('.yaml') || file.name.endsWith('.yml')) {
					bundleFiles.push({ name: file.name, text });
				}
			}

			if (jsonlFile) {
				const id = jsonlFile.name.replace(/\.jsonl$/i, '');
				const entries = parseJsonlString(jsonlFile.text);
				const trace = parseRunTrace({
					id,
					entries,
					worldJson: worldJsonData,
					rawJsonl: jsonlFile.text,
				});
				const summary: RunSummary = {
					id: trace.id,
					world: trace.world,
					timestamp: trace.hostTimestamp ?? trace.guestClock ?? '',
					guestClock: trace.guestClock,
					model: trace.model,
					thinkingLevel: trace.thinkingLevel,
					hasThinkingText: trace.turns.some((t) =>
						t.blocks.some((b) => b.type === 'thinking' && Boolean(b.thinking)),
					),
					guestDurationMs: trace.guestDurationMs,
					turnCount: trace.turns.length,
					toolCallCount: trace.toolCallCount,
					totalTokens: trace.totalTokens,
					reasoningTokens: trace.reasoningTokens,
					coldMisses: trace.coldMisses,
					hasWorldJson: Boolean(trace.worldState),
					promptPreview: trace.prompt.slice(0, 180),
					isLocal: true,
				};
				setLocalRuns((prev) => new Map(prev).set(id, trace));
				setRuns((prev) => [summary, ...prev.filter((r) => r.id !== id)]);
				setMode('runs');
				setSelectedRunId(id);
				setActiveTrace(trace);
			} else if (bundleFiles.length > 0 && bundleFiles[0]) {
				const bf = bundleFiles[0];
				const name = bf.name
					.replace(/\.bundle\.ya?ml$/i, '')
					.replace(/\.ya?ml$/i, '');
				const parsed = parseBundleYamlString(name, bf.text);
				const summary: BundleSummary = {
					name: parsed.name,
					title: parsed.title,
					clock: parsed.clock,
					builtAt: parsed.builtAt,
					builderModel: parsed.builderModel,
					sourceStatus: parsed.sourceStatus,
					auditStatus: parsed.auditStatus,
					loreCount: parsed.lore.length,
					homeFilesCount: parsed.homeFiles.length,
					seedPagesCount: parsed.seedPages.length,
					privateHostsCount: parsed.privateHosts.length,
					isLocal: true,
				};
				setLocalBundles((prev) => new Map(prev).set(name, parsed));
				setBundles((prev) => [summary, ...prev.filter((b) => b.name !== name)]);
				setMode('bundles');
				setSelectedBundleName(name);
				setActiveBundle(parsed);
			}
		} catch (err) {
			setError(
				err instanceof Error ? err.message : 'Failed to parse dropped file',
			);
		}
	}, []);

	useEffect(() => {
		let dragDepth = 0;
		const onDragEnter = (e: DragEvent) => {
			e.preventDefault();
			dragDepth += 1;
			setDragging(true);
		};
		const onDragOver = (e: DragEvent) => {
			e.preventDefault();
		};
		const onDragLeave = (e: DragEvent) => {
			e.preventDefault();
			dragDepth = Math.max(0, dragDepth - 1);
			if (dragDepth === 0) setDragging(false);
		};
		const onDrop = (e: DragEvent) => {
			e.preventDefault();
			dragDepth = 0;
			setDragging(false);
			if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
				void handleLocalFiles(e.dataTransfer.files);
			}
		};
		window.addEventListener('dragenter', onDragEnter);
		window.addEventListener('dragover', onDragOver);
		window.addEventListener('dragleave', onDragLeave);
		window.addEventListener('drop', onDrop);
		return () => {
			window.removeEventListener('dragenter', onDragEnter);
			window.removeEventListener('dragover', onDragOver);
			window.removeEventListener('dragleave', onDragLeave);
			window.removeEventListener('drop', onDrop);
		};
	}, [handleLocalFiles]);

	const q = search.trim().toLowerCase();
	const filteredRuns = runs.filter((run) => {
		if (worldFilter && run.world !== worldFilter) return false;
		if (!q) return true;
		return (
			run.id.toLowerCase().includes(q) ||
			(run.world?.toLowerCase().includes(q) ?? false) ||
			run.model.toLowerCase().includes(q) ||
			run.promptPreview.toLowerCase().includes(q)
		);
	});
	const filteredBundles = bundles.filter((b) => {
		if (!q) return true;
		return (
			b.name.toLowerCase().includes(q) ||
			b.title.toLowerCase().includes(q) ||
			b.builderModel.toLowerCase().includes(q)
		);
	});

	return (
		<TooltipProvider>
			<div className="h-screen w-screen overflow-hidden relative">
				<SidebarProvider
					className="h-full min-h-0"
					style={{ '--sidebar-width': '300px' } as React.CSSProperties}
				>
					<Sidebar collapsible="offcanvas">
						<SidebarHeader className="gap-3 p-4 border-b">
							<div className="flex items-center justify-between gap-2">
								<div className="flex items-center gap-2.5 min-w-0">
									<div className="size-7 rounded-md bg-primary text-primary-foreground flex items-center justify-center font-mono text-xs font-semibold shrink-0">
										A
									</div>
									<div className="min-w-0">
										<div className="text-sm font-semibold tracking-tight leading-none">
											ALICE
										</div>
										<div className="text-xs text-muted-foreground mt-0.5 truncate">
											Trace & Bundle Viewer
										</div>
									</div>
								</div>
								<div className="flex items-center gap-1 shrink-0">
									<Tooltip>
										<TooltipTrigger
											render={
												<Button
													variant="ghost"
													size="icon-sm"
													onClick={() => void loadLists()}
													aria-label="Reload from disk"
												/>
											}
										>
											<RefreshCw
												className={cn('size-4', loadingList && 'animate-spin')}
											/>
										</TooltipTrigger>
										<TooltipContent>Reload from disk</TooltipContent>
									</Tooltip>
									<Tooltip>
										<TooltipTrigger
											render={
												<Button
													variant="ghost"
													size="icon-sm"
													onClick={() => setDark((d) => !d)}
													aria-label="Toggle theme"
												/>
											}
										>
											{dark ? (
												<Sun className="size-4" />
											) : (
												<Moon className="size-4" />
											)}
										</TooltipTrigger>
										<TooltipContent>
											{dark ? 'Switch to light mode' : 'Switch to dark mode'}
										</TooltipContent>
									</Tooltip>
								</div>
							</div>

							<Tabs
								value={mode}
								onValueChange={(v) => setMode(v as 'runs' | 'bundles')}
							>
								<TabsList className="w-full grid grid-cols-2">
									<TabsTrigger value="runs">
										<Terminal className="size-3.5" />
										Runs
										<span className="font-mono text-xs text-muted-foreground">
											{runs.length}
										</span>
									</TabsTrigger>
									<TabsTrigger value="bundles">
										<Package className="size-3.5" />
										Bundles
										<span className="font-mono text-xs text-muted-foreground">
											{bundles.length}
										</span>
									</TabsTrigger>
								</TabsList>
							</Tabs>

							<div className="relative">
								<Search className="size-4 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
								<Input
									value={search}
									onChange={(e) => setSearch(e.target.value)}
									placeholder={
										mode === 'runs' ? 'Filter runs...' : 'Filter bundles...'
									}
									className="pl-8 pr-8"
								/>
								{search && (
									<Button
										variant="ghost"
										size="icon-xs"
										onClick={() => setSearch('')}
										className="absolute right-1.5 top-1/2 -translate-y-1/2"
										aria-label="Clear search"
									>
										<X className="size-3.5" />
									</Button>
								)}
							</div>

							{mode === 'runs' && worldFilter && (
								<div className="flex items-center gap-1.5">
									<Badge variant="secondary" className="gap-1.5 pr-1">
										<Layers className="size-3" />
										world: {worldFilter}
										<Button
											variant="ghost"
											size="icon-xs"
											className="size-4 rounded-full"
											onClick={() => setWorldFilter(null)}
											aria-label="Clear world filter"
										>
											<X className="size-3" />
										</Button>
									</Badge>
								</div>
							)}
						</SidebarHeader>

						<SidebarContent className="overflow-hidden">
							<ScrollArea className="h-full">
								<SidebarGroup>
									<SidebarGroupLabel>
										{mode === 'runs'
											? `Runs (${filteredRuns.length})`
											: `Bundles (${filteredBundles.length})`}
									</SidebarGroupLabel>
									<SidebarGroupContent>
										<SidebarMenu>
											{mode === 'runs' ? (
												filteredRuns.length === 0 ? (
													<div className="px-2 py-8 text-center text-xs text-muted-foreground">
														No runs match the current filter.
													</div>
												) : (
													filteredRuns.map((run) => {
														const active = run.id === selectedRunId;
														return (
															<SidebarMenuItem key={run.id}>
																<SidebarMenuButton
																	isActive={active}
																	onClick={() => {
																		setMode('runs');
																		setSelectedRunId(run.id);
																	}}
																	className="h-auto flex-col items-stretch gap-1 py-2.5 px-2.5"
																>
																	<div className="flex items-center justify-between gap-2 w-full">
																		<span className="text-sm font-medium truncate">
																			{run.world ?? 'Standalone Run'}
																		</span>
																		<div className="flex items-center gap-1 shrink-0">
																			{run.isLocal && (
																				<Badge
																					variant="outline"
																					className="font-mono text-[10px]"
																				>
																					local
																				</Badge>
																			)}
																			{(run.hasThinkingText ||
																				run.reasoningTokens > 0) && (
																				<Badge
																					variant={
																						run.hasThinkingText
																							? 'secondary'
																							: 'outline'
																					}
																					title={
																						run.hasThinkingText
																							? `Thinking (${run.thinkingLevel}) with CoT text`
																							: `Thinking (${run.thinkingLevel}) — ${run.reasoningTokens} reasoning tokens`
																					}
																				>
																					<Brain className="size-3" />
																					{run.thinkingLevel}
																				</Badge>
																			)}
																		</div>
																	</div>

																	<div className="text-xs font-mono text-muted-foreground truncate">
																		{run.id}
																	</div>

																	{run.promptPreview && (
																		<p className="text-xs text-muted-foreground line-clamp-2 leading-snug whitespace-normal">
																			{run.promptPreview}
																		</p>
																	)}

																	<div className="flex items-center flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] text-muted-foreground font-mono">
																		<span className="truncate max-w-30">
																			{run.model}
																		</span>
																		<span className="inline-flex items-center gap-1">
																			<Clock className="size-3" />
																			{formatDuration(run.guestDurationMs)}
																		</span>
																		<span>{run.toolCallCount} tools</span>
																	</div>
																</SidebarMenuButton>
															</SidebarMenuItem>
														);
													})
												)
											) : filteredBundles.length === 0 ? (
												<div className="px-2 py-8 text-center text-xs text-muted-foreground">
													No bundles match the current filter.
												</div>
											) : (
												filteredBundles.map((bundle) => {
													const active = bundle.name === selectedBundleName;
													return (
														<SidebarMenuItem key={bundle.name}>
															<SidebarMenuButton
																isActive={active}
																onClick={() => {
																	setMode('bundles');
																	setSelectedBundleName(bundle.name);
																}}
																className="h-auto flex-col items-stretch gap-1 py-2.5 px-2.5"
															>
																<div className="flex items-center justify-between gap-2 w-full">
																	<span className="text-sm font-medium truncate">
																		{bundle.title}
																	</span>
																	<Badge
																		variant={
																			bundle.sourceStatus === 'fresh'
																				? 'secondary'
																				: 'outline'
																		}
																		className="capitalize shrink-0"
																	>
																		{bundle.auditStatus}
																	</Badge>
																</div>
																<div className="text-xs font-mono text-muted-foreground truncate">
																	{bundle.name}
																</div>
																<div className="text-[11px] font-mono text-muted-foreground">
																	{formatIsoShort(bundle.clock)}
																</div>
																<div className="flex items-center gap-2.5 text-[11px] text-muted-foreground font-mono">
																	<span>{bundle.seedPagesCount} pages</span>
																	<span>{bundle.homeFilesCount} files</span>
																	<span>{bundle.loreCount} lore</span>
																</div>
															</SidebarMenuButton>
														</SidebarMenuItem>
													);
												})
											)}
										</SidebarMenu>
									</SidebarGroupContent>
								</SidebarGroup>
							</ScrollArea>
						</SidebarContent>

						<SidebarFooter className="p-3 border-t">
							<input
								ref={fileInputRef}
								type="file"
								multiple
								accept=".jsonl,.json,.yaml,.yml"
								className="hidden"
								onChange={(e) => {
									if (e.target.files && e.target.files.length > 0) {
										void handleLocalFiles(e.target.files);
										e.target.value = '';
									}
								}}
							/>
							<Button
								variant="outline"
								className="w-full"
								onClick={() => fileInputRef.current?.click()}
							>
								<FileUp className="size-4" />
								Open or drop local file
							</Button>
						</SidebarFooter>
					</Sidebar>

					<SidebarInset className="min-w-0 h-full overflow-hidden flex flex-col">
						<header className="h-12 shrink-0 border-b px-4 flex items-center gap-2 bg-background">
							<SidebarTrigger />
							<Separator orientation="vertical" className="h-4" />
							<span className="text-sm text-muted-foreground font-mono truncate">
								{mode === 'runs'
									? (selectedRunId ?? 'Runs')
									: (selectedBundleName ?? 'Bundles')}
							</span>
						</header>

						<div className="flex-1 min-h-0 overflow-hidden">
							{error && (
								<div className="max-w-4xl mx-auto px-6 pt-6">
									<Alert variant="destructive">
										<AlertCircle className="size-4" />
										<AlertDescription>{error}</AlertDescription>
									</Alert>
								</div>
							)}

							{loadingDetail ? (
								<div className="h-full flex items-center justify-center text-sm text-muted-foreground gap-2">
									<Loader2 className="size-4 animate-spin" />
									<span>Loading...</span>
								</div>
							) : mode === 'runs' ? (
								activeTrace ? (
									<RunView
										trace={activeTrace}
										onOpenBundle={(worldName) => {
											setMode('bundles');
											setSelectedBundleName(worldName);
										}}
									/>
								) : (
									<div className="h-full flex items-center justify-center text-sm text-muted-foreground">
										Select a run from the sidebar or drop a{' '}
										<code className="font-mono mx-1">.jsonl</code> file.
									</div>
								)
							) : activeBundle ? (
								<BundleView
									bundle={activeBundle}
									onViewRunsForWorld={(worldName) => {
										setWorldFilter(worldName);
										setMode('runs');
										const match = runs.find((r) => r.world === worldName);
										if (match) setSelectedRunId(match.id);
									}}
								/>
							) : (
								<div className="h-full flex items-center justify-center text-sm text-muted-foreground">
									Select a bundle from the sidebar or drop a{' '}
									<code className="font-mono mx-1">.bundle.yaml</code> file.
								</div>
							)}
						</div>
					</SidebarInset>
				</SidebarProvider>

				{dragging && (
					<div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-xs flex items-center justify-center pointer-events-none">
						<Card className="border-2 border-dashed px-8 py-6 text-center shadow-lg">
							<FileUp className="size-8 mx-auto text-muted-foreground" />
							<div className="text-sm font-medium mt-2">
								Drop .jsonl, .world.json, or .bundle.yaml
							</div>
						</Card>
					</div>
				)}
			</div>
		</TooltipProvider>
	);
}
