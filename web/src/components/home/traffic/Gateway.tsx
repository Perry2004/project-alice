import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type * as THREE from 'three';
import {
	brushed,
	DialMarks,
	enamel,
	gold,
	Halo,
	paleGold,
	profile,
	TAU,
} from '@/components/three/finishes.tsx';
import { Optic } from '@/components/three/Optic.tsx';

const brassBody = profile(
	[0.56, -0.21],
	[0.73, -0.24],
	[0.823, -0.205],
	[0.865, -0.153],
	[0.864, -0.109],
	[0.825, -0.092],
	[0.84, -0.038],
	[0.86, -0.026],
	[0.86, 0.064],
	[0.82, 0.17],
	[0.8, 0.181],
	[0.788, 0.228],
	[0.74, 0.244],
	[0.67, 0.221],
	[0.65, 0.16],
	[0.64, 0.13],
	[0.565, 0.132],
	[0.55, 0.09],
);
const aperture = profile(
	[0.49, -0.16],
	[0.655, -0.16],
	[0.64, 0.156],
	[0.59, 0.204],
	[0.55, 0.201],
	[0.48, 0.094],
);

export function Gateway({ dark }: { dark: boolean }) {
	const iris = useRef<THREE.Group>(null);
	const cage = useRef<THREE.Group>(null);
	useFrame((_, delta) => {
		const dt = Math.min(0.06, delta);
		if (iris.current) iris.current.rotation.z -= dt * 0.19;
		if (cage.current) cage.current.rotation.z += dt * 0.088;
	});
	return (
		<group rotation={[0.1, -0.43, 0]}>
			<mesh rotation-x={Math.PI / 2}>
				<latheGeometry args={[brassBody, 96]} />
				<meshPhysicalMaterial {...brushed} />
			</mesh>
			<mesh rotation-x={Math.PI / 2}>
				<latheGeometry args={[aperture, 96]} />
				<meshStandardMaterial {...enamel} />
			</mesh>
			<mesh position-z={-0.06}>
				<torusGeometry args={[0.837, 0.067, 12, 96]} />
				<meshStandardMaterial {...enamel} />
			</mesh>
			<mesh position-z={0.235}>
				<torusGeometry args={[0.708, 0.058, 10, 96]} />
				<meshStandardMaterial {...enamel} />
			</mesh>
			<group position-z={0.151} scale={0.552}>
				<Optic dark={dark} />
			</group>
			<group ref={iris}>
				<DialMarks count={60} radius={0.701} depth={0.295}>
					<boxGeometry args={[0.013, 0.08, 0.014]} />
					<meshStandardMaterial {...paleGold} />
				</DialMarks>
				<DialMarks count={12} radius={0.701} depth={0.3}>
					<octahedronGeometry args={[0.049]} />
					<meshStandardMaterial {...paleGold} />
				</DialMarks>
			</group>
			<group ref={cage}>
				{[0, 1, 2].map((i) => (
					<group rotation-z={(i * TAU) / 3} key={i}>
						<mesh>
							<torusGeometry args={[1.02, 0.022, 9, 54, 1.84]} />
							<meshStandardMaterial {...gold} />
						</mesh>
						<mesh rotation-z={0.4} position-z={0.036}>
							<torusGeometry args={[0.976, 0.012, 7, 36, 1.2]} />
							<meshBasicMaterial color={dark ? '#58cfe4' : '#0f6686'} />
						</mesh>
						<mesh position-x={1.02}>
							<octahedronGeometry args={[0.075]} />
							<meshStandardMaterial {...paleGold} />
						</mesh>
					</group>
				))}
			</group>
			<mesh position-z={0.22}>
				<torusGeometry args={[0.567, 0.016, 10, 96]} />
				<meshBasicMaterial color="#9bffff" toneMapped={false} />
			</mesh>
			<Halo
				position={[0, 0, 0.37]}
				color="#21c5ff"
				size={1.94}
				opacity={0.27}
			/>
		</group>
	);
}
