import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
	AlertCircle,
	Brain,
	Clock,
	Globe,
	Layers,
	Loader2,
	Monitor,
	Moon,
	Plus,
	RefreshCw,
	Search,
	Settings,
	Sun,
	Terminal,
	Trash2,
	X,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import {
	Sidebar,
	SidebarContent,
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
import { NewRunView } from './components/NewRunView.tsx';
import { RunView } from './components/RunView.tsx';
import { SettingsDialog } from './components/SettingsDialog.tsx';
import {
	deleteRun,
	fetchConfig,
	fetchRunDetail,
	fetchRuns,
	fetchWorldDetail,
	fetchWorlds,
} from './lib/api.ts';
import { cn, formatDuration, formatIsoShort } from './lib/utils.ts';

type ThemePreference = 'light' | 'dark' | 'system';

const THEME_STORAGE_KEY = 'alice-viewer-theme';
const THEME_CYCLE: readonly ThemePreference[] = ['system', 'light', 'dark'];

function getSystemTheme(): 'light' | 'dark' {
	if (typeof window === 'undefined') return 'light';
	return window.matchMedia('(prefers-color-scheme: dark)').matches
		? 'dark'
		: 'light';
}

function getInitialTheme(): ThemePreference {
	if (typeof window === 'undefined') return 'system';
	const saved = localStorage.getItem(THEME_STORAGE_KEY);
	if (saved === 'light' || saved === 'dark' || saved === 'system') {
		return saved;
	}
	return 'system';
}

function applyResolvedTheme(resolved: 'light' | 'dark') {
	const root = document.documentElement;
	root.classList.remove('light', 'dark');
	root.classList.add(resolved);
}

export function App() {
	const queryClient = useQueryClient();

	const [theme, setTheme] = useState<ThemePreference>(getInitialTheme);
	const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() => {
		const initial = getInitialTheme();
		return initial === 'system' ? getSystemTheme() : initial;
	});

	const [mode, setMode] = useState<'runs' | 'worlds'>('runs');
	const [composingNewRun, setComposingNewRun] = useState(false);
	const [newRunInitialWorld, setNewRunInitialWorld] = useState<string | null>(
		null,
	);
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [pendingDeleteRunId, setPendingDeleteRunId] = useState<string | null>(
		null,
	);

	const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
	const [selectedWorldName, setSelectedWorldName] = useState<string | null>(
		null,
	);

	const [search, setSearch] = useState('');
	const [worldFilter, setWorldFilter] = useState<string | null>(null);

	useEffect(() => {
		localStorage.setItem(THEME_STORAGE_KEY, theme);
		const resolved = theme === 'system' ? getSystemTheme() : theme;
		setResolvedTheme(resolved);
		applyResolvedTheme(resolved);
	}, [theme]);

	useEffect(() => {
		const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
		const handleChange = () => {
			if (theme === 'system') {
				const resolved = getSystemTheme();
				setResolvedTheme(resolved);
				applyResolvedTheme(resolved);
			}
		};
		mediaQuery.addEventListener('change', handleChange);
		return () => mediaQuery.removeEventListener('change', handleChange);
	}, [theme]);

	const nextTheme =
		THEME_CYCLE[(THEME_CYCLE.indexOf(theme) + 1) % THEME_CYCLE.length] ??
		'system';

	const configQuery = useQuery({
		queryKey: ['config'],
		queryFn: fetchConfig,
	});

	const runsQuery = useQuery({
		queryKey: ['runs'],
		queryFn: fetchRuns,
	});

	const worldsQuery = useQuery({
		queryKey: ['worlds'],
		queryFn: fetchWorlds,
	});

	const runs = runsQuery.data?.runs ?? [];
	const activeRun = runsQuery.data?.activeRun ?? null;
	const worlds = worldsQuery.data?.worlds ?? [];
	const activeEnrich = worldsQuery.data?.activeEnrich ?? null;

	useEffect(() => {
		if (!selectedRunId && !composingNewRun && runs.length > 0) {
			setSelectedRunId(runs[0]?.id ?? null);
		}
	}, [selectedRunId, composingNewRun, runs]);

	useEffect(() => {
		if (!selectedWorldName && worlds.length > 0) {
			setSelectedWorldName(worlds[0]?.name ?? null);
		}
	}, [selectedWorldName, worlds]);

	const runDetailQuery = useQuery({
		queryKey: ['run', selectedRunId],
		queryFn: () => fetchRunDetail(selectedRunId ?? ''),
		enabled: mode === 'runs' && !composingNewRun && Boolean(selectedRunId),
	});

	const worldDetailQuery = useQuery({
		queryKey: ['world', selectedWorldName],
		queryFn: () => fetchWorldDetail(selectedWorldName ?? ''),
		enabled: mode === 'worlds' && Boolean(selectedWorldName),
	});

	const activeTrace = runDetailQuery.data?.trace ?? null;
	const activeRunForView =
		runDetailQuery.data?.activeRun ??
		(activeRun?.runId === selectedRunId ? activeRun : null);
	const activeWorld = worldDetailQuery.data ?? null;

	const handleReload = useCallback(() => {
		void queryClient.invalidateQueries({ queryKey: ['runs'] });
		void queryClient.invalidateQueries({ queryKey: ['worlds'] });
		void queryClient.invalidateQueries({ queryKey: ['config'] });
		if (selectedRunId) {
			void queryClient.invalidateQueries({ queryKey: ['run', selectedRunId] });
		}
		if (selectedWorldName) {
			void queryClient.invalidateQueries({
				queryKey: ['world', selectedWorldName],
			});
		}
	}, [queryClient, selectedRunId, selectedWorldName]);

	const handleRunUpdated = useCallback(() => {
		void queryClient.invalidateQueries({ queryKey: ['runs'] });
		if (selectedRunId) {
			void queryClient.invalidateQueries({ queryKey: ['run', selectedRunId] });
		}
	}, [queryClient, selectedRunId]);

	const handleWorldUpdated = useCallback(() => {
		void queryClient.invalidateQueries({ queryKey: ['worlds'] });
		if (selectedWorldName) {
			void queryClient.invalidateQueries({
				queryKey: ['world', selectedWorldName],
			});
		}
	}, [queryClient, selectedWorldName]);

	const deleteRunMutation = useMutation({
		mutationFn: (runId: string) => deleteRun(runId),
		onSuccess: (_data, deletedId) => {
			queryClient.removeQueries({ queryKey: ['run', deletedId] });
			void queryClient.invalidateQueries({ queryKey: ['runs'] });
			setPendingDeleteRunId(null);
			if (selectedRunId === deletedId) {
				const next = runs.find((r) => r.id !== deletedId);
				setSelectedRunId(next?.id ?? null);
			}
		},
	});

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
	const filteredWorlds = worlds.filter((w) => {
		if (!q) return true;
		return (
			w.name.toLowerCase().includes(q) ||
			w.title.toLowerCase().includes(q) ||
			w.builderModel.toLowerCase().includes(q)
		);
	});

	const hasLiveRun =
		activeRun !== null &&
		activeRun.status !== 'ended' &&
		activeRun.status !== 'error';
	const hasLiveEnrich =
		activeEnrich !== null && activeEnrich.status === 'running';

	const listLoading = runsQuery.isFetching || worldsQuery.isFetching;
	const detailLoading =
		(mode === 'runs' &&
			!composingNewRun &&
			runDetailQuery.isPending &&
			Boolean(selectedRunId)) ||
		(mode === 'worlds' &&
			worldDetailQuery.isPending &&
			Boolean(selectedWorldName));

	const activeError =
		(runsQuery.error instanceof Error ? runsQuery.error.message : null) ??
		(worldsQuery.error instanceof Error ? worldsQuery.error.message : null) ??
		(mode === 'runs' &&
		!composingNewRun &&
		runDetailQuery.error instanceof Error
			? runDetailQuery.error.message
			: null) ??
		(mode === 'worlds' && worldDetailQuery.error instanceof Error
			? worldDetailQuery.error.message
			: null);

	const openNewRun = (worldName: string | null = null) => {
		setMode('runs');
		setNewRunInitialWorld(worldName);
		setComposingNewRun(true);
	};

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
											World & Agent Studio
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
													onClick={() => setSettingsOpen(true)}
													aria-label="Settings"
												/>
											}
										>
											<Settings className="size-4" />
										</TooltipTrigger>
										<TooltipContent>Settings (.env)</TooltipContent>
									</Tooltip>
									<Tooltip>
										<TooltipTrigger
											render={
												<Button
													variant="ghost"
													size="icon-sm"
													onClick={handleReload}
													aria-label="Reload from disk"
												/>
											}
										>
											<RefreshCw
												className={cn('size-4', listLoading && 'animate-spin')}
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
													onClick={() => setTheme(nextTheme)}
													aria-label={`Theme: ${theme}. Switch to ${nextTheme} mode`}
												/>
											}
										>
											{theme === 'system' ? (
												<Monitor className="size-4" />
											) : theme === 'dark' ? (
												<Moon className="size-4" />
											) : (
												<Sun className="size-4" />
											)}
										</TooltipTrigger>
										<TooltipContent>
											{theme === 'system'
												? `Theme: System (${resolvedTheme}) · Switch to light`
												: theme === 'light'
													? 'Theme: Light · Switch to dark'
													: 'Theme: Dark · Switch to system'}
										</TooltipContent>
									</Tooltip>
								</div>
							</div>

							<Tabs
								value={mode}
								onValueChange={(v) => {
									setMode(v as 'runs' | 'worlds');
									if (v === 'worlds') setComposingNewRun(false);
								}}
							>
								<TabsList className="w-full grid grid-cols-2">
									<TabsTrigger value="runs" className="gap-1.5">
										<Terminal className="size-3.5" />
										Runs
										{hasLiveRun && (
											<span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
										)}
										<span className="font-mono text-xs text-muted-foreground">
											{runs.length}
										</span>
									</TabsTrigger>
									<TabsTrigger value="worlds" className="gap-1.5">
										<Globe className="size-3.5" />
										Worlds
										{hasLiveEnrich && (
											<span className="size-1.5 rounded-full bg-amber-500 animate-pulse" />
										)}
										<span className="font-mono text-xs text-muted-foreground">
											{worlds.length}
										</span>
									</TabsTrigger>
								</TabsList>
							</Tabs>

							{mode === 'runs' && (
								<Button
									size="sm"
									className="w-full"
									variant={composingNewRun ? 'secondary' : 'default'}
									onClick={() => openNewRun(worldFilter)}
								>
									<Plus className="size-4" />
									New Run
								</Button>
							)}

							<div className="relative">
								<Search className="size-4 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
								<Input
									value={search}
									onChange={(e) => setSearch(e.target.value)}
									placeholder={
										mode === 'runs' ? 'Filter runs...' : 'Filter worlds...'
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
											: `Worlds (${filteredWorlds.length})`}
									</SidebarGroupLabel>
									<SidebarGroupContent>
										<SidebarMenu>
											{mode === 'runs' ? (
												filteredRuns.length === 0 ? (
													<div className="px-2 py-8 text-center text-xs text-muted-foreground">
														No runs yet. Click <strong>New Run</strong> to start
														one.
													</div>
												) : (
													filteredRuns.map((run) => {
														const active =
															!composingNewRun && run.id === selectedRunId;
														return (
															<SidebarMenuItem
																key={run.id}
																className="group/run relative"
															>
																<SidebarMenuButton
																	isActive={active}
																	onClick={() => {
																		setMode('runs');
																		setComposingNewRun(false);
																		setSelectedRunId(run.id);
																	}}
																	className="h-auto flex-col items-stretch gap-1 py-2.5 px-2.5"
																>
																	<div className="flex items-center justify-between gap-2 w-full">
																		<span className="flex items-center gap-1.5 text-sm font-medium truncate">
																			{run.liveStatus && (
																				<span
																					className={cn(
																						'size-2 rounded-full shrink-0',
																						run.liveStatus === 'idle'
																							? 'bg-emerald-500'
																							: 'bg-amber-500 animate-pulse',
																					)}
																				/>
																			)}
																			<span className="truncate">
																				{run.world ?? 'Standalone Run'}
																			</span>
																		</span>
																		<div className="flex items-center gap-1 shrink-0">
																			{run.liveStatus && (
																				<Badge
																					variant="secondary"
																					className="font-mono text-[10px] capitalize"
																				>
																					{run.liveStatus}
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
																{!run.liveStatus && (
																	<Button
																		variant="ghost"
																		size="icon-xs"
																		onClick={(e) => {
																			e.stopPropagation();
																			setPendingDeleteRunId(run.id);
																		}}
																		aria-label={`Delete run ${run.id}`}
																		title="Delete run trace"
																		className="absolute right-1.5 bottom-1.5 opacity-0 group-hover/run:opacity-100 focus:opacity-100 text-muted-foreground hover:text-destructive bg-sidebar/80"
																	>
																		<Trash2 className="size-3.5" />
																	</Button>
																)}
															</SidebarMenuItem>
														);
													})
												)
											) : filteredWorlds.length === 0 ? (
												<div className="px-2 py-8 text-center text-xs text-muted-foreground">
													No worlds match the current filter.
												</div>
											) : (
												filteredWorlds.map((world) => {
													const active = world.name === selectedWorldName;
													return (
														<SidebarMenuItem key={world.name}>
															<SidebarMenuButton
																isActive={active}
																onClick={() => {
																	setMode('worlds');
																	setComposingNewRun(false);
																	setSelectedWorldName(world.name);
																}}
																className="h-auto flex-col items-stretch gap-1 py-2.5 px-2.5"
															>
																<div className="flex items-center justify-between gap-2 w-full">
																	<span className="flex items-center gap-1.5 text-sm font-medium truncate">
																		{world.isEnriching && (
																			<span className="size-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
																		)}
																		<span className="truncate">
																			{world.title}
																		</span>
																	</span>
																	<Badge
																		variant={
																			world.isEnriching
																				? 'default'
																				: world.sourceStatus === 'fresh'
																					? 'secondary'
																					: 'outline'
																		}
																		className="capitalize shrink-0"
																	>
																		{world.isEnriching
																			? 'enriching'
																			: world.auditStatus}
																	</Badge>
																</div>
																<div className="text-xs font-mono text-muted-foreground truncate">
																	{world.name}
																</div>
																{world.clock && (
																	<div className="text-[11px] font-mono text-muted-foreground">
																		{formatIsoShort(world.clock)}
																	</div>
																)}
																<div className="flex items-center flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] text-muted-foreground font-mono">
																	{world.hasBundle ? (
																		<>
																			<span>{world.seedPagesCount} pages</span>
																			<span>{world.homeFilesCount} files</span>
																			<span>{world.loreCount} lore</span>
																		</>
																	) : (
																		<span>{world.loreCount} seed lore</span>
																	)}
																	{world.hasCheckpoint && (
																		<span>checkpoint</span>
																	)}
																	{world.hasEnrichTrace && <span>trace</span>}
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
					</Sidebar>

					<SidebarInset className="min-w-0 h-full overflow-hidden flex flex-col">
						<header className="h-12 shrink-0 border-b px-4 flex items-center gap-2 bg-background">
							<SidebarTrigger />
							<Separator orientation="vertical" className="h-4" />
							<span className="text-sm text-muted-foreground font-mono truncate">
								{mode === 'runs'
									? composingNewRun
										? 'New Run'
										: (selectedRunId ?? 'Runs')
									: (selectedWorldName ?? 'Worlds')}
							</span>
						</header>

						<div className="flex-1 min-h-0 overflow-hidden">
							{activeError && (
								<div className="max-w-4xl mx-auto px-6 pt-6">
									<Alert variant="destructive">
										<AlertCircle className="size-4" />
										<AlertDescription>{activeError}</AlertDescription>
									</Alert>
								</div>
							)}

							{mode === 'runs' && composingNewRun ? (
								<NewRunView
									worlds={worlds}
									config={configQuery.data}
									initialWorld={newRunInitialWorld}
									activeRun={activeRun}
									onRunStarted={(runId) => {
										setComposingNewRun(false);
										setSelectedRunId(runId);
									}}
									onOpenActiveRun={(runId) => {
										setComposingNewRun(false);
										setSelectedRunId(runId);
									}}
									onGoToWorlds={() => {
										setComposingNewRun(false);
										setMode('worlds');
									}}
								/>
							) : detailLoading ? (
								<div className="h-full flex items-center justify-center text-sm text-muted-foreground gap-2">
									<Loader2 className="size-4 animate-spin" />
									<span>Loading...</span>
								</div>
							) : mode === 'runs' && activeTrace ? (
								<RunView
									trace={activeTrace}
									activeRun={activeRunForView}
									onOpenBundle={(worldName) => {
										setMode('worlds');
										setComposingNewRun(false);
										setSelectedWorldName(worldName);
									}}
									onRunUpdated={handleRunUpdated}
									onDeleteRun={(runId) => setPendingDeleteRunId(runId)}
								/>
							) : mode === 'worlds' && activeWorld ? (
								<BundleView
									bundle={activeWorld}
									config={configQuery.data}
									activeEnrich={activeEnrich}
									onViewRunsForWorld={(worldName) => {
										setWorldFilter(worldName);
										setMode('runs');
										setComposingNewRun(false);
										const firstMatching = runs.find(
											(r) => r.world === worldName,
										);
										if (firstMatching) setSelectedRunId(firstMatching.id);
									}}
									onStartRunForWorld={(worldName) => openNewRun(worldName)}
									onWorldUpdated={handleWorldUpdated}
								/>
							) : (
								<div className="h-full flex flex-col items-center justify-center p-8 text-center text-muted-foreground gap-4">
									<p className="text-sm">
										{mode === 'runs'
											? 'Select a run or start a new one.'
											: 'Select a world from the sidebar.'}
									</p>
									{mode === 'runs' && (
										<Button onClick={() => openNewRun(worldFilter)}>
											<Plus className="size-4" />
											New Run
										</Button>
									)}
								</div>
							)}
						</div>
					</SidebarInset>
				</SidebarProvider>

				<SettingsDialog
					open={settingsOpen}
					onOpenChange={setSettingsOpen}
					config={configQuery.data}
					worlds={worlds}
				/>

				<Dialog
					open={pendingDeleteRunId !== null}
					onOpenChange={(open) => {
						if (!open && !deleteRunMutation.isPending) {
							setPendingDeleteRunId(null);
							deleteRunMutation.reset();
						}
					}}
				>
					<DialogContent className="sm:max-w-md">
						<DialogHeader>
							<DialogTitle>Delete run trace?</DialogTitle>
							<DialogDescription>
								This permanently deletes{' '}
								<code className="font-mono text-xs">
									{pendingDeleteRunId}.jsonl
								</code>{' '}
								and its paired{' '}
								<code className="font-mono text-xs">.world.json</code> file from
								disk.
							</DialogDescription>
						</DialogHeader>
						{deleteRunMutation.isError && (
							<Alert variant="destructive">
								<AlertCircle className="size-4" />
								<AlertDescription>
									{deleteRunMutation.error instanceof Error
										? deleteRunMutation.error.message
										: String(deleteRunMutation.error)}
								</AlertDescription>
							</Alert>
						)}
						<DialogFooter>
							<Button
								variant="outline"
								disabled={deleteRunMutation.isPending}
								onClick={() => {
									setPendingDeleteRunId(null);
									deleteRunMutation.reset();
								}}
							>
								Cancel
							</Button>
							<Button
								variant="destructive"
								disabled={deleteRunMutation.isPending || !pendingDeleteRunId}
								onClick={() => {
									if (pendingDeleteRunId) {
										deleteRunMutation.mutate(pendingDeleteRunId);
									}
								}}
							>
								{deleteRunMutation.isPending && (
									<Loader2 className="mr-1.5 size-3.5 animate-spin" />
								)}
								Delete
							</Button>
						</DialogFooter>
					</DialogContent>
				</Dialog>
			</div>
		</TooltipProvider>
	);
}
