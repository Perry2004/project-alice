import type { RunSummary, WorldSummary } from '@alice/shared';
import { cn, formatIsoShort } from '@alice/shared';
import { Badge } from '@alice/shared/components/ui/badge';
import { Button } from '@alice/shared/components/ui/button';
import { Input } from '@alice/shared/components/ui/input';
import { ScrollArea } from '@alice/shared/components/ui/scroll-area';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@alice/shared/components/ui/select';
import {
	Sidebar,
	SidebarContent,
	SidebarGroup,
	SidebarGroupContent,
	SidebarGroupLabel,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
} from '@alice/shared/components/ui/sidebar';
import { Tabs, TabsList, TabsTrigger } from '@alice/shared/components/ui/tabs';
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from '@alice/shared/components/ui/tooltip';
import {
	Cpu,
	Globe,
	Layers,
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
import type { AppMode, ResolvedTheme, ThemePreference } from '@/lib/store';

const ALL_WORLDS_VALUE = '__all__';

interface AppSidebarProps {
	mode: AppMode;
	onModeChange: (mode: AppMode) => void;
	theme: ThemePreference;
	resolvedTheme: ResolvedTheme;
	nextTheme: ThemePreference;
	onCycleTheme: () => void;
	listLoading: boolean;
	onReload: () => void;
	onOpenSettings: () => void;
	runsCount: number;
	worldsCount: number;
	filteredRuns: RunSummary[];
	filteredWorlds: WorldSummary[];
	selectedRunId: string | null;
	selectedWorldName: string | null;
	activeRunWorlds: Set<string>;
	hasLiveRun: boolean;
	hasLiveEnchant: boolean;
	search: string;
	onSearchChange: (value: string) => void;
	worldFilter: string | null;
	worldOptions: string[];
	onWorldFilterChange: (world: string | null) => void;
	onSelectRun: (runId: string) => void;
	onSelectWorld: (worldName: string) => void;
	onNewRun: () => void;
	onNewWorld: () => void;
	onRequestDeleteRun: (runId: string) => void;
	onRequestDeleteWorld: (worldName: string) => void;
}

export function AppSidebar({
	mode,
	onModeChange,
	theme,
	resolvedTheme,
	nextTheme,
	onCycleTheme,
	listLoading,
	onReload,
	onOpenSettings,
	runsCount,
	worldsCount,
	filteredRuns,
	filteredWorlds,
	selectedRunId,
	selectedWorldName,
	activeRunWorlds,
	hasLiveRun,
	hasLiveEnchant,
	search,
	onSearchChange,
	worldFilter,
	worldOptions,
	onWorldFilterChange,
	onSelectRun,
	onSelectWorld,
	onNewRun,
	onNewWorld,
	onRequestDeleteRun,
	onRequestDeleteWorld,
}: AppSidebarProps) {
	return (
		<Sidebar collapsible="offcanvas">
			<SidebarHeader className="gap-3 p-4 border-b wonderland-header-rule">
				<div className="flex items-center justify-between gap-2">
					<div className="flex items-center gap-2.5 min-w-0">
						<img
							src="/favicon.png"
							alt="Project ALICE"
							className="size-8 object-contain shrink-0 drop-shadow-[0_1px_2px_rgba(49,46,129,0.16)] dark:drop-shadow-[0_1px_4px_rgba(229,181,92,0.3)]"
						/>
						<div className="min-w-0">
							<div className="font-serif text-[16px] font-semibold tracking-tight text-primary leading-none truncate">
								Project ALICE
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
										onClick={onOpenSettings}
										aria-label="Settings"
										className="text-muted-foreground hover:text-primary"
									/>
								}
							>
								<Settings className="size-4" strokeWidth={1.75} />
							</TooltipTrigger>
							<TooltipContent>Settings</TooltipContent>
						</Tooltip>
						<Tooltip>
							<TooltipTrigger
								render={
									<Button
										variant="ghost"
										size="icon-sm"
										onClick={onReload}
										aria-label="Refresh"
										className="text-muted-foreground hover:text-primary"
									/>
								}
							>
								<RefreshCw
									className={cn('size-4', listLoading && 'animate-spin')}
									strokeWidth={1.75}
								/>
							</TooltipTrigger>
							<TooltipContent>Refresh</TooltipContent>
						</Tooltip>
						<Tooltip>
							<TooltipTrigger
								render={
									<Button
										variant="ghost"
										size="icon-sm"
										onClick={onCycleTheme}
										aria-label={`Theme: ${theme}. Switch to ${nextTheme} mode`}
										className="text-muted-foreground hover:text-wonderland-gold"
									/>
								}
							>
								{theme === 'system' ? (
									<Monitor className="size-4" strokeWidth={1.75} />
								) : theme === 'dark' ? (
									<Moon className="size-4" strokeWidth={1.75} />
								) : (
									<Sun className="size-4" strokeWidth={1.75} />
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

				<Tabs value={mode} onValueChange={(v) => onModeChange(v as AppMode)}>
					<TabsList className="w-full grid grid-cols-2">
						<TabsTrigger value="runs" className="gap-1.5">
							<Terminal
								className={cn(
									'size-3.5',
									mode === 'runs' && 'text-wonderland-teal',
								)}
								strokeWidth={1.75}
							/>
							Runs
							{hasLiveRun && (
								<span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
							)}
							<span className="font-mono text-xs text-muted-foreground">
								{runsCount}
							</span>
						</TabsTrigger>
						<TabsTrigger value="worlds" className="gap-1.5">
							<Globe
								className={cn(
									'size-3.5',
									mode === 'worlds' && 'text-wonderland-gold',
								)}
								strokeWidth={1.75}
							/>
							Worlds
							{hasLiveEnchant && (
								<span className="size-1.5 rounded-full bg-amber-500 animate-pulse" />
							)}
							<span className="font-mono text-xs text-muted-foreground">
								{worldsCount}
							</span>
						</TabsTrigger>
					</TabsList>
				</Tabs>

				{mode === 'runs' ? (
					<Button size="sm" className="w-full" onClick={onNewRun}>
						<Plus className="size-4" strokeWidth={1.75} />
						New Run
					</Button>
				) : (
					<Button size="sm" className="w-full" onClick={onNewWorld}>
						<Plus className="size-4" strokeWidth={1.75} />
						New World
					</Button>
				)}

				<div className="relative">
					<Search
						className="size-4 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
						strokeWidth={1.75}
					/>
					<Input
						value={search}
						onChange={(e) => onSearchChange(e.target.value)}
						placeholder={
							mode === 'runs' ? 'Filter runs...' : 'Filter worlds...'
						}
						className="pl-8 pr-8"
					/>
					{search && (
						<Button
							variant="ghost"
							size="icon-xs"
							onClick={() => onSearchChange('')}
							className="absolute right-1.5 inset-y-0 my-auto"
							aria-label="Clear search"
						>
							<X className="size-3.5" strokeWidth={1.75} />
						</Button>
					)}
				</div>

				{mode === 'runs' && (
					<div className="flex items-center gap-1.5">
						<Select
							value={worldFilter ?? ALL_WORLDS_VALUE}
							onValueChange={(value) =>
								onWorldFilterChange(
									!value || value === ALL_WORLDS_VALUE ? null : value,
								)
							}
						>
							<SelectTrigger
								size="sm"
								className="w-full min-w-0 text-xs"
								aria-label="Filter runs by world"
							>
								<Layers
									className="size-3.5 text-wonderland-gold shrink-0"
									strokeWidth={1.75}
								/>
								<SelectValue className="truncate">
									{worldFilter ? (
										<span className="truncate font-mono">{worldFilter}</span>
									) : (
										<span className="text-muted-foreground">All worlds</span>
									)}
								</SelectValue>
							</SelectTrigger>
							<SelectContent align="start">
								<SelectItem value={ALL_WORLDS_VALUE} className="text-xs">
									All worlds
								</SelectItem>
								{worldOptions.map((name) => (
									<SelectItem
										key={name}
										value={name}
										className="text-xs font-mono"
									>
										{name}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
						{worldFilter && (
							<Button
								variant="ghost"
								size="icon-sm"
								className="shrink-0"
								onClick={() => onWorldFilterChange(null)}
								aria-label="Clear world filter"
								title="Clear world filter"
							>
								<X className="size-3.5" strokeWidth={1.75} />
							</Button>
						)}
					</div>
				)}
			</SidebarHeader>

			<SidebarContent className="overflow-hidden">
				<ScrollArea className="h-full">
					<SidebarGroup>
						{(Boolean(search) || (mode === 'runs' && Boolean(worldFilter))) && (
							<SidebarGroupLabel>
								{mode === 'runs'
									? `${filteredRuns.length} matching runs`
									: `${filteredWorlds.length} matching worlds`}
							</SidebarGroupLabel>
						)}
						<SidebarGroupContent>
							<SidebarMenu>
								{mode === 'runs' ? (
									filteredRuns.length === 0 ? (
										<div className="px-2 py-8 text-center text-xs text-muted-foreground">
											{search || worldFilter
												? 'No matching runs.'
												: 'No runs yet.'}
										</div>
									) : (
										filteredRuns.map((run) => {
											const active = run.id === selectedRunId;
											const isExternalRun =
												!run.liveStatus && Boolean(run.isLocked);
											return (
												<SidebarMenuItem
													key={run.id}
													className="group/run relative"
												>
													<SidebarMenuButton
														isActive={active}
														onClick={() => onSelectRun(run.id)}
														className="h-auto flex-col items-stretch gap-0.5 py-2 px-2.5 pr-8"
													>
														<div className="flex items-center justify-between gap-2 w-full">
															<span className="flex items-center gap-1.5 text-sm font-medium truncate">
																{(run.liveStatus || isExternalRun) && (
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
																	{run.world ?? 'Unknown world'}
																</span>
															</span>
															{run.liveStatus ? (
																<Badge
																	variant="secondary"
																	className="font-mono text-[10px] capitalize shrink-0"
																>
																	{run.liveStatus}
																</Badge>
															) : isExternalRun ? (
																<Badge
																	variant="secondary"
																	className="font-mono text-[10px] shrink-0"
																>
																	Running (CLI)
																</Badge>
															) : null}
														</div>

														{run.model && run.model !== 'unknown' && (
															<div
																className="flex items-center gap-1 text-[11px] font-mono text-muted-foreground min-w-0"
																title={run.model}
															>
																<Cpu
																	className="size-3 shrink-0 text-wonderland-indigo/75"
																	strokeWidth={1.75}
																/>
																<span className="truncate">{run.model}</span>
															</div>
														)}

														<div className="text-xs text-muted-foreground/80 truncate">
															{run.promptPreview ||
																formatIsoShort(run.timestamp)}
														</div>
													</SidebarMenuButton>
													{!run.liveStatus && !isExternalRun && (
														<Button
															variant="ghost"
															size="icon-xs"
															onClick={(e) => {
																e.stopPropagation();
																onRequestDeleteRun(run.id);
															}}
															aria-label={`Delete run ${run.id}`}
															title="Delete run"
															className="absolute right-1.5 inset-y-0 my-auto opacity-0 group-hover/run:opacity-100 focus:opacity-100 text-muted-foreground hover:text-destructive bg-sidebar/80"
														>
															<Trash2 className="size-3.5" strokeWidth={1.75} />
														</Button>
													)}
												</SidebarMenuItem>
											);
										})
									)
								) : filteredWorlds.length === 0 ? (
									<div className="px-2 py-8 text-center text-xs text-muted-foreground">
										{search ? 'No matching worlds.' : 'No worlds found.'}
									</div>
								) : (
									filteredWorlds.map((world) => {
										const active = world.name === selectedWorldName;
										const isExternalEnchanting =
											!world.isEnchanting && Boolean(world.externalEnchanting);
										const isAnyEnchanting =
											world.isEnchanting || isExternalEnchanting;
										const hasLiveRunForThis = activeRunWorlds.has(world.name);
										return (
											<SidebarMenuItem
												key={world.name}
												className="group/world relative"
											>
												<SidebarMenuButton
													isActive={active}
													onClick={() => onSelectWorld(world.name)}
													className="h-auto flex-col items-stretch gap-0.5 py-2 px-2.5 pr-8"
												>
													<div className="flex items-center justify-between gap-2 w-full">
														<span className="flex items-center gap-1.5 text-sm font-medium truncate">
															{isAnyEnchanting && (
																<span className="size-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
															)}
															<span className="truncate">{world.title}</span>
														</span>
														<Badge
															variant={
																world.isEnchanting
																	? 'default'
																	: isExternalEnchanting ||
																			world.sourceStatus === 'fresh'
																		? 'secondary'
																		: 'outline'
															}
															className={
																isExternalEnchanting
																	? 'font-mono text-[10px] shrink-0'
																	: !world.isEnchanting &&
																			world.sourceStatus === 'stale'
																		? 'capitalize shrink-0 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400'
																		: 'capitalize shrink-0'
															}
														>
															{world.isEnchanting
																? 'enchanting'
																: isExternalEnchanting
																	? 'Enchanting (CLI)'
																	: world.auditStatus}
														</Badge>
													</div>
													<div className="text-xs font-mono text-muted-foreground truncate">
														{world.name}
													</div>
												</SidebarMenuButton>
												{!isAnyEnchanting && !hasLiveRunForThis && (
													<Button
														variant="ghost"
														size="icon-xs"
														onClick={(e) => {
															e.stopPropagation();
															onRequestDeleteWorld(world.name);
														}}
														aria-label={`Delete world ${world.name}`}
														title="Delete world"
														className="absolute right-1.5 inset-y-0 my-auto opacity-0 group-hover/world:opacity-100 focus:opacity-100 text-muted-foreground hover:text-destructive bg-sidebar/80"
													>
														<Trash2 className="size-3.5" strokeWidth={1.75} />
													</Button>
												)}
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
	);
}
