import { RoundedBox } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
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

const crystal = profile(
	[0, -0.64],
	[0.38, -0.31],
	[0.43, 0.19],
	[0.39, 0.24],
	[0, 0.77],
);
const plinth = profile(
	[0, -0.22],
	[0.61, -0.22],
	[0.666, -0.16],
	[0.666, -0.115],
	[0.595, -0.076],
	[0.567, 0.04],
	[0.61, 0.092],
	[0.608, 0.142],
	[0.55, 0.165],
	[0.37, 0.171],
	[0.34, 0.111],
	[0, 0.11],
);

function Plinth({ color }: { color: string }) {
	return (
		<group position-y={-0.72} rotation-x={0.29}>
			<mesh>
				<latheGeometry args={[plinth, 48]} />
				<meshStandardMaterial {...enamel} />
			</mesh>
			{[-0.157, 0.106].map((y) => (
				<mesh key={y} rotation-x={Math.PI / 2} position-y={y}>
					<torusGeometry args={[y > 0 ? 0.606 : 0.657, 0.037, 8, 48]} />
					<meshStandardMaterial {...gold} />
				</mesh>
			))}
			<mesh rotation-x={Math.PI / 2}>
				<torusGeometry args={[0.582, 0.022, 6, 48]} />
				<meshBasicMaterial color={color} toneMapped={false} />
			</mesh>
			<mesh rotation-x={-Math.PI / 2} position-y={0.158}>
				<circleGeometry args={[0.376, 36]} />
				<meshBasicMaterial color={color} toneMapped={false} />
			</mesh>
		</group>
	);
}

export function Synthesizer() {
	const gem = useRef<THREE.Group>(null);
	useFrame((_, delta) => {
		if (!gem.current) return;
		gem.current.rotation.y += Math.min(delta, 0.05) * 0.54;
		gem.current.position.y =
			0.251 + Math.sin(gem.current.rotation.y * 3) * 0.067;
	});
	return (
		<group>
			<Plinth color="#ffad24" />
			<group ref={gem} position-y={0.25}>
				<mesh>
					<latheGeometry args={[crystal, 7]} />
					<meshPhysicalMaterial
						flatShading
						color="#ffab29"
						roughness={0.17}
						emissive="#b03b00"
						emissiveIntensity={0.71}
						metalness={0.68}
						clearcoat={1}
					/>
				</mesh>
				<mesh scale={1.012}>
					<latheGeometry args={[crystal, 7]} />
					<meshBasicMaterial
						wireframe
						transparent
						opacity={0.47}
						color="#ffe5a8"
					/>
				</mesh>
				<group rotation-x={Math.PI / 2}>
					<DialMarks count={5} radius={0.759}>
						<octahedronGeometry args={[0.066]} />
						<meshStandardMaterial
							{...gold}
							emissive="#e77300"
							emissiveIntensity={0.59}
						/>
					</DialMarks>
				</group>
			</group>
			{[-1, 1].map((sign) => (
				<group rotation-z={sign * 0.46} position-y={0.129} key={sign}>
					<mesh rotation-x={1.19}>
						<torusGeometry args={[0.86, 0.024, 8, 64]} />
						<meshStandardMaterial {...gold} />
					</mesh>
				</group>
			))}
			<Halo
				color="#ff9106"
				size={2.21}
				opacity={0.46}
				position={[0, 0.15, 0.49]}
			/>
			<Halo
				color="#fff268"
				size={[0.44, 1.83, 1]}
				opacity={0.68}
				position={[0, -0.126, 0.53]}
			/>
		</group>
	);
}

// Equirectangular outlines beneath the globe's brass meridian.
const land = [
	'M23 45 L65 20 113 27 149 61 96 103 74 129 51 93 50 58 Z',
	'M102 122 L145 137 160 163 128 203 120 233 111 203 112 174 96 148 Z',
	'M165 9 L207 11 183 46 166 35 Z',
	'M219 97 L236 80 268 85 288 118 275 151 259 184 244 177 237 138 216 126 Z',
	'M221 76 L243 34 265 41 293 23 411 31 462 47 413 65 392 112 372 110 357 129 340 93 314 119 295 89 272 76 254 60 241 81 Z',
	'M374 163 L410 143 430 164 430 185 400 187 388 180 371 184 Z',
];
function atlas(ctx: CanvasRenderingContext2D, dark: boolean) {
	ctx.fillStyle = dark ? '#057685' : '#04656f';
	ctx.fillRect(0, 0, 512, 256);
	ctx.fillStyle = dark ? '#68edcd' : '#71d6bc';
	for (const outline of land) ctx.fill(new Path2D(outline));
	ctx.strokeStyle = '#aefcf1ac';
	ctx.lineWidth = 1.65;
	ctx.beginPath();
	for (let i = 0; i < 16; i++) {
		ctx.moveTo(i * 32, 0);
		ctx.lineTo(i * 32, 256);
		ctx.moveTo(0, i * 32);
		ctx.lineTo(512, i * 32);
	}
	ctx.stroke();
}

export function WebGlobe({ dark }: { dark: boolean }) {
	const map = useArtwork(512, 256, atlas, dark);
	const globe = useRef<THREE.Mesh>(null);
	useFrame((_, delta) => {
		if (globe.current) globe.current.rotation.y -= Math.min(delta, 0.06) * 0.18;
	});
	return (
		<group>
			<Plinth color="#58ead1" />
			<group rotation-z={-0.38} position-y={0.142}>
				<mesh ref={globe} rotation-y={-1.14}>
					<sphereGeometry args={[0.655, 48, 32]} />
					<meshStandardMaterial
						map={map}
						metalness={0.24}
						roughness={0.23}
						emissive="white"
						emissiveMap={map}
						emissiveIntensity={0.25}
					/>
				</mesh>
				<mesh rotation-y={-0.55}>
					<torusGeometry args={[0.784, 0.04, 9, 64]} />
					<meshStandardMaterial {...gold} />
				</mesh>
				<mesh rotation-x={1.25}>
					<torusGeometry args={[0.824, 0.024, 9, 64]} />
					<meshStandardMaterial {...paleGold} />
				</mesh>
				<mesh>
					<cylinderGeometry args={[0.054, 0.054, 1.77, 12]} />
					<meshStandardMaterial {...gold} />
				</mesh>
			</group>
		</group>
	);
}

const stop = new THREE.Shape();
for (let i = 0; i <= 8; i++) {
	const a = ((i + 0.5) * TAU) / 8;
	const pt: [number, number] = [Math.sin(a), Math.cos(a)];
	if (i === 0) stop.moveTo(...pt);
	else stop.lineTo(...pt);
}
const bevel = {
	depth: 0.16,
	bevelThickness: 0.042,
	bevelSize: 0.052,
	bevelSegments: 3,
};

export function Barrier() {
	return (
		<group rotation={[0.09, -0.33, 0]}>
			<mesh position-z={-0.26}>
				<extrudeGeometry args={[stop, bevel]} />
				<meshStandardMaterial {...enamel} />
			</mesh>
			<mesh position-z={-0.057} scale={0.955}>
				<extrudeGeometry args={[stop, bevel]} />
				<meshStandardMaterial
					color="#aa1129"
					metalness={0.56}
					roughness={0.25}
					emissive="#740419"
				/>
			</mesh>
			<mesh position-z={0.052} scale={0.834}>
				<extrudeGeometry args={[stop, bevel]} />
				<meshStandardMaterial
					color="#360d20"
					roughness={0.34}
					metalness={0.46}
				/>
			</mesh>
			<mesh position-z={0.245} rotation-z={TAU / 16}>
				<torusGeometry args={[0.817, 0.025, 8, 8]} />
				<meshBasicMaterial color="#ff5665" toneMapped={false} />
			</mesh>
			<DialMarks count={8} radius={0.708} depth={0.23}>
				<octahedronGeometry args={[0.043]} />
				<meshStandardMaterial {...paleGold} />
			</DialMarks>
			<RoundedBox
				args={[1.07, 0.22, 0.094]}
				radius={0.042}
				position-z={0.277}
				smoothness={2}
			>
				<meshStandardMaterial
					color="#ffe5d1"
					emissive="#ff6964"
					emissiveIntensity={1.1}
				/>
			</RoundedBox>
			<Halo
				color="#ff1735"
				size={[2.09, 1.02, 1]}
				opacity={0.51}
				position={[0, 0, 0.37]}
			/>
		</group>
	);
}
