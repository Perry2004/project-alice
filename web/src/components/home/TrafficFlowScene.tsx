import { Filigree, useIsDarkTheme, useIsMobile } from '@alice/shared';
import { Button } from '@alice/shared/components/ui/button';
import { Card } from '@alice/shared/components/ui/card';
import {
	Activity,
	Ban,
	Clock,
	Cpu,
	Globe,
	KeyRound,
	Sparkles,
} from 'lucide-react';
import { lazy, useRef } from 'react';
import { SceneBoundary } from '@/components/three/SceneBoundary.tsx';
import { useInViewport } from '@/hooks/use-in-viewport.ts';
import {
	isFocused,
	landscape,
	nodeIds,
	nodes,
	portrait,
	type Selection,
} from './traffic/layout.ts';

const TrafficFlowCanvas = lazy(() => import('./TrafficFlowCanvas.tsx'));
const symbols = {
	microvm: Cpu,
	gateway: KeyRound,
	clock: Clock,
	generate: Sparkles,
	web: Globe,
	block: Ban,
	trace: Activity,
};

function TrafficFlowFallback({ compact }: { compact: boolean }) {
	const dark = useIsDarkTheme();
	const { width, height, placements, routes } = compact ? portrait : landscape;
	return (
		<svg
			className="absolute inset-0 size-full"
			viewBox={`0 0 ${width} ${height}`}
			aria-hidden="true"
		>
			{routes.map(({ path: [p, a, b, q], branch }) => (
				<path
					key={p.join()}
					d={`M${p} C${a} ${b} ${q}`}
					stroke={nodes[branch][dark ? 'dark' : 'light']}
					strokeWidth="2"
					fill="none"
				/>
			))}
			{nodeIds.map((id) => {
				const Icon = symbols[id];
				const [x, y, scale] = placements[id];
				const r = id === 'trace' ? (compact ? 18 : 23) : scale * 0.967;
				return (
					<g key={id} transform={`translate(${x},${y})`}>
						{id === 'trace' && (
							<path
								d={`M${-scale} 0 H${scale}`}
								stroke={nodes.trace[dark ? 'dark' : 'light']}
								strokeWidth="2.5"
							/>
						)}
						<circle r={r} stroke="#e0b360" fill="#0d2239" strokeWidth="3" />
						<circle r={r * 0.83} stroke={nodes[id].dark} fill="none" />
						<Icon
							x={-r / 2}
							y={-r / 2}
							width={r}
							height={r}
							color={nodes[id].dark}
							strokeWidth={1.4}
						/>
					</g>
				);
			})}
		</svg>
	);
}

export function TrafficFlowScene({ activeStage, onSelectStage }: Selection) {
	const containerRef = useRef<HTMLDivElement>(null);
	const inView = useInViewport(containerRef, '0px');
	const compact = useIsMobile();
	const { width, height, placements } = compact ? portrait : landscape;
	return (
		<Card
			ref={containerRef}
			className="relative isolate overflow-hidden rounded-2xl border border-[#bd9458]/55 bg-[#fffaf0] py-0 shadow-[inset_0_0_42px_#ae792516] ring-0 dark:border-[#aa8b5a]/55 dark:bg-[#0a1221] dark:shadow-[inset_0_0_60px_#0006]"
		>
			<div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_46%_45%,#fffeff_10%,transparent_73%)] dark:bg-[radial-gradient(ellipse_at_46%_48%,#142b47_8%,transparent_74%)]" />
			<div className="pointer-events-none absolute inset-1.5 rounded-xl border border-[#bd9458]/30 [background-image:radial-gradient(#ac824530_0.85px,transparent_0.9px)] [background-size:20px_20px] dark:[background-image:radial-gradient(#91bedc24_0.85px,transparent_0.9px)]" />
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-3 hidden text-[#ae7933]/65 md:block dark:text-[#d4ac62]/60"
			>
				<Filigree className="top-0 left-0 size-16" />
				<Filigree className="top-0 right-0 size-16 -scale-x-100" />
				<Filigree className="bottom-0 left-0 size-16 -scale-y-100" />
				<Filigree className="bottom-0 right-0 size-16 rotate-180" />
			</div>
			<figure
				className="relative mx-auto min-h-0 w-full max-w-[520px] md:max-w-none"
				style={{ aspectRatio: width / height }}
				aria-label="Traffic through the host gateway"
			>
				<SceneBoundary fallback={<TrafficFlowFallback compact={compact} />}>
					<TrafficFlowCanvas
						inView={inView}
						activeStage={activeStage}
						onSelectStage={onSelectStage}
					/>
				</SceneBoundary>
				{nodeIds.map((id) => {
					const [, , , x, y] = placements[id];
					const { label, stage } = nodes[id];
					const selected = isFocused(id, activeStage);
					const beside = !compact && x > 800;
					const alignment = beside
						? 'max-w-[18%] items-start text-left whitespace-normal'
						: '-translate-x-1/2 text-center';
					return (
						<Button
							key={id}
							type="button"
							variant="link"
							aria-pressed={
								id === 'web' || id === 'block' ? undefined : selected
							}
							className={`absolute h-auto -translate-y-1/2 cursor-pointer flex-col gap-1 text-balance px-1 py-1 font-serif text-[clamp(14px,1.4vw,18px)] font-semibold leading-tight text-foreground aria-pressed:text-[#085a68] dark:aria-pressed:text-[#7ef3e8] no-underline hover:text-wonderland-teal hover:no-underline ${alignment} ${compact && id === 'generate' ? 'w-[33%] whitespace-normal' : ''}`}
							style={{
								left: `${(100 * x) / width}%`,
								top: `${(100 * y) / height}%`,
							}}
							onClick={() => onSelectStage(stage)}
						>
							{label}
							<span
								aria-hidden="true"
								className={`absolute -bottom-0.5 h-px w-12 bg-linear-to-r from-transparent via-wonderland-gold to-transparent transition-transform ${selected ? 'scale-x-100' : 'scale-x-0'}`}
							/>
						</Button>
					);
				})}
			</figure>
		</Card>
	);
}
