import { AlertCircle, Loader2, Plus } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
	SidebarInset,
	SidebarProvider,
	SidebarTrigger,
} from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AppSidebar } from './components/AppSidebar.tsx';
import { DeleteRunDialog } from './components/dialogs/DeleteRunDialog.tsx';
import {
	NewRunDialog,
	type NewRunInitialValues,
} from './components/dialogs/NewRunDialog.tsx';
import { SettingsDialog } from './components/dialogs/SettingsDialog.tsx';
import { RunView } from './components/run/RunView.tsx';
import { BundleView } from './components/world/BundleView.tsx';
import { DeleteWorldDialog } from './components/world/dialogs/DeleteWorldDialog.tsx';
import { WorldEditorDialog } from './components/world/editor/WorldEditorDialog.tsx';
import { useAppData } from './hooks/use-app-data.ts';
import { useThemeSync } from './hooks/use-theme.ts';
import { useUiStore } from './lib/store.ts';
import {
	type RunTrace,
	THINKING_LEVELS,
	type ThinkingLevel,
} from './lib/types.ts';

function mutationErrorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function buildRerunInitialValues(trace: RunTrace): NewRunInitialValues {
	const firstUser = trace.timeline.find((e) => e.kind === 'user');
	const firstPrompt =
		trace.meta?.prompt ||
		(firstUser?.kind === 'user' ? firstUser.message.text : '');
	const rawThinking = trace.meta?.thinking ?? trace.thinkingLevel;
	const thinking = (THINKING_LEVELS as readonly string[]).includes(rawThinking)
		? (rawThinking as ThinkingLevel)
		: undefined;
	return {
		world: trace.world,
		prompt: firstPrompt,
		model: trace.meta?.model ?? '',
		worldModel: trace.meta?.worldModel ?? '',
		decisionModel: trace.meta?.decisionModel ?? '',
		thinking,
		isRerun: true,
	};
}

export function App() {
	const { theme, resolvedTheme, nextTheme, setTheme } = useThemeSync();

	const mode = useUiStore((s) => s.mode);
	const setMode = useUiStore((s) => s.setMode);
	const selectedRunId = useUiStore((s) => s.selectedRunId);
	const setSelectedRunId = useUiStore((s) => s.setSelectedRunId);
	const selectedWorldName = useUiStore((s) => s.selectedWorldName);
	const setSelectedWorldName = useUiStore((s) => s.setSelectedWorldName);
	const worldFilter = useUiStore((s) => s.worldFilter);
	const setWorldFilter = useUiStore((s) => s.setWorldFilter);

	const [newRunOpen, setNewRunOpen] = useState(false);
	const [newRunInitialValues, setNewRunInitialValues] =
		useState<NewRunInitialValues | null>(null);
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [pendingDeleteRunId, setPendingDeleteRunId] = useState<string | null>(
		null,
	);
	const [worldEditorMode, setWorldEditorMode] = useState<
		'create' | 'edit' | null
	>(null);
	const [pendingDeleteWorldName, setPendingDeleteWorldName] = useState<
		string | null
	>(null);
	const [search, setSearch] = useState('');

	const {
		config,
		runs,
		activeRun,
		worlds,
		activeEnchant,
		activeTrace,
		activeRunForView,
		activeWorld,
		listLoading,
		detailLoading,
		activeError,
		handleReload,
		handleRunUpdated,
		handleWorldUpdated,
		deleteRunMutation,
		deleteWorldMutation,
	} = useAppData({
		mode,
		selectedRunId,
		setSelectedRunId,
		selectedWorldName,
		setSelectedWorldName,
		worldFilter,
		setWorldFilter,
		onRunDeleted: () => setPendingDeleteRunId(null),
		onWorldDeleted: () => setPendingDeleteWorldName(null),
	});

	const worldOptions = Array.from(
		new Set([
			...worlds.map((w) => w.name),
			...runs
				.map((r) => r.world)
				.filter((name): name is string => Boolean(name)),
			...(worldFilter ? [worldFilter] : []),
		]),
	).sort((a, b) => a.localeCompare(b));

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

	const hasServerLiveRun =
		activeRun !== null &&
		activeRun.status !== 'ended' &&
		activeRun.status !== 'error';
	const hasLiveRun =
		hasServerLiveRun || runs.some((r) => !r.liveStatus && Boolean(r.isLocked));
	const hasLiveEnchant =
		(activeEnchant !== null && activeEnchant.status === 'running') ||
		worlds.some((w) => !w.isEnchanting && Boolean(w.externalEnchanting));
	const activeRunWorlds = new Set<string>([
		...(hasServerLiveRun && activeRun?.world ? [activeRun.world] : []),
		...runs.filter((r) => r.isLocked && r.world).map((r) => r.world as string),
	]);

	const openNewRun = (worldName: string | null = null) => {
		setNewRunInitialValues(worldName ? { world: worldName } : null);
		setNewRunOpen(true);
	};

	const openRerun = (trace: RunTrace) => {
		setNewRunInitialValues(buildRerunInitialValues(trace));
		setNewRunOpen(true);
	};

	return (
		<TooltipProvider>
			<div className="h-screen w-screen overflow-hidden relative">
				<SidebarProvider
					className="h-full min-h-0"
					style={{ '--sidebar-width': '300px' } as React.CSSProperties}
				>
					<AppSidebar
						mode={mode}
						onModeChange={setMode}
						theme={theme}
						resolvedTheme={resolvedTheme}
						nextTheme={nextTheme}
						onCycleTheme={() => setTheme(nextTheme)}
						listLoading={listLoading}
						onReload={handleReload}
						onOpenSettings={() => setSettingsOpen(true)}
						runsCount={runs.length}
						worldsCount={worlds.length}
						filteredRuns={filteredRuns}
						filteredWorlds={filteredWorlds}
						selectedRunId={selectedRunId}
						selectedWorldName={selectedWorldName}
						activeRunWorlds={activeRunWorlds}
						hasLiveRun={hasLiveRun}
						hasLiveEnchant={hasLiveEnchant}
						search={search}
						onSearchChange={setSearch}
						worldFilter={worldFilter}
						worldOptions={worldOptions}
						onWorldFilterChange={setWorldFilter}
						onSelectRun={(runId) => {
							setMode('runs');
							setSelectedRunId(runId);
						}}
						onSelectWorld={(worldName) => {
							setMode('worlds');
							setSelectedWorldName(worldName);
						}}
						onNewRun={() => openNewRun(worldFilter)}
						onNewWorld={() => setWorldEditorMode('create')}
						onRequestDeleteRun={setPendingDeleteRunId}
						onRequestDeleteWorld={setPendingDeleteWorldName}
					/>

					<SidebarInset className="min-w-0 h-full overflow-hidden flex flex-col">
						<header className="h-12 shrink-0 border-b px-4 flex items-center gap-2 bg-background/85 backdrop-blur-sm wonderland-header-rule">
							<SidebarTrigger />
							<Separator
								orientation="vertical"
								className="h-4 data-vertical:self-center"
							/>
							<span className="font-serif text-base font-semibold tracking-tight text-foreground truncate">
								{mode === 'runs'
									? (activeTrace?.world ?? selectedRunId ?? 'Runs')
									: (activeWorld?.name ?? selectedWorldName ?? 'Worlds')}
							</span>
						</header>

						<div className="flex-1 min-h-0 overflow-hidden flex flex-col">
							{activeError && (
								<div className="shrink-0 max-w-4xl w-full mx-auto px-6 pt-4">
									<Alert variant="destructive">
										<AlertCircle className="size-4" strokeWidth={1.75} />
										<AlertDescription>{activeError}</AlertDescription>
									</Alert>
								</div>
							)}

							<div className="flex-1 min-h-0 overflow-hidden">
								{detailLoading ? (
									<div className="h-full flex items-center justify-center text-sm text-muted-foreground gap-2">
										<Loader2
											className="size-4 animate-spin text-wonderland-indigo"
											strokeWidth={1.75}
										/>
										<span>Loading...</span>
									</div>
								) : mode === 'runs' && activeTrace ? (
									<RunView
										trace={activeTrace}
										activeRun={activeRunForView}
										globalActiveRun={activeRun}
										config={config}
										worldPremise={
											worlds.find((w) => w.name === activeTrace.world)?.premise
										}
										onOpenBundle={(worldName) => {
											setMode('worlds');
											setSelectedWorldName(worldName);
										}}
										onRunUpdated={handleRunUpdated}
										onRerun={openRerun}
										onDeleteRun={setPendingDeleteRunId}
									/>
								) : mode === 'worlds' && activeWorld ? (
									<BundleView
										bundle={activeWorld}
										activeEnchant={activeEnchant}
										hasActiveRunForWorld={activeRunWorlds.has(activeWorld.name)}
										onViewRunsForWorld={(worldName) => {
											setWorldFilter(worldName);
											setMode('runs');
											const firstMatching = runs.find(
												(r) => r.world === worldName,
											);
											if (firstMatching) setSelectedRunId(firstMatching.id);
										}}
										onStartRunForWorld={(worldName) => openNewRun(worldName)}
										onEditWorld={() => setWorldEditorMode('edit')}
										onDeleteWorld={() =>
											setPendingDeleteWorldName(activeWorld.name)
										}
										onWorldUpdated={handleWorldUpdated}
									/>
								) : (
									<div className="h-full flex flex-col items-center justify-center p-8 text-center text-muted-foreground gap-5">
										<div className="flex flex-col items-center gap-3">
											<img
												src="/favicon.png"
												alt="Project ALICE"
												className="size-16 object-contain drop-shadow-[0_4px_14px_rgba(198,139,36,0.24)] dark:drop-shadow-[0_4px_18px_rgba(229,181,92,0.32)]"
											/>
											<div className="flex items-center gap-2.5 text-wonderland-gold/80">
												<span className="h-px w-10 bg-gradient-to-r from-transparent to-wonderland-gold/50" />
												<span className="text-xs select-none" aria-hidden>
													✦
												</span>
												<span className="h-px w-10 bg-gradient-to-l from-transparent to-wonderland-gold/50" />
											</div>
											<h2 className="font-serif text-2xl font-semibold tracking-tight text-foreground">
												{mode === 'runs'
													? 'Through the Looking-Glass'
													: 'Wonderland Archives'}
											</h2>
											<p className="text-sm max-w-xs leading-relaxed">
												{mode === 'runs'
													? 'Select a run from the ledger or begin a new expedition.'
													: 'Select a world to inspect or conjure a new one.'}
											</p>
										</div>
										{mode === 'runs' ? (
											<Button onClick={() => openNewRun(worldFilter)}>
												<Plus className="size-4" strokeWidth={1.75} />
												New Run
											</Button>
										) : (
											<Button onClick={() => setWorldEditorMode('create')}>
												<Plus className="size-4" strokeWidth={1.75} />
												New World
											</Button>
										)}
									</div>
								)}
							</div>
						</div>
					</SidebarInset>
				</SidebarProvider>

				<NewRunDialog
					open={newRunOpen}
					onOpenChange={setNewRunOpen}
					worlds={worlds}
					config={config}
					initialValues={newRunInitialValues}
					activeRun={activeRun}
					onRunStarted={(runId) => {
						setMode('runs');
						setSelectedRunId(runId);
					}}
					onOpenActiveRun={(runId) => {
						setMode('runs');
						setSelectedRunId(runId);
					}}
					onGoToWorlds={() => {
						setMode('worlds');
					}}
				/>

				<SettingsDialog
					open={settingsOpen}
					onOpenChange={setSettingsOpen}
					config={config}
				/>

				<WorldEditorDialog
					open={worldEditorMode !== null}
					onOpenChange={(open) => {
						if (!open) setWorldEditorMode(null);
					}}
					mode={worldEditorMode ?? 'create'}
					existingWorlds={worlds}
					editingBundle={worldEditorMode === 'edit' ? activeWorld : null}
					onSaved={(savedName) => {
						setMode('worlds');
						setSelectedWorldName(savedName);
					}}
				/>

				<DeleteWorldDialog
					worldName={pendingDeleteWorldName}
					runCount={
						pendingDeleteWorldName
							? runs.filter((r) => r.world === pendingDeleteWorldName).length
							: 0
					}
					isPending={deleteWorldMutation.isPending}
					error={
						deleteWorldMutation.isError
							? mutationErrorMessage(deleteWorldMutation.error)
							: null
					}
					onClose={() => {
						setPendingDeleteWorldName(null);
						deleteWorldMutation.reset();
					}}
					onConfirm={(worldName) => deleteWorldMutation.mutate(worldName)}
				/>

				<DeleteRunDialog
					runId={pendingDeleteRunId}
					isPending={deleteRunMutation.isPending}
					error={
						deleteRunMutation.isError
							? mutationErrorMessage(deleteRunMutation.error)
							: null
					}
					onClose={() => {
						setPendingDeleteRunId(null);
						deleteRunMutation.reset();
					}}
					onConfirm={(runId) => deleteRunMutation.mutate(runId)}
				/>
			</div>
		</TooltipProvider>
	);
}
