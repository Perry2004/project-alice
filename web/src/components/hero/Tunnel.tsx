import { extend, useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import { ParametricGeometry } from 'three/addons/geometries/ParametricGeometry.js';
import {
	DialMarks,
	enamel,
	gold,
	Halo,
	paleGold,
	profile,
	TAU,
	useArtwork,
} from '@/components/three/finishes.tsx';
import { Optic } from '@/components/three/Optic.tsx';
import { Packets } from './RabbitHoleArtifacts.tsx';

const Surface = extend(ParametricGeometry);
const FLUTES = 12;
const DEPTH = 6.7;

// Follow the same curved bore for the carved wall, brass fillets and inlaid rings.
function bore(u: number, t: number, out: THREE.Vector3, lift = 0) {
	const flute = TAU * FLUTES * u;
	const angle = TAU * u + Math.log1p(1.6 * t) * 3.75;
	const scallop = 0.105 * Math.cos(flute) - 0.033 * Math.sin(2 * flute);
	const radius = 2.15 - 1.16 * t + (1 - t) * scallop - lift;
	out.set(
		radius * Math.cos(angle) + 0.42 * t,
		radius * Math.sin(angle) + 0.34 * t,
		-t * DEPTH,
	);
}

function seam(index: number) {
	return new THREE.CatmullRomCurve3(
		Array.from({ length: 49 }, (_, i) => {
			const point = new THREE.Vector3();
			bore((index + 0.55) / FLUTES, i / 48, point, 0.02);
			return point;
		}),
	);
}
const ribs = Array.from({ length: FLUTES }, (_, i) => ({
	curve: seam(i),
	index: i,
}));

function lining(ctx: CanvasRenderingContext2D, dark: boolean) {
	const w = ctx.canvas.width / FLUTES;
	for (let i = 0; i < FLUTES; i++) {
		ctx.save();
		ctx.translate(i * w, 0);
		const paint = ctx.createLinearGradient(0, 0, w, 0);
		paint.addColorStop(0, '#0c1a37');
		paint.addColorStop(0.25, dark ? '#13365b' : '#18435e');
		paint.addColorStop(0.48, dark ? '#117994' : '#4b99a3');
		paint.addColorStop(0.51, '#051528');
		paint.addColorStop(0.61, '#0a1427');
		paint.addColorStop(0.8, i % 2 === 0 ? '#23345b' : '#115371');
		paint.addColorStop(1, '#0c1a37');
		ctx.fillStyle = paint;
		ctx.fillRect(0, 0, w + 1, 1024);
		ctx.fillStyle = '#7ff5fe';
		ctx.fillRect(w * 0.46, 0, 1.6, 1024);
		ctx.fillStyle = '#b58442';
		ctx.fillRect(w * 0.7, 0, 2.5, 1024);
		for (let row = 0; row < 16; row++) {
			ctx.fillStyle = row % 4 === 0 ? '#ffe394' : '#7c9897';
			ctx.fillRect(w * 0.75, row * 64, row % 4 === 0 ? 11 : 5, 4);
		}
		ctx.restore();
	}
	// A receding band of warped ivory and obsidian chess tiles.
	for (let row = 0; row < 3; row++) {
		for (let col = 0; col < FLUTES * 4; col++) {
			ctx.fillStyle =
				(row + col) % 2 === 0 ? (dark ? '#94b6c4' : '#f4e6c6') : '#071527';
			ctx.fillRect((col * w) / 4, 1024 - (row + 1) * 43 - 68, w / 4 - 1, 42);
		}
	}
	const occlusion = ctx.createLinearGradient(0, 0, 0, 1024);
	occlusion.addColorStop(0, '#2ebbcdb0');
	occlusion.addColorStop(0.21, '#02163260');
	occlusion.addColorStop(0.5, '#020f26a0');
	occlusion.addColorStop(0.76, '#13213516');
	occlusion.addColorStop(0.93, '#050e2200');
	occlusion.addColorStop(1, '#040a1dc9');
	ctx.fillStyle = occlusion;
	ctx.fillRect(0, 0, ctx.canvas.width, 1024);
}

const lip = profile(
	[2, -0.21],
	[2.27, -0.24],
	[2.34, -0.18],
	[2.36, -0.08],
	[2.34, 0.01],
	[2.27, 0.055],
	[2.18, 0.046],
	[2.15, 0.02],
	[2.12, 0.09],
	[2.08, 0.11],
	[2.03, 0.08],
	[1.99, 0.012],
	[1.98, -0.08],
	[2, -0.21],
);
const sockets = profile(
	[0.74, -0.1],
	[1.1, -0.12],
	[1.11, 0.05],
	[0.97, 0.13],
	[0.8, 0.13],
	[0.74, 0.08],
);

function Mouth() {
	return (
		<group>
			<mesh rotation-x={Math.PI / 2}>
				<latheGeometry args={[lip, 160]} />
				<meshStandardMaterial {...enamel} />
			</mesh>
			{[
				[2.357, 0.028, -0.03],
				[2.3, 0.016, 0.044],
				[2.15, 0.018, 0.071],
				[2.082, 0.043, 0.094],
				[2.005, 0.018, 0.045],
			].map(([r, width, z]) => (
				<mesh key={r} position-z={z}>
					<torusGeometry args={[r, width, 10, 160]} />
					<meshStandardMaterial {...gold} />
				</mesh>
			))}
			<DialMarks count={144} radius={2.25} depth={0.056}>
				<boxGeometry args={[0.012, 0.064, 0.018]} />
				<meshStandardMaterial {...paleGold} />
			</DialMarks>
			<DialMarks count={24} radius={2.22} depth={0.067}>
				<octahedronGeometry args={[0.068]} />
				<meshStandardMaterial {...gold} />
			</DialMarks>
			<DialMarks count={8} radius={2.33} depth={0.072}>
				<octahedronGeometry args={[0.14]} />
				<meshStandardMaterial {...gold} />
			</DialMarks>
			<DialMarks count={8} radius={2.32} depth={0.205}>
				<octahedronGeometry args={[0.065]} />
				<meshStandardMaterial
					color="#0c8691"
					emissive="#00333a"
					metalness={0.34}
					roughness={0.14}
				/>
			</DialMarks>
		</group>
	);
}

function Spiral({ dark }: { dark: boolean }) {
	const wall = useArtwork(1536, 1024, lining, dark);
	return (
		<group>
			<mesh>
				<Surface args={[bore, 192, 96]} />
				<meshStandardMaterial
					map={wall}
					emissiveMap={wall}
					emissive="white"
					emissiveIntensity={0.16}
					color={dark ? '#495f7d' : '#7f97ac'}
					metalness={0.4}
					roughness={0.5}
				/>
			</mesh>
			{ribs.map(({ curve: rib, index: i }) => (
				<mesh key={i}>
					<tubeGeometry
						args={[rib, 80, i % 2 === 0 ? 0.028 : 0.014, 7, false]}
					/>
					<meshStandardMaterial {...gold} />
				</mesh>
			))}
			{[0.195, 0.68].map((depth) => (
				<group
					key={depth}
					position={[0.42 * depth, 0.34 * depth, -DEPTH * depth]}
				>
					<mesh>
						<torusGeometry args={[2.018 - depth * 1.06, 0.032, 10, 100]} />
						<meshStandardMaterial {...enamel} />
					</mesh>
					<mesh position-z={0.033}>
						<torusGeometry args={[2.02 - depth * 1.06, 0.01, 7, 100]} />
						<meshStandardMaterial {...paleGold} />
					</mesh>
				</group>
			))}
		</group>
	);
}

export function Tunnel({ dark }: { dark: boolean }) {
	const group = useRef<THREE.Group>(null);
	const center = useRef<THREE.Group>(null);
	useFrame((_, delta) => {
		if (!group.current || !center.current) return;
		group.current.rotation.z -= Math.min(delta, 0.05) * 0.045;
		center.current.rotation.z = -group.current.rotation.z;
	});

	return (
		<group>
			<Mouth />
			<group ref={group}>
				<Spiral dark={dark} />
				<Packets dark={dark} />
				<group ref={center} position={[0.42, 0.34, -DEPTH]}>
					<mesh rotation-x={Math.PI / 2}>
						<latheGeometry args={[sockets, 96]} />
						<meshStandardMaterial {...gold} />
					</mesh>
					<mesh position-z={0.13}>
						<torusGeometry args={[0.91, 0.046, 8, 96]} />
						<meshStandardMaterial {...enamel} />
					</mesh>
					<group scale={0.79} position-z={0.09}>
						<Optic dark={dark} />
					</group>
					<Halo
						color="#0ae4ff"
						size={5}
						position={[0, 0, 0.51]}
						opacity={0.26}
					/>
					<pointLight
						color="#1aefff"
						intensity={1.4}
						distance={5.25}
						position={[0, 0, 0.88]}
					/>
				</group>
			</group>
			<pointLight
				color="#11bdff"
				intensity={0.78}
				distance={4.5}
				position={[-0.4, 0, -2.6]}
			/>
		</group>
	);
}
