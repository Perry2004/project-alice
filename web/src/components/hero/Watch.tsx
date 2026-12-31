import { useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import { Chronometer } from '@/components/three/Chronometer.tsx';
import {
	DialMarks,
	gold,
	Halo,
	paleGold,
	profile,
} from '@/components/three/finishes.tsx';

const crown = profile(
	[0, 0.91],
	[0.08, 0.91],
	[0.08, 1.04],
	[0.13, 1.065],
	[0.128, 1.12],
	[0.08, 1.16],
	[0.116, 1.21],
	[0.116, 1.32],
	[0.085, 1.35],
	[0, 1.35],
);
const chain = new THREE.CatmullRomCurve3([
	new THREE.Vector3(0, 1.64, 0),
	new THREE.Vector3(-0.31, 2.01, -0.07),
	new THREE.Vector3(-0.79, 2.04, -0.12),
	new THREE.Vector3(-1.075, 1.54, -0.18),
	new THREE.Vector3(-1.231, 0.67, -0.48),
	new THREE.Vector3(-1.22, -0.43, -0.77),
	new THREE.Vector3(-0.38, -1.18, -0.88),
	new THREE.Vector3(0.57, -0.79, -1.11),
	new THREE.Vector3(0.82, 0.05, -1.48),
]);
const count = Math.round(chain.getLength() / 0.137);
function WatchChain() {
	const ref = useRef<THREE.InstancedMesh>(null);
	useLayoutEffect(() => {
		const mesh = ref.current;
		if (!mesh) return;
		const link = new THREE.Object3D();
		const longAxis = new THREE.Vector3(1, 0, 0);
		link.scale.set(1.54, 0.95, 1);
		for (let i = 0; i < count; i++) {
			chain.getPointAt(i / count, link.position);
			link.quaternion.setFromUnitVectors(
				longAxis,
				chain.getTangentAt(i / count),
			);
			link.rotateX(i % 2 === 0 ? 0.35 : -1.13);
			link.updateMatrix();
			mesh.setMatrixAt(i, link.matrix);
		}
		mesh.instanceMatrix.needsUpdate = true;
	}, []);
	return (
		<instancedMesh args={[undefined, undefined, count]} ref={ref}>
			<torusGeometry args={[0.063, 0.018, 7, 16]} />
			<meshStandardMaterial {...gold} />
		</instancedMesh>
	);
}

export function PocketWatch() {
	return (
		<group>
			<Halo
				size={3.4}
				position={[0.05, -0.18, -0.33]}
				color="#070918"
				opacity={0.96}
				shadow
			/>
			<Chronometer />
			<mesh>
				<latheGeometry args={[crown, 36]} />
				<meshStandardMaterial {...gold} />
			</mesh>
			<group rotation-x={Math.PI / 2} position-y={1.264}>
				<DialMarks count={24} radius={0.118}>
					<boxGeometry args={[0.013, 0.012, 0.116]} />
					<meshStandardMaterial {...paleGold} />
				</DialMarks>
			</group>
			<mesh position-y={1.37} rotation-y={0.37}>
				<torusGeometry args={[0.256, 0.048, 10, 40]} />
				<meshStandardMaterial {...gold} />
			</mesh>
			<WatchChain />
		</group>
	);
}
