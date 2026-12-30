import { useFrame } from '@react-three/fiber';
import { type ReactNode, useRef } from 'react';
import type * as THREE from 'three';
import { type Point, TAU, useArtwork } from '@/components/three/finishes.tsx';
import { ChessKing } from './ChessKing.tsx';
import { BrassKey } from './Key.tsx';
import { PlayingCard } from './PlayingCard.tsx';
import { PocketWatch } from './Watch.tsx';

function Drift({
	position,
	rotation,
	scale,
	phase,
	children,
}: {
	position: Point;
	rotation: Point;
	scale: number;
	phase: number;
	children: ReactNode;
}) {
	const ref = useRef<THREE.Group>(null);
	const elapsed = useRef(phase);
	useFrame((_, delta) => {
		const group = ref.current;
		if (!group) return;
		elapsed.current += Math.min(delta, 0.06) * 0.48;
		const t = elapsed.current;
		const arc = 0.046 * Math.sin(t);
		const [x, y, z] = position;
		group.position.set(x - y * arc, y + x * arc, z + Math.cos(t) * 0.165);
		group.rotation.set(
			rotation[0] + 0.122 * Math.sin(t * 1.16),
			rotation[1] + 0.15 * Math.cos(t),
			rotation[2] + 0.09 * Math.sin(t * 0.9),
		);
	});

	return (
		<group ref={ref} scale={scale} position={position} rotation={rotation}>
			{children}
		</group>
	);
}

function packet(ctx: CanvasRenderingContext2D, dark: boolean) {
	ctx.fillStyle = dark ? '#144e6cb8' : '#082b54c4';
	ctx.lineWidth = 6;
	ctx.strokeStyle = '#6aeeee';
	ctx.beginPath();
	ctx.roundRect(4, 4, 248, 152, 12);
	ctx.fill();
	ctx.stroke();
	ctx.fillStyle = '#54fcf5';
	ctx.fillRect(7, 35, 242, 3);
	for (let i = 0; i < 3; i++) {
		ctx.beginPath();
		ctx.arc(23 + i * 18, 21, 5, 0, TAU);
		ctx.fill();
	}
	ctx.lineWidth = 10;
	ctx.beginPath();
	ctx.moveTo(23, 60);
	ctx.lineTo(45, 79);
	ctx.lineTo(23, 98);
	ctx.stroke();
	ctx.fillRect(63, 77, 72, 10);
	ctx.fillStyle = '#ffe7a8';
	ctx.fillRect(147, 77, 37, 10);
	ctx.fillRect(22, 118, 101, 9);
}

export function Packets({ dark }: { dark: boolean }) {
	const map = useArtwork(256, 160, packet, dark);
	const ref = useRef<THREE.Group>(null);
	const elapsed = useRef(0);
	useFrame((_, delta) => {
		if (!ref.current) return;
		elapsed.current += Math.min(delta, 0.06);
		for (const [i, mesh] of ref.current.children.entries()) {
			const t = (elapsed.current * 0.075 + i / 3 + 0.16) % 1;
			const angle = t * 4.5 + (TAU * i) / 3 + 0.44;
			const radius = 1.72 - t * 0.69;
			mesh.position.set(
				radius * Math.cos(angle) + 0.35 * t,
				radius * Math.sin(angle) + 0.28 * t,
				0.42 - t * 6.32,
			);
			mesh.rotation.set(-0.27, 0.54 * Math.sin(angle), angle - 0.38);
			mesh.scale.setScalar(Math.min(1, t * 9, (1 - t) * 7));
		}
	});
	return (
		<group ref={ref}>
			{['query', 'event', 'reply'].map((id) => (
				<mesh key={id}>
					<planeGeometry args={[0.49, 0.305]} />
					<meshBasicMaterial
						map={map}
						transparent
						toneMapped={false}
						depthWrite={false}
					/>
				</mesh>
			))}
		</group>
	);
}

export function RabbitHoleArtifacts() {
	return (
		<group>
			<Drift
				position={[-1.61, 1.2, 0.94]}
				rotation={[-0.18, 0.38, 0.495]}
				scale={0.94}
				phase={0.42}
			>
				<PlayingCard design="heart" />
			</Drift>
			<Drift
				position={[1.56, -1.2, 0.91]}
				rotation={[-0.15, -0.46, -0.48]}
				scale={0.89}
				phase={2.6}
			>
				<PlayingCard design="spade" />
			</Drift>
			<Drift
				position={[-0.38, 1.41, -0.75]}
				rotation={[0.46, 0.32, -0.76]}
				scale={0.52}
				phase={4}
			>
				<PlayingCard design="back" />
			</Drift>
			<Drift
				position={[-0.3, -1.25, -0.96]}
				rotation={[0.22, -0.37, 0.75]}
				scale={0.45}
				phase={1.84}
			>
				<PlayingCard design="diamond" />
			</Drift>
			<Drift
				position={[1.51, 1.42, 0.87]}
				rotation={[-0.23, -0.46, -0.725]}
				scale={0.907}
				phase={4.63}
			>
				<BrassKey />
			</Drift>
			<Drift
				position={[-1.18, -1.19, 1.07]}
				rotation={[0.22, 0.52, 0.32]}
				scale={0.69}
				phase={3.22}
			>
				<PocketWatch />
			</Drift>
			<Drift
				position={[-1.01, 0.125, -0.87]}
				rotation={[-0.05, 0.18, 0.52]}
				scale={0.86}
				phase={5.56}
			>
				<ChessKing />
			</Drift>
		</group>
	);
}
