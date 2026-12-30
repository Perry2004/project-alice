import {
	type ActiveEnchantState,
	HomeFilesTab,
	LoreTab,
	PageBrowser,
	type ParsedBundle,
	WorldPremise,
} from '@alice/shared';
import { Alert, AlertDescription } from '@alice/shared/components/ui/alert';
import { Badge } from '@alice/shared/components/ui/badge';
import { Button } from '@alice/shared/components/ui/button';
import { ScrollArea } from '@alice/shared/components/ui/scroll-area';
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from '@alice/shared/components/ui/tabs';
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from '@alice/shared/components/ui/tooltip';
import { useMutation } from '@tanstack/react-query';
import {
	AlertCircle,
	ArrowDown,
	BookOpen,
	FileCode2,
	FolderOpen,
	Globe,
	Sparkles,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { useEnchantStream } from '@/hooks/use-enchant-stream';
import { useStickToBottom } from '@/hooks/use-stick-to-bottom';
import { cancelEnchant, startEnchant } from '@/lib/api';
import { useUiStore, type WorldTab } from '@/lib/store';
import { EnchantView } from '../enchant/EnchantView.tsx';
import { BundleHeader } from './BundleHeader.tsx';
import { EnchantConfirmDialog } from './dialogs/EnchantConfirmDialog.tsx';
import { WorldDetailsDialog } from './dialogs/WorldDetailsDialog.tsx';
import { RawTab } from './tabs/RawTab.tsx';

interface BundleViewProps {
	bundle: ParsedBundle;
	activeEnchant: ActiveEnchantState | null;
	hasActiveRunForWorld: boolean;
	onViewRunsForWorld: (worldName: string) => void;
	onStartRunForWorld: (worldName: string) => void;
	onEditWorld: () => void;
	onDeleteWorld: () => void;
	onWorldUpdated: () => void;
}

export function BundleView({
	bundle,
	activeEnchant,
	hasActiveRunForWorld,
	onViewRunsForWorld,
	onStartRunForWorld,
	onEditWorld,
	onDeleteWorld,
	onWorldUpdated,
}: BundleViewProps) {
	const isEnchantingThis =
		(activeEnchant?.world === bundle.name &&
			activeEnchant.status === 'running') ||
		(bundle.activeEnchant?.world === bundle.name &&
			bundle.activeEnchant.status === 'running');
	const isExternalEnchanting =
		!isEnchantingThis && Boolean(bundle.externalEnchanting);
	const isAnyEnchantingThis = isEnchantingThis || isExternalEnchanting;
	const isOtherEnchanting =
		activeEnchant !== null &&
		activeEnchant.status === 'running' &&
		activeEnchant.world !== bundle.name;

	const activeTab = useUiStore((s) => s.worldActiveTab);
	const setActiveTab = useUiStore((s) => s.setWorldActiveTab);
	const rawSource = useUiStore((s) => s.worldRawSource);
	const setRawSource = useUiStore((s) => s.setWorldRawSource);
	const stickToBottom = useUiStore((s) => s.enchantStickToBottom);
	const setStickToBottom = useUiStore((s) => s.setEnchantStickToBottom);

	const [selectedPageUrl, setSelectedPageUrl] = useState(
		bundle.seedPages[0]?.url ?? '',
	);
	const [loreSearch, setLoreSearch] = useState('');
	const [enchantDialogOpen, setEnchantDialogOpen] = useState(false);
	const [detailsOpen, setDetailsOpen] = useState(false);

	const handleEnchantActivated = useCallback(() => {
		setActiveTab('enchant-trace');
	}, [setActiveTab]);

	const { liveEnchant, enchantError, setEnchantError } = useEnchantStream({
		worldName: bundle.name,
		isEnchanting: isEnchantingThis,
		onActivated: handleEnchantActivated,
		onWorldUpdated,
	});

	const { viewportRef, contentRef, showScrollToBottom, scrollToBottom } =
		useStickToBottom(isEnchantingThis && activeTab === 'enchant-trace', {
			stick: stickToBottom,
			onStickChange: setStickToBottom,
		});

	useEffect(() => {
		setSelectedPageUrl(bundle.seedPages[0]?.url ?? '');
		setLoreSearch('');
	}, [bundle.name]);

	const enchantMutation = useMutation({
		mutationFn: (force: boolean) => startEnchant(bundle.name, { force }),
		onSuccess: () => {
			setEnchantError(null);
			setActiveTab('enchant-trace');
			onWorldUpdated();
		},
		onError: (err) => {
			setEnchantError(err instanceof Error ? err.message : String(err));
		},
	});

	const cancelMutation = useMutation({
		mutationFn: () => cancelEnchant(bundle.name),
		onSuccess: () => {
			onWorldUpdated();
		},
	});

	const seedPagesEmpty = bundle.seedPages.length === 0;
	const homeFilesEmpty = bundle.homeFiles.length === 0;
	const loreEmpty = bundle.lore.length === 0;
	const enchantTraceEmpty =
		!bundle.enchantTrace && !liveEnchant && !isAnyEnchantingThis;

	const tabDisabled: Record<WorldTab, string | null> = {
		'seed-pages': seedPagesEmpty
			? bundle.hasBundle
				? 'This world has no seed pages'
				: 'Enchant this world to generate seed pages'
			: null,
		'home-files': homeFilesEmpty
			? bundle.hasBundle
				? 'This world has no home files'
				: 'Enchant this world to generate home files'
			: null,
		lore: loreEmpty ? 'No lore entries defined for this world' : null,
		'enchant-trace': enchantTraceEmpty
			? 'Enchant this world to view the build trace'
			: null,
		'raw-yaml': null,
	};

	const tabOrder: WorldTab[] = [
		'seed-pages',
		'home-files',
		'lore',
		'enchant-trace',
		'raw-yaml',
	];
	const effectiveTab: WorldTab = tabDisabled[activeTab]
		? (tabOrder.find((tab) => !tabDisabled[tab]) ?? 'raw-yaml')
		: activeTab;

	const renderTabTrigger = (value: WorldTab, children: ReactNode) => {
		const reason = tabDisabled[value];
		if (!reason) {
			return <TabsTrigger value={value}>{children}</TabsTrigger>;
		}
		return (
			<Tooltip>
				<TooltipTrigger render={<span className="inline-flex" />}>
					<TabsTrigger value={value} disabled>
						{children}
					</TabsTrigger>
				</TooltipTrigger>
				<TooltipContent>{reason}</TooltipContent>
			</Tooltip>
		);
	};

	return (
		<div className="relative h-full">
			<ScrollArea className="h-full" viewportRef={viewportRef}>
				<div
					ref={contentRef}
					className="@container mx-auto max-w-4xl space-y-5 px-4 pt-4 pb-6 sm:px-6"
				>
					<div className="space-y-3">
						<BundleHeader
							bundle={bundle}
							isEnchantingThis={isEnchantingThis}
							isExternalEnchanting={isExternalEnchanting}
							isOtherEnchanting={isOtherEnchanting}
							hasActiveRunForWorld={hasActiveRunForWorld}
							isStartingEnchant={enchantMutation.isPending}
							isCancellingEnchant={cancelMutation.isPending}
							onOpenDetails={() => setDetailsOpen(true)}
							onEditWorld={onEditWorld}
							onDeleteWorld={onDeleteWorld}
							onStartRun={() => onStartRunForWorld(bundle.name)}
							onCancelEnchant={() => cancelMutation.mutate()}
							onClickEnchant={() => {
								if (bundle.checkpoint.hasCheckpoint || bundle.hasBundle) {
									setEnchantDialogOpen(true);
								} else {
									enchantMutation.mutate(true);
								}
							}}
							onViewRuns={() => onViewRunsForWorld(bundle.name)}
						/>

						{bundle.premise && (
							<WorldPremise key={bundle.name} premise={bundle.premise} />
						)}

						{enchantError && (
							<Alert variant="destructive">
								<AlertCircle className="size-4" strokeWidth={1.75} />
								<AlertDescription>{enchantError}</AlertDescription>
							</Alert>
						)}

						{!bundle.hasBundle && !isAnyEnchantingThis && (
							<Alert>
								<Sparkles
									className="size-4 text-wonderland-gold"
									strokeWidth={1.75}
								/>
								<AlertDescription>
									Not enchanted yet. Click <strong>Enchant</strong> above to
									generate this world's sites, lore, and files.
								</AlertDescription>
							</Alert>
						)}
					</div>

					<Tabs
						value={effectiveTab}
						onValueChange={(v) => setActiveTab(v as WorldTab)}
						className="gap-6"
					>
						<TabsList
							variant="line"
							className="alice-world-tabs h-auto w-full flex-wrap justify-start gap-1 border-b border-border px-0 pb-1 **:data-[slot=tabs-trigger]:flex-none"
						>
							{renderTabTrigger(
								'seed-pages',
								<>
									<Globe
										className="size-4 text-wonderland-teal"
										strokeWidth={1.75}
									/>
									Seed Pages
									<Badge variant="secondary" className="font-mono">
										{bundle.seedPages.length}
									</Badge>
								</>,
							)}
							{renderTabTrigger(
								'home-files',
								<>
									<FolderOpen
										className="size-4 text-wonderland-gold"
										strokeWidth={1.75}
									/>
									Home Files
									<Badge variant="secondary" className="font-mono">
										{bundle.homeFiles.length}
									</Badge>
								</>,
							)}
							{renderTabTrigger(
								'lore',
								<>
									<BookOpen
										className="size-4 text-wonderland-indigo"
										strokeWidth={1.75}
									/>
									Lore
									<Badge variant="secondary" className="font-mono">
										{bundle.lore.length}
									</Badge>
								</>,
							)}
							{renderTabTrigger(
								'enchant-trace',
								<>
									<Sparkles
										className="size-4 text-wonderland-gold"
										strokeWidth={1.75}
									/>
									Enchant Trace
									{bundle.enchantTrace && (
										<Badge variant="secondary" className="font-mono">
											{bundle.enchantTrace.stepCount}
										</Badge>
									)}
								</>,
							)}
							{renderTabTrigger(
								'raw-yaml',
								<>
									<FileCode2 className="size-4" strokeWidth={1.75} />
									Raw
								</>,
							)}
						</TabsList>

						<TabsContent value="seed-pages">
							<PageBrowser
								pages={bundle.seedPages}
								selectedUrl={selectedPageUrl}
								onSelectUrl={setSelectedPageUrl}
							/>
						</TabsContent>

						<TabsContent value="home-files">
							<HomeFilesTab files={bundle.homeFiles} />
						</TabsContent>

						<TabsContent value="lore">
							<LoreTab
								lore={bundle.lore}
								search={loreSearch}
								onSearchChange={setLoreSearch}
							/>
						</TabsContent>

						<TabsContent value="enchant-trace">
							{bundle.enchantTrace || liveEnchant ? (
								<EnchantView trace={bundle.enchantTrace} live={liveEnchant} />
							) : (
								<Alert>
									<Sparkles
										className="size-4 text-wonderland-gold"
										strokeWidth={1.75}
									/>
									<AlertDescription>No enchant trace yet.</AlertDescription>
								</Alert>
							)}
						</TabsContent>

						<TabsContent value="raw-yaml">
							<RawTab
								bundle={bundle}
								rawSource={rawSource}
								onRawSourceChange={setRawSource}
							/>
						</TabsContent>
					</Tabs>
				</div>

				<EnchantConfirmDialog
					open={enchantDialogOpen}
					onOpenChange={setEnchantDialogOpen}
					worldName={bundle.name}
					hasCheckpoint={bundle.checkpoint.hasCheckpoint}
					isPending={enchantMutation.isPending}
					onStartEnchant={(force) => enchantMutation.mutate(force)}
				/>

				<WorldDetailsDialog
					open={detailsOpen}
					onOpenChange={setDetailsOpen}
					bundle={bundle}
				/>
			</ScrollArea>
			{showScrollToBottom && activeTab === 'enchant-trace' && (
				<Button
					type="button"
					size="icon"
					variant="secondary"
					onClick={() => scrollToBottom('smooth')}
					aria-label="Scroll to bottom"
					title="Scroll to bottom"
					className="absolute bottom-4 right-6 z-20 rounded-full border shadow-md"
				>
					<ArrowDown className="size-4" strokeWidth={1.75} />
				</Button>
			)}
		</div>
	);
}
