import { lazy, useRef } from 'react';
import { SceneBoundary } from '@/components/three/SceneBoundary.tsx';
import { useInViewport } from '@/hooks/use-in-viewport.ts';
import { LookingGlassFallback } from './LookingGlassFallback.tsx';

const LookingGlassCanvas = lazy(() => import('./LookingGlassCanvas.tsx'));

export function LookingGlassScene() {
	const containerRef = useRef<HTMLDivElement>(null);
	const inView = useInViewport(containerRef, '0px');

	return (
		<div
			ref={containerRef}
			className="relative mx-auto aspect-square w-full max-w-[560px] select-none"
			role="img"
			aria-label="Down the rabbit hole. Playing cards, a brass key and a pocket watch spiral into a glowing keyhole."
		>
			<div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_52%,#15152955_18%,#9165373b_49%,transparent_66%)] dark:bg-[radial-gradient(ellipse_at_50%_50%,#0f96c779_20%,#296da339_48%,transparent_71%)]" />
			<SceneBoundary fallback={<LookingGlassFallback />}>
				<LookingGlassCanvas inView={inView} />
			</SceneBoundary>
		</div>
	);
}
