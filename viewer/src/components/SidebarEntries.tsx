import {
	cn,
	formatIsoShort,
	type RunSummary,
	type WorldSummary,
} from '@alice/shared';
import { Badge } from '@alice/shared/components/ui/badge';
import { Button } from '@alice/shared/components/ui/button';
import {
	SidebarMenuButton,
	SidebarMenuItem,
	useSidebar,
} from '@alice/shared/components/ui/sidebar';
import { Cpu, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { WorldStatusBadge } from './world/dialogs/WorldDetailsDialog.tsx';

interface EntryProps {
	active: boolean;
	onSelect: () => void;
	onDelete: () => void;
}

function SidebarEntry({
	active,
	onSelect,
	onDelete,
	title,
	status,
	deleteLabel,
	children,
}: EntryProps & {
	title: string;
	status: ReactNode;
	deleteLabel?: string;
	children: ReactNode;
}) {
	const { isMobile, setOpenMobile } = useSidebar();
	return (
		<SidebarMenuItem className="group/entry">
			<SidebarMenuButton
				isActive={active}
				aria-current={active ? 'true' : undefined}
				onClick={() => {
					onSelect();
					if (isMobile) setOpenMobile(false);
				}}
				className="h-auto flex-col items-stretch gap-1 rounded-lg border border-transparent px-3 py-2.5 text-left transition-colors data-active:border-wonderland-gold/45 data-active:bg-card data-active:shadow-sm"
			>
				<span className="flex items-center justify-between gap-1.5">
					<span
						title={title}
						className="truncate font-serif text-[17px] font-semibold leading-6 tracking-tight"
					>
						{title}
					</span>
					{status}
				</span>
				{children}
			</SidebarMenuButton>
			{deleteLabel && (
				<Button
					variant="ghost"
					size="icon-xs"
					onClick={onDelete}
					aria-label={deleteLabel}
					title={deleteLabel}
					className="absolute right-1.5 bottom-1.5 bg-sidebar text-muted-foreground opacity-0 hover:bg-card hover:text-destructive group-hover/entry:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
				>
					<Trash2 className="size-3.5" strokeWidth={1.75} />
				</Button>
			)}
		</SidebarMenuItem>
	);
}

function ActiveStatus({ label, idle }: { label: string; idle?: boolean }) {
	return (
		<Badge variant="secondary" className="gap-1.5 text-[11px] capitalize">
			<span
				className={cn(
					'size-1.5 shrink-0 rounded-full',
					idle ? 'bg-emerald-500' : 'bg-amber-500 motion-safe:animate-pulse',
				)}
			/>
			{label}
		</Badge>
	);
}

export function RunEntry({
	run,
	worldTitle,
	...props
}: EntryProps & { run: RunSummary; worldTitle?: string }) {
	const status = run.liveStatus || (run.isLocked ? 'Running (CLI)' : null);
	const started = formatIsoShort(run.timestamp);
	return (
		<SidebarEntry
			{...props}
			title={worldTitle || run.world || 'Unknown world'}
			status={
				status ? (
					<ActiveStatus label={status} idle={run.liveStatus === 'idle'} />
				) : (
					<time
						dateTime={run.timestamp}
						title={started}
						className="shrink-0 font-mono text-[11px] text-muted-foreground"
					>
						{started.slice(5, 16)}
					</time>
				)
			}
			deleteLabel={!status ? `Delete run ${run.id}` : undefined}
		>
			{run.model && run.model !== 'unknown' && (
				<span
					className="flex min-w-0 items-center gap-1.5 font-mono text-xs text-muted-foreground"
					title={run.model}
				>
					<Cpu className="size-3 text-wonderland-teal" strokeWidth={1.75} />
					<span className="truncate">{run.model}</span>
				</span>
			)}
			<span className="truncate pr-4 text-xs font-normal leading-5 text-muted-foreground">
				{run.promptPreview || started}
			</span>
		</SidebarEntry>
	);
}

export function WorldEntry({
	world,
	hasLiveRun,
	...props
}: EntryProps & { world: WorldSummary; hasLiveRun: boolean }) {
	const enchanting = world.isEnchanting || world.externalEnchanting;
	return (
		<SidebarEntry
			{...props}
			title={world.title}
			status={
				enchanting ? (
					<ActiveStatus
						label={world.isEnchanting ? 'Enchanting' : 'Enchanting (CLI)'}
					/>
				) : (
					<WorldStatusBadge
						hasBundle={world.hasBundle}
						auditStatus={world.auditStatus}
						sourceStatus={world.sourceStatus}
					/>
				)
			}
			deleteLabel={
				!enchanting && !hasLiveRun ? `Delete world ${world.name}` : undefined
			}
		>
			<span
				className="truncate pr-4 font-mono text-xs leading-5 text-muted-foreground"
				title={world.name}
			>
				{world.name}
			</span>
		</SidebarEntry>
	);
}
