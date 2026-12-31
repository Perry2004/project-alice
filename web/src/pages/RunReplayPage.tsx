import {
	availableRunTab,
	PageCorners,
	RunMetrics,
	type RunTab,
	RunTabs,
	RunWorld,
} from '@alice/shared';
import { Alert, AlertDescription } from '@alice/shared/components/ui/alert';
import { Badge } from '@alice/shared/components/ui/badge';
import { Skeleton } from '@alice/shared/components/ui/skeleton';
import { TooltipProvider } from '@alice/shared/components/ui/tooltip';
import { AlertCircle } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router-dom';
import { ReplayToolbar } from '@/components/run/ReplayToolbar.tsx';
import { fetchStaticRun, type StaticRunPayload } from '@/lib/traces.ts';

function parsePositiveInt(raw: string | null): number | null {
	if (!raw) return null;
	const match = raw.match(/^(\d+)$/);
	if (!match?.[1]) return null;
	const parsed = Number.parseInt(match[1], 10);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function parseStepTarget(
	searchStep: string | null,
	hash: string,
): number | null {
	const fromQuery = parsePositiveInt(searchStep);
	if (fromQuery !== null) return fromQuery;
	const hashMatch = hash.match(/^#step-(\d+)$/);
	return parsePositiveInt(hashMatch?.[1] ?? null);
}

export function RunReplayPage() {
	const { slug } = useParams<{ slug: string }>();
	const location = useLocation();
	const [searchParams, setSearchParams] = useSearchParams();

	const [payload, setPayload] = useState<StaticRunPayload | null>(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);

	const [activeTab, setActiveTab] = useState<RunTab>('trace');
	const [showThinking, setShowThinking] = useState(true);
	const [showTools, setShowTools] = useState(true);
	const [showSystem, setShowSystem] = useState(true);
	const [expandAll, setExpandAll] = useState<boolean | null>(null);
	const highlightedStep = useMemo(
		() => parseStepTarget(searchParams.get('step'), location.hash),
		[searchParams, location.hash],
	);

	const getStepUrl = useCallback(
		(turnIndex: number) =>
			`${window.location.origin}/#/run/${encodeURIComponent(slug ?? '')}?step=${turnIndex}`,
		[slug],
	);

	const handleSelectStep = useCallback(
		(turnIndex: number) => {
			setSearchParams({ step: String(turnIndex) }, { replace: true });
		},
		[setSearchParams],
	);

	useEffect(() => {
		if (!slug) return;
		let cancelled = false;
		setLoading(true);
		setError(null);
		setPayload(null);
		setActiveTab('trace');

		fetchStaticRun(slug)
			.then((runData) => {
				if (cancelled) return;
				setPayload(runData);
				setLoading(false);
			})
			.catch((err) => {
				if (cancelled) return;
				setError(err instanceof Error ? err.message : String(err));
				setLoading(false);
			});

		return () => {
			cancelled = true;
		};
	}, [slug]);

	// Switch to trace tab and scroll smoothly to #step-N when hash is present
	useEffect(() => {
		if (loading || !payload || highlightedStep === null) return;
		setActiveTab('trace');
		const frame = window.requestAnimationFrame(() => {
			const target = document.getElementById(`step-${highlightedStep}`);
			if (target) {
				target.scrollIntoView({ behavior: 'smooth', block: 'start' });
			}
		});
		return () => window.cancelAnimationFrame(frame);
	}, [loading, payload, highlightedStep]);

	const trace = payload?.trace ?? null;

	const effectiveTab = availableRunTab(activeTab, trace);

	return (
		<TooltipProvider>
			<div className="min-h-[calc(100vh-3.5rem)] pb-16">
				<ReplayToolbar payload={payload} slug={slug ?? ''} />

				{/* Main Replay Container */}
				<div className="relative">
					<PageCorners />
					<div className="mx-auto max-w-4xl space-y-6 px-4 pt-6 sm:px-6">
						{loading && (
							<div className="space-y-4">
								<Skeleton className="h-24 w-full rounded-xl" />
								<Skeleton className="h-12 w-full rounded-lg" />
								<Skeleton className="h-64 w-full rounded-xl" />
							</div>
						)}

						{error && (
							<Alert variant="destructive">
								<AlertCircle className="size-4" />
								<AlertDescription>{error}</AlertDescription>
							</Alert>
						)}

						{trace && (
							<>
								<div className="space-y-3">
									<div className="flex flex-wrap items-center justify-between gap-3">
										<h1 className="font-serif text-[1.75rem] font-semibold leading-tight tracking-tight wrap-anywhere sm:text-[2rem]">
											{payload?.world?.title ??
												payload?.story?.title ??
												trace.world ??
												'Trace Replay'}
										</h1>
										{highlightedStep !== null && (
											<Badge
												variant="secondary"
												className="border-wonderland-gold/50 font-mono text-xs text-wonderland-gold"
											>
												Focused: #step-{highlightedStep}
											</Badge>
										)}
									</div>
									<RunMetrics trace={trace} showConfiguration />
									{payload?.world && (
										<RunWorld
											key={trace.id}
											name={trace.world ?? payload.world.title}
											world={payload.world}
											worldYaml={payload.worldYaml}
										/>
									)}
								</div>
								<RunTabs
									key={trace.id}
									trace={trace}
									activeTab={effectiveTab}
									onTabChange={setActiveTab}
									showThinking={showThinking}
									setShowThinking={setShowThinking}
									showTools={showTools}
									setShowTools={setShowTools}
									showSystem={showSystem}
									setShowSystem={setShowSystem}
									expandAll={expandAll}
									toggleExpandAll={() => setExpandAll((prev) => prev !== true)}
									stepLinks={{
										highlightedStep,
										getStepUrl,
										onSelectStep: handleSelectStep,
									}}
								/>
							</>
						)}
					</div>
				</div>
			</div>
		</TooltipProvider>
	);
}
