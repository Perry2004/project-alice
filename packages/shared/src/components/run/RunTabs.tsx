import { type ReactNode, useMemo, useState } from 'react';
import type {
	ImageAttachment,
	RenderedWorldPage,
	RunTrace,
	TraceEvent,
} from '../../lib/types.ts';
import { Tabs, TabsContent } from '../ui/tabs.tsx';
import { ZoomImageDialog } from './dialogs/ZoomImageDialog.tsx';
import {
	type RunTab,
	RunTabsHeader,
	type TraceFilters,
} from './RunViewControls.tsx';
import {
	ReadOnlyRunTimeline,
	type StepLinks,
} from './timeline/ReadOnlyRunTimeline.tsx';
import { groupDecisionsByTurn } from './timeline/runDecisionMapping.ts';
import { WorldPagesPanel } from './WorldPagesPanel.tsx';

export interface LiveTimelineContext {
	visibleTimeline: TraceEvent[];
	pagesByUrl: ReadonlyMap<string, RenderedWorldPage>;
	onZoomImage: (image: ImageAttachment) => void;
}

interface RunTabsProps extends TraceFilters {
	trace: RunTrace;
	activeTab: RunTab;
	onTabChange: (tab: RunTab) => void;
	stepLinks?: StepLinks;
	hasLiveContinuation?: boolean;
	renderLive?: (context: LiveTimelineContext) => ReactNode;
}

export function availableRunTab(tab: RunTab, trace: RunTrace | null): RunTab {
	return trace?.worldState?.pages.length ? tab : 'trace';
}

export function RunTabs({
	trace,
	activeTab,
	onTabChange,
	stepLinks,
	hasLiveContinuation,
	renderLive,
	...filters
}: RunTabsProps) {
	const [zoomImage, setZoomImage] = useState<ImageAttachment | null>(null);
	const [selectedUrl, setSelectedUrl] = useState<string>();
	const { showThinking, showTools, showSystem, expandAll } = filters;
	const { worldState, turns, timeline } = trace;
	const pagesByUrl = useMemo(
		() => new Map(worldState?.pages.map((page) => [page.url, page])),
		[worldState?.pages],
	);
	const turnTimingsByIndex = useMemo(
		() =>
			new Map(
				worldState?.turnTimings?.map((timing) => [timing.turnIndex, timing]),
			),
		[worldState?.turnTimings],
	);
	const decisionsByTurnIndex = useMemo(
		() => groupDecisionsByTurn(worldState?.decisions ?? [], turns),
		[worldState?.decisions, turns],
	);
	// Live continuation and recorded turns must agree about the last visible prompt.
	const visibleTimeline = useMemo(
		() =>
			timeline.filter((item) => {
				if (item.kind !== 'assistant') return true;
				const { turn } = item;
				if (turn.stopReason === 'error' || turn.stopReason === 'aborted')
					return true;
				if (showSystem && decisionsByTurnIndex.has(turn.index)) return true;
				return turn.blocks.some((block) => {
					if (block.type === 'thinking') return showThinking;
					if (block.type === 'tool') return showTools;
					return true;
				});
			}),
		[timeline, showThinking, showTools, showSystem, decisionsByTurnIndex],
	);

	return (
		<Tabs
			value={activeTab}
			onValueChange={(tab) => onTabChange(tab as RunTab)}
			className="gap-5"
		>
			<RunTabsHeader
				effectiveTab={activeTab}
				turnsCount={turns.length}
				worldPagesCount={worldState?.pages.length ?? 0}
				{...filters}
			/>
			<TabsContent value="trace" className="min-w-0 space-y-5">
				<ReadOnlyRunTimeline
					visibleTimeline={visibleTimeline}
					hasLiveContinuation={hasLiveContinuation}
					showThinking={showThinking}
					showTools={showTools}
					showSystem={showSystem}
					expandAll={expandAll}
					pagesByUrl={pagesByUrl}
					turnTimingsByIndex={turnTimingsByIndex}
					decisionsByTurnIndex={decisionsByTurnIndex}
					onZoomImage={setZoomImage}
					stepLinks={stepLinks}
				/>
				{renderLive?.({
					visibleTimeline,
					pagesByUrl,
					onZoomImage: setZoomImage,
				})}
			</TabsContent>
			<TabsContent value="world-pages" className="min-w-0">
				<WorldPagesPanel
					pages={worldState?.pages ?? []}
					trace={trace}
					selectedUrl={selectedUrl}
					onSelectUrl={setSelectedUrl}
				/>
			</TabsContent>
			<ZoomImageDialog image={zoomImage} onClose={() => setZoomImage(null)} />
		</Tabs>
	);
}
