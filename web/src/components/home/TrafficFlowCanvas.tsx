import { useIsDarkTheme } from '@alice/shared';
import { Canvas, useThree } from '@react-three/fiber';
import { useReducedMotion } from 'motion/react';
import { OrbitRig, StudioLights } from '@/components/three/Studio.tsx';
import { TrafficNode } from './TrafficFlowNodes.tsx';
import {
	landscape,
	nodeIds,
	portrait,
	type Selection,
} from './traffic/layout.ts';
import { Signal } from './traffic/Signal.tsx';

export type { TrafficStageId } from './traffic/layout.ts';

function TrafficFlow({
	dark,
	activeStage,
	onSelectStage,
}: Selection & { dark: boolean }) {
	const size = useThree((s) => s.size);
	const compact = size.width < size.height;
	const { width, height, routes } = compact ? portrait : landscape;
	return (
		<group scale={size.width / width}>
			<OrbitRig limit={0.245}>
				<group position={[-width / 2, height / 2, 0]}>
					{routes.map((route, i) => (
						<Signal
							key={route.path[0].join()}
							route={route}
							dark={dark}
							active={activeStage}
							compact={compact}
							offset={(0.2 + i * 0.36) % 1}
						/>
					))}
					{nodeIds.map((id) => (
						<TrafficNode
							key={id}
							id={id}
							dark={dark}
							activeStage={activeStage}
							onSelectStage={onSelectStage}
							compact={compact}
						/>
					))}
				</group>
			</OrbitRig>
		</group>
	);
}

export default function TrafficFlowCanvas({
	inView,
	activeStage,
	onSelectStage,
}: Selection & { inView: boolean }) {
	const dark = useIsDarkTheme();
	const still = useReducedMotion();
	return (
		<Canvas
			orthographic
			frameloop={inView && !still ? 'always' : 'demand'}
			dpr={[1, 2]}
			camera={{ position: [0, 0, 1100], near: 1, far: 2000, zoom: 1 }}
			gl={{ antialias: true, alpha: true }}
			style={{ position: 'absolute', inset: 0 }}
			className="cursor-grab touch-pan-y"
		>
			<StudioLights dark={dark} />
			<TrafficFlow
				dark={dark}
				activeStage={activeStage}
				onSelectStage={onSelectStage}
			/>
		</Canvas>
	);
}
