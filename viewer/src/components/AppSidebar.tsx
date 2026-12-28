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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select';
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
} from '@/components/ui/sidebar';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from '@/components/ui/tooltip';
import type { AppMode, ResolvedTheme, ThemePreference } from '@/lib/store';
import type { RunSummary, WorldSummary } from '@/lib/types';
import { cn, formatIsoShort } from '@/lib/utils';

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
			<SidebarHeader className="gap-3 p-4 border-b">
				<div className="flex items-center justify-between gap-2">
					<div className="flex items-center gap-2.5 min-w-0">
						<div className="size-7 rounded-md bg-primary text-primary-foreground flex items-center justify-center font-mono text-xs font-semibold shrink-0">
							A
						</div>
						<div className="min-w-0">
							<div className="text-sm font-semibold tracking-tight leading-none truncate">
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
									/>
								}
							>
								<Settings className="size-4" />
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
									/>
								}
							>
								<RefreshCw
									className={cn('size-4', listLoading && 'animate-spin')}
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

				<Tabs value={mode} onValueChange={(v) => onModeChange(v as AppMode)}>
					<TabsList className="w-full grid grid-cols-2">
						<TabsTrigger value="runs" className="gap-1.5">
							<Terminal className="size-3.5" />
							Runs
							{hasLiveRun && (
								<span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
							)}
							<span className="font-mono text-xs text-muted-foreground">
								{runsCount}
							</span>
						</TabsTrigger>
						<TabsTrigger value="worlds" className="gap-1.5">
							<Globe className="size-3.5" />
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
						<Plus className="size-4" />
						New Run
					</Button>
				) : (
					<Button size="sm" className="w-full" onClick={onNewWorld}>
						<Plus className="size-4" />
						New World
					</Button>
				)}

				<div className="relative">
					<Search className="size-4 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
							<X className="size-3.5" />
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
								<Layers className="size-3.5 text-muted-foreground shrink-0" />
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
								<X className="size-3.5" />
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
																<Cpu className="size-3 shrink-0 opacity-70" />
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
															<Trash2 className="size-3.5" />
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
														<Trash2 className="size-3.5" />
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
