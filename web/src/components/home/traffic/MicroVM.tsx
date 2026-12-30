import { Instance, Instances, RoundedBox } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type * as THREE from 'three';
import {
	enamel,
	gold,
	Halo,
	paleGold,
	TAU,
	useArtwork,
} from '@/components/three/finishes.tsx';

function board(ctx: CanvasRenderingContext2D, dark: boolean) {
	const dye = ctx.createRadialGradient(256, 190, 14, 256, 180, 276);
	dye.addColorStop(0, '#8674ff');
	dye.addColorStop(0.52, '#273aa7');
	dye.addColorStop(1, '#0d1635');
	ctx.fillStyle = dye;
	ctx.fillRect(0, 0, 512, 384);
	ctx.translate(256, 192);
	ctx.lineWidth = 4;
	for (let side = 0; side < 4; side++) {
		for (let i = -4; i <= 4; i++) {
			const x = i * 20;
			const offset = 115 + 6 * Math.abs(i);
			ctx.strokeStyle = i % 2 === 0 ? '#98faff' : '#989cff';
			ctx.beginPath();
			ctx.moveTo(x, 90);
			ctx.lineTo(x, offset);
			ctx.lineTo(x * 1.7, offset + Math.abs(x * 0.7));
			ctx.lineTo(x * 1.7, 255);
			ctx.stroke();
			ctx.fillStyle = '#ffdc7d';
			ctx.fillRect(x - 4, 92, 8, 24);
			if (i % 2 === 0) {
				ctx.beginPath();
				ctx.arc(x, offset, 5.5, 0, TAU);
				ctx.fill();
			}
		}
		ctx.rotate(Math.PI / 2);
	}
	ctx.shadowBlur = 29;
	ctx.shadowColor = '#6ff';
	ctx.lineWidth = 9;
	ctx.strokeStyle = dark ? '#d1ffff' : '#a7efff';
	ctx.fillStyle = '#061731';
	ctx.beginPath();
	ctx.roundRect(-92, -92, 184, 184, 18);
	ctx.fill();
	ctx.stroke();
	ctx.lineWidth = 16;
	ctx.lineJoin = 'round';
	ctx.beginPath();
	ctx.moveTo(-52, -40);
	ctx.lineTo(-10, 0);
	ctx.lineTo(-52, 40);
	ctx.moveTo(5, 40);
	ctx.lineTo(56, 40);
	ctx.stroke();
}

const vents = [-3, -2, -1, 0, 1, 2, 3];

export function MicroVM({ dark }: { dark: boolean }) {
	const map = useArtwork(512, 384, board, dark);
	const core = useRef<THREE.MeshStandardMaterial>(null);
	const time = useRef(0);
	useFrame((_, delta) => {
		time.current += Math.min(delta, 0.06);
		if (core.current)
			core.current.emissiveIntensity =
				0.69 + 0.15 * Math.sin(time.current * 2.1);
	});

	return (
		<group rotation={[0.37, -0.58, 0]}>
			{[-1, 1].map((side) => (
				<group key={side} position-y={side * 0.57}>
					<RoundedBox
						args={[1.57, 0.18, 1.41]}
						radius={0.072}
						smoothness={2}
						bevelSegments={2}
					>
						<meshStandardMaterial {...enamel} />
					</RoundedBox>
					<RoundedBox
						args={[1.54, 0.07, 1.38]}
						position-y={0.09 * side}
						radius={0.034}
						smoothness={2}
						bevelSegments={2}
					>
						<meshStandardMaterial {...gold} />
					</RoundedBox>
					<RoundedBox
						args={[1.47, 0.044, 1.31]}
						position-y={-0.093 * side}
						radius={0.018}
						smoothness={2}
						bevelSegments={1}
					>
						<meshBasicMaterial color="#78aaff" toneMapped={false} />
					</RoundedBox>
				</group>
			))}
			<RoundedBox
				args={[1.3, 0.89, 1.15]}
				radius={0.075}
				smoothness={2}
				bevelSegments={2}
			>
				<meshStandardMaterial
					color="#151755"
					emissive="#2e2cc4"
					emissiveIntensity={0.4}
					metalness={0.36}
					roughness={0.26}
				/>
			</RoundedBox>
			<mesh position={[0, 0, 0.584]}>
				<planeGeometry args={[1.23, 0.87]} />
				<meshStandardMaterial
					ref={core}
					map={map}
					emissiveMap={map}
					emissive="white"
					roughness={0.27}
					toneMapped={false}
				/>
			</mesh>
			<RoundedBox
				args={[1.43, 0.94, 1.28]}
				radius={0.08}
				smoothness={2}
				bevelSegments={2}
			>
				<meshPhysicalMaterial
					color="#96c8ff"
					clearcoat={1}
					metalness={0.18}
					roughness={0.15}
					transparent
					opacity={0.21}
					depthWrite={false}
				/>
			</RoundedBox>
			{[-1, 1].flatMap((x) =>
				[-1, 1].map((z) => (
					<group position={[x * 0.683, 0, z * 0.61]} key={x * 2 + z}>
						<mesh>
							<cylinderGeometry args={[0.042, 0.042, 0.98, 12]} />
							<meshStandardMaterial {...paleGold} />
						</mesh>
						<mesh position-y={0.706}>
							<cylinderGeometry args={[0.052, 0.058, 0.03, 8]} />
							<meshStandardMaterial {...enamel} />
						</mesh>
					</group>
				)),
			)}
			<RoundedBox
				args={[1.2, 0.05, 1.02]}
				radius={0.024}
				position-y={0.71}
				smoothness={2}
				bevelSegments={1}
			>
				<meshStandardMaterial {...enamel} />
			</RoundedBox>
			<Instances limit={vents.length * 2} frames={2}>
				<boxGeometry />
				<meshStandardMaterial metalness={0.76} roughness={0.25} />
				{vents.map((i) => (
					<group key={i}>
						<Instance
							position={[i * 0.144, 0.746, 0]}
							scale={[0.059, 0.028, 0.78]}
							color={gold.color}
						/>
						<Instance
							position={[0.679, i * 0.108, 0]}
							scale={[0.068, 0.054, 0.85]}
							color={enamel.color}
						/>
					</group>
				))}
			</Instances>
			<Instances limit={vents.length} frames={2}>
				<boxGeometry />
				<meshBasicMaterial toneMapped={false} />
				{vents.map((i) => (
					<Instance
						key={i}
						position={[0.717, i * 0.108, -0.19]}
						scale={[0.01, 0.027, i % 2 === 0 ? 0.32 : 0.18]}
						color={i === 0 ? '#ffe6af' : '#9feeff'}
					/>
				))}
			</Instances>
			<Halo
				color="#635bff"
				size={2.13}
				opacity={0.33}
				position={[0, 0, 0.71]}
			/>
		</group>
	);
}
