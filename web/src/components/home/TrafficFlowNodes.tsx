import { useFrame, useThree } from '@react-three/fiber';
import { useRef, useState } from 'react';
import * as THREE from 'three';
import { Chronometer } from '@/components/three/Chronometer.tsx';
import { DialMarks, gold, Halo } from '@/components/three/finishes.tsx';
import { Barrier, Synthesizer, WebGlobe } from './traffic/Destinations.tsx';
import { Gateway } from './traffic/Gateway.tsx';
import {
	isFocused,
	landscape,
	type NodeId,
	nodes,
	portrait,
	type Selection,
} from './traffic/layout.ts';
import { MicroVM } from './traffic/MicroVM.tsx';
import { TraceRail } from './traffic/TraceRail.tsx';

function Clockwork({ active, dark }: { active: boolean; dark: boolean }) {
	const gear = useRef<THREE.Group>(null);
	useFrame((_, delta) => {
		if (gear.current)
			gear.current.rotation.z += Math.min(delta, 0.06) * (active ? 0.42 : 0.08);
	});
	return (
		<group rotation={[0.1, 0.24, -0.11]}>
			<group ref={gear}>
				<DialMarks count={24} radius={1.014}>
					<boxGeometry args={[0.122, 0.17, 0.176]} />
					<meshStandardMaterial {...gold} />
				</DialMarks>
			</group>
			<Chronometer accelerated={active} ivory={!dark} />
		</group>
	);
}

interface ModelProps {
	id: NodeId;
	dark: boolean;
	compact: boolean;
}

function Model({
	id,
	dark,
	compact,
	active,
}: ModelProps & { active: boolean }) {
	switch (id) {
		case 'microvm':
			return <MicroVM dark={dark} />;
		case 'gateway':
			return <Gateway dark={dark} />;
		case 'clock':
			return <Clockwork active={active} dark={dark} />;
		case 'generate':
			return <Synthesizer />;
		case 'web':
			return <WebGlobe dark={dark} />;
		case 'block':
			return <Barrier />;
		case 'trace':
			return <TraceRail compact={compact} />;
	}
}

export function TrafficNode({
	id,
	dark,
	compact,
	activeStage,
	onSelectStage,
}: ModelProps & Selection) {
	const [hovered, setHovered] = useState(false);
	const group = useRef<THREE.Group>(null);
	const light = useRef<THREE.Group>(null);
	const canvas = useThree((s) => s.gl.domElement);
	const [x, y, scale] = (compact ? portrait : landscape).placements[id];
	const { stage } = nodes[id];
	const active = isFocused(id, activeStage);
	const accent = nodes[id][dark ? 'dark' : 'light'];
	const trace = id === 'trace';
	const h = trace ? (compact ? 0.29 : 0.175) : 1;
	const focus = useRef(active ? 1 : 0);

	useFrame(({ frameloop }, delta) => {
		if (!group.current || !light.current) return;
		const target = active || hovered ? 1 : stage === activeStage ? 0.36 : 0;
		focus.current =
			frameloop === 'demand'
				? target
				: THREE.MathUtils.damp(focus.current, target, 6, Math.min(0.06, delta));
		const gain = focus.current;
		group.current.scale.setScalar(1 + (trace ? 0.036 : 0.097) * gain);
		group.current.position.y = h * 0.063 * gain;
		group.current.position.z = 0.13 * gain;
		light.current.scale.setScalar((dark ? 0.68 : 0.5) + gain * 0.54);
	});

	return (
		<group position={[x, -y, 0]} scale={scale}>
			<Halo
				color={dark ? '#00020a' : '#543514'}
				opacity={dark ? 0.88 : 0.48}
				shadow
				size={[3.08, 0.55 * h + 0.12, 1]}
				position={[0, -1.107 * h, -0.5]}
			/>
			<group ref={light} position-z={-1.25}>
				<Halo
					color={accent}
					opacity={dark ? 0.55 : 0.26}
					size={[4.15, 4.1 * h, 1]}
					shadow={!dark}
				/>
			</group>
			<group ref={group}>
				<Model id={id} dark={dark} compact={compact} active={active} />
			</group>
			{/* One hit target per model keeps raycasting independent of the mesh detail. */}
			{/* biome-ignore lint/a11y/noStaticElementInteractions: keyboard selection is provided by the matching HTML button */}
			<mesh
				scale={[1.1, Math.max(h * 1.14, 0.29), 0.5]}
				onPointerOver={(e) => {
					e.stopPropagation();
					setHovered(true);
					if (!e.buttons) canvas.style.cursor = 'pointer';
				}}
				onPointerOut={() => {
					setHovered(false);
					if (canvas.style.cursor === 'pointer') canvas.style.cursor = '';
				}}
				onClick={(e) => {
					e.stopPropagation();
					if (e.delta < 5) onSelectStage(stage);
				}}
			>
				<boxGeometry args={[2, 2, 2]} />
				<meshBasicMaterial visible={false} />
			</mesh>
		</group>
	);
}
