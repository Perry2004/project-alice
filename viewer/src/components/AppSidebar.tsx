import type { RunSummary, WorldSummary } from '@alice/shared';
import { cn, ProjectWordmark } from '@alice/shared';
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
	useSidebar,
} from '@alice/shared/components/ui/sidebar';
import { Tabs, TabsList, TabsTrigger } from '@alice/shared/components/ui/tabs';
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from '@alice/shared/components/ui/tooltip';
import {
	Globe,
	Layers,
	Plus,
	RefreshCw,
	Search,
	Settings,
	Terminal,
	X,
} from 'lucide-react';
import type { AppMode } from '@/lib/store';
import { RunEntry, WorldEntry } from './SidebarEntries.tsx';

const ALL_WORLDS_VALUE = '__all__';

interface AppSidebarProps {
	mode: AppMode;
	onModeChange: (mode: AppMode) => void;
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
	worldTitles: Map<string, string>;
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
	worldTitles,
	onWorldFilterChange,
	onSelectRun,
	onSelectWorld,
	onNewRun,
	onNewWorld,
	onRequestDeleteRun,
	onRequestDeleteWorld,
}: AppSidebarProps) {
	const { isMobile, setOpenMobile } = useSidebar();
	const handleCreate = () => {
		if (isMobile) setOpenMobile(false);
		if (mode === 'runs') onNewRun();
		else onNewWorld();
	};
	const matches = mode === 'runs' ? filteredRuns.length : filteredWorlds.length;
	const filtering = search || (mode === 'runs' && worldFilter);

	return (
		<Sidebar collapsible="offcanvas" className="border-sidebar-border">
			<SidebarHeader className="wonderland-header-rule gap-3 border-b px-4 pt-0 pb-4">
				<div className="wonderland-header-rule -mx-4 flex h-14 shrink-0 items-center justify-between gap-1 border-b bg-background/75 px-4">
					<ProjectWordmark />
					<div className="flex shrink-0 items-center">
						<Tooltip>
							<TooltipTrigger
								render={
									<Button
										variant="ghost"
										size="icon-sm"
										onClick={() => {
											if (isMobile) setOpenMobile(false);
											onOpenSettings();
										}}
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
					</div>
				</div>

				<Tabs value={mode} onValueChange={(v) => onModeChange(v as AppMode)}>
					<TabsList
						className="grid min-h-10 w-full grid-cols-2"
						aria-label="Workspace"
					>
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

				<Button
					variant="gilt"
					className="h-10 w-full gap-2"
					onClick={handleCreate}
				>
					<Plus className="size-4" strokeWidth={1.75} />
					{mode === 'runs' ? 'New Run' : 'New World'}
				</Button>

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
						aria-label={mode === 'runs' ? 'Filter runs' : 'Filter worlds'}
						className="bg-card/80 pl-8 pr-8 shadow-none"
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
								className="w-full min-w-0 bg-card/80 text-xs shadow-none"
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
					<SidebarGroup className="p-2.5">
						{filtering && (
							<SidebarGroupLabel>
								{matches} matching {mode}
							</SidebarGroupLabel>
						)}
						<SidebarGroupContent>
							<SidebarMenu className="gap-1">
								{matches === 0 ? (
									<li className="px-2 py-8 text-center text-sm text-muted-foreground">
										{filtering ? `No matching ${mode}.` : `No ${mode} yet.`}
									</li>
								) : mode === 'runs' ? (
									filteredRuns.map((run) => (
										<RunEntry
											key={run.id}
											run={run}
											worldTitle={
												run.world ? worldTitles.get(run.world) : undefined
											}
											active={run.id === selectedRunId}
											onSelect={() => onSelectRun(run.id)}
											onDelete={() => onRequestDeleteRun(run.id)}
										/>
									))
								) : (
									filteredWorlds.map((world) => (
										<WorldEntry
											key={world.name}
											world={world}
											active={world.name === selectedWorldName}
											hasLiveRun={activeRunWorlds.has(world.name)}
											onSelect={() => onSelectWorld(world.name)}
											onDelete={() => onRequestDeleteWorld(world.name)}
										/>
									))
								)}
							</SidebarMenu>
						</SidebarGroupContent>
					</SidebarGroup>
				</ScrollArea>
			</SidebarContent>
		</Sidebar>
	);
}
