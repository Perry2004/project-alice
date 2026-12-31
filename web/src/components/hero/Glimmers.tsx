import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type * as THREE from 'three';
import { TAU, useArtwork } from '@/components/three/finishes.tsx';

function flare(ctx: CanvasRenderingContext2D, sharp: boolean) {
	const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
	gradient.addColorStop(0, 'white');
	gradient.addColorStop(sharp ? 0.08 : 0.3, '#ffffffaa');
	if (sharp) gradient.addColorStop(0.5, '#ffffff0f');
	gradient.addColorStop(1, '#ffffff00');
	ctx.fillStyle = gradient;
	ctx.fillRect(0, 0, 64, 64);
	if (!sharp) return;
	ctx.translate(32, 32);
	ctx.beginPath();
	ctx.moveTo(0, -32);
	for (let i = 0; i < 4; i++) {
		ctx.bezierCurveTo(4, -5, 5, -4, 32, 0);
		ctx.rotate(Math.PI / 2);
	}
	ctx.fillStyle = 'white';
	ctx.fill();
}

// A deterministic distribution keeps the stars in place on a theme change.
function spiral(count: number, near: number, far: number) {
	const points = [];
	for (let i = 0; i < count; i++) {
		const t = (i * 0.618034) % 1;
		const angle = i * TAU * 0.3942;
		const r = near + (far - near) * t;
		points.push(
			r * Math.cos(angle),
			r * Math.sin(angle),
			near > 2 ? -0.18 : 0.62 - 0.41 * t,
		);
	}
	return new Float32Array(points);
}
const dust = spiral(112, 0.52, 2.48);
const stars = spiral(10, 0.85, 2.04);
const outer = spiral(12, 2.51, 2.79);

export function Glimmers({ dark }: { dark: boolean }) {
	const dots = useArtwork(64, 64, flare, false);
	const gleam = useArtwork(64, 64, flare, true);
	const sky = useRef<THREE.Group>(null);
	const flash = useRef<THREE.PointsMaterial>(null);
	useFrame((_, delta) => {
		if (!sky.current || !flash.current) return;
		sky.current.rotation.z += Math.min(delta, 0.05) * 0.044;
		flash.current.opacity = 0.74 + 0.25 * Math.sin(sky.current.rotation.z * 28);
	});
	return (
		<group ref={sky}>
			<points>
				<bufferGeometry>
					<bufferAttribute attach="attributes-position" args={[dust, 3]} />
				</bufferGeometry>
				<pointsMaterial
					size={0.16}
					map={dots}
					color="#ffdf8e"
					transparent
					opacity={0.9}
					depthWrite={false}
					toneMapped={false}
				/>
			</points>
			<points>
				<bufferGeometry>
					<bufferAttribute attach="attributes-position" args={[stars, 3]} />
				</bufferGeometry>
				<pointsMaterial
					ref={flash}
					size={0.58}
					map={gleam}
					color="#ffefbf"
					transparent
					depthWrite={false}
					toneMapped={false}
				/>
			</points>
			<points>
				<bufferGeometry>
					<bufferAttribute attach="attributes-position" args={[outer, 3]} />
				</bufferGeometry>
				<pointsMaterial
					size={0.65}
					map={gleam}
					color={dark ? '#ffd276' : '#b07831'}
					transparent
					depthWrite={false}
					toneMapped={false}
				/>
			</points>
		</group>
	);
}
