import { Globe, Pause, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from '@/components/ui/tooltip';
import type { RunTab } from '@/lib/store';
import { cn, formatDuration } from '@/lib/utils';

export function RunPausedPill({
	detail,
	pauseElapsedMs,
}: {
	detail?: string;
	pauseElapsedMs: number;
}) {
	return (
		<div className="pointer-events-none absolute bottom-4 inset-x-0 z-20 flex justify-center px-16">
			<Tooltip>
				<TooltipTrigger
					render={
						<div className="pointer-events-auto flex items-center gap-2 min-w-0 max-w-md rounded-full border bg-background/95 backdrop-blur px-3.5 py-1.5 text-xs shadow-md cursor-default" />
					}
				>
					<Pause
						className="size-3.5 shrink-0 text-wonderland-indigo animate-pulse"
						strokeWidth={1.75}
					/>
					<span className="truncate font-mono text-foreground">
						{detail ?? 'VM paused'}
					</span>
					{pauseElapsedMs > 0 && (
						<span className="shrink-0 font-mono text-muted-foreground tabular-nums">
							{formatDuration(pauseElapsedMs)}
						</span>
					)}
				</TooltipTrigger>
				<TooltipContent>
					<div className="space-y-0.5 text-xs min-w-0">
						<div className="break-all">
							{detail ?? 'Paused for host generation'}
						</div>
						{pauseElapsedMs > 0 && (
							<div className="font-mono opacity-80">
								{formatDuration(pauseElapsedMs)} paused
							</div>
						)}
					</div>
				</TooltipContent>
			</Tooltip>
		</div>
	);
}

export function TraceFilterControls({
	showThinking,
	setShowThinking,
	showTools,
	setShowTools,
	showSystem,
	setShowSystem,
	expandAll,
	toggleExpandAll,
}: {
	showThinking: boolean;
	setShowThinking: (v: boolean) => void;
	showTools: boolean;
	setShowTools: (v: boolean) => void;
	showSystem: boolean;
	setShowSystem: (v: boolean) => void;
	expandAll: boolean | null;
	toggleExpandAll: () => void;
}) {
	return (
		<div className="flex flex-wrap items-center gap-2">
			<div className="inline-flex flex-wrap items-center gap-x-3 gap-y-1.5 min-h-8 rounded-md border border-input bg-background px-2.5 py-1 shadow-xs">
				<Label
					className={cn(
						'flex items-center gap-1.5 text-xs font-medium cursor-pointer select-none transition-colors',
						showThinking ? 'text-foreground' : 'text-muted-foreground',
					)}
				>
					<Switch
						size="sm"
						checked={showThinking}
						onCheckedChange={setShowThinking}
					/>
					Thinking
				</Label>
				<Label
					className={cn(
						'flex items-center gap-1.5 text-xs font-medium cursor-pointer select-none transition-colors',
						showTools ? 'text-foreground' : 'text-muted-foreground',
					)}
				>
					<Switch
						size="sm"
						checked={showTools}
						onCheckedChange={setShowTools}
					/>
					Tools
				</Label>
				<Label
					className={cn(
						'flex items-center gap-1.5 text-xs font-medium cursor-pointer select-none transition-colors',
						showSystem ? 'text-foreground' : 'text-muted-foreground',
					)}
				>
					<Switch
						size="sm"
						checked={showSystem}
						onCheckedChange={setShowSystem}
					/>
					System
				</Label>
			</div>
			<Button
				variant={expandAll === true ? 'secondary' : 'outline'}
				size="sm"
				onClick={toggleExpandAll}
			>
				{expandAll === true ? 'Collapse All' : 'Expand All'}
			</Button>
		</div>
	);
}

export function RunTabsHeader({
	effectiveTab,
	turnsCount,
	worldPagesCount,
	showThinking,
	setShowThinking,
	showTools,
	setShowTools,
	showSystem,
	setShowSystem,
	expandAll,
	toggleExpandAll,
}: {
	effectiveTab: RunTab;
	turnsCount: number;
	worldPagesCount: number;
	showThinking: boolean;
	setShowThinking: (v: boolean) => void;
	showTools: boolean;
	setShowTools: (v: boolean) => void;
	showSystem: boolean;
	setShowSystem: (v: boolean) => void;
	expandAll: boolean | null;
	toggleExpandAll: () => void;
}) {
	const worldPagesEmpty = worldPagesCount === 0;
	return (
		<div className="flex flex-wrap items-center justify-between gap-2">
			<TabsList>
				<TabsTrigger value="trace">
					<Sparkles
						className={cn(
							'size-4',
							effectiveTab === 'trace' && 'text-wonderland-gold',
						)}
						strokeWidth={1.75}
					/>
					Trace
					<Badge variant="secondary" className="font-mono">
						{turnsCount}
					</Badge>
				</TabsTrigger>
				{worldPagesEmpty ? (
					<Tooltip>
						<TooltipTrigger render={<span className="inline-flex" />}>
							<TabsTrigger value="world-pages" disabled>
								<Globe className="size-4" strokeWidth={1.75} />
								World Pages
								<Badge variant="secondary" className="font-mono">
									0
								</Badge>
							</TabsTrigger>
						</TooltipTrigger>
						<TooltipContent>
							No world pages recorded for this run yet
						</TooltipContent>
					</Tooltip>
				) : (
					<TabsTrigger value="world-pages">
						<Globe
							className={cn(
								'size-4',
								effectiveTab === 'world-pages' && 'text-wonderland-teal',
							)}
							strokeWidth={1.75}
						/>
						World Pages
						<Badge variant="secondary" className="font-mono">
							{worldPagesCount}
						</Badge>
					</TabsTrigger>
				)}
			</TabsList>

			{effectiveTab === 'trace' && (
				<TraceFilterControls
					showThinking={showThinking}
					setShowThinking={setShowThinking}
					showTools={showTools}
					setShowTools={setShowTools}
					showSystem={showSystem}
					setShowSystem={setShowSystem}
					expandAll={expandAll}
					toggleExpandAll={toggleExpandAll}
				/>
			)}
		</div>
	);
}
