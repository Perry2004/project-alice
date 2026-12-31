import { RoundedBox } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { enamel, gold, Halo } from '@/components/three/finishes.tsx';

function waveform(compact: boolean) {
	const count = compact ? 2 : 4;
	const points = [];
	for (let i = 0; i < count; i++) {
		for (const [x, y] of [
			[0, 0],
			[0.25, 0],
			[0.32, 0.19],
			[0.413, -0.45],
			[0.5, 0.78],
			[0.57, -0.23],
			[0.66, 0],
			[0.93, 0],
		]) {
			points.push(
				new THREE.Vector3(
					-0.86 + ((i + x) * 1.72) / count,
					y * (compact ? 0.18 : 0.113),
					0.09,
				),
			);
		}
	}
	return new THREE.CatmullRomCurve3(points);
}

export function TraceRail({ compact }: { compact: boolean }) {
	const signal = useMemo(() => waveform(compact), [compact]);
	const cursor = useRef<THREE.Group>(null);
	const elapsed = useRef(0);
	const h = compact ? 0.5 : 0.313;
	useFrame((_, delta) => {
		elapsed.current = (elapsed.current + Math.min(delta, 0.06) * 0.28) % 1;
		if (cursor.current)
			signal.getPointAt(elapsed.current, cursor.current.position);
	});
	return (
		<group>
			<RoundedBox
				args={[2, h, 0.135]}
				radius={0.064}
				smoothness={2}
				bevelSegments={2}
			>
				<meshStandardMaterial {...gold} />
			</RoundedBox>
			<RoundedBox
				args={[1.905, h - 0.056, 0.13]}
				position-z={0.021}
				radius={0.06}
				smoothness={2}
				bevelSegments={2}
			>
				<meshStandardMaterial {...enamel} />
			</RoundedBox>
			<mesh>
				<tubeGeometry args={[signal, 180, compact ? 0.014 : 0.007, 6, false]} />
				<meshBasicMaterial color="#5dedee" toneMapped={false} />
			</mesh>
			<group ref={cursor}>
				<mesh>
					<sphereGeometry args={[compact ? 0.041 : 0.025, 12, 8]} />
					<meshBasicMaterial color="#fff4ae" toneMapped={false} />
				</mesh>
				<Halo color="#38efed" size={0.29} position={[0, 0, 0.045]} />
			</group>
			{[-1, 1].map((x) => (
				<mesh key={x} rotation-z={Math.PI / 2} position-x={x * 0.975}>
					<cylinderGeometry args={[h * 0.29, h * 0.29, 0.084, 12]} />
					<meshStandardMaterial {...gold} />
				</mesh>
			))}
		</group>
	);
}
