import { useIsDarkTheme } from '@alice/shared';
import { Canvas } from '@react-three/fiber';
import { useReducedMotion } from 'motion/react';
import { OrbitRig, StudioLights } from '@/components/three/Studio.tsx';
import { Glimmers } from './Glimmers.tsx';
import { RabbitHoleArtifacts } from './RabbitHoleArtifacts.tsx';
import { Tunnel } from './Tunnel.tsx';

export default function LookingGlassCanvas({ inView }: { inView: boolean }) {
	const dark = useIsDarkTheme();
	const still = useReducedMotion();
	return (
		<Canvas
			frameloop={inView && !still ? 'always' : 'demand'}
			dpr={[1, 2]}
			resize={{ offsetSize: true }}
			camera={{ position: [0, 0, 9], fov: 38.4, near: 0.25, far: 24 }}
			gl={{ antialias: true, alpha: true }}
			style={{ position: 'absolute', inset: 0 }}
			className="cursor-grab touch-pan-y"
		>
			<StudioLights dark={dark} />
			<OrbitRig limit={0.2} peek={0.18}>
				<group rotation={[0.064, -0.076, 0]}>
					<Tunnel dark={dark} />
				</group>
				<Glimmers dark={dark} />
				<RabbitHoleArtifacts />
			</OrbitRig>
		</Canvas>
	);
}
