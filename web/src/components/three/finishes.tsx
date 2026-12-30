import {
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
} from 'react';
import * as THREE from 'three';

export const gold = { color: '#ecac52', metalness: 0.91, roughness: 0.21 };
export const brushed = {
	...gold,
	color: '#dfa145',
	roughness: 0.3,
	anisotropy: 0.56,
	anisotropyRotation: 0.16,
};
export const paleGold = { color: '#ffdc8c', metalness: 0.82, roughness: 0.18 };
export const enamel = { color: '#102039', metalness: 0.56, roughness: 0.29 };
export const TAU = 2 * Math.PI;
export type Point = [number, number, number];

export function useArtwork<T>(
	width: number,
	height: number,
	paint: (ctx: CanvasRenderingContext2D, variant: T) => void,
	variant: T,
) {
	const texture = useMemo(() => {
		const canvas = document.createElement('canvas');
		canvas.width = width;
		canvas.height = height;
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new Error('Canvas textures unavailable');
		paint(ctx, variant);
		const map = new THREE.CanvasTexture(canvas);
		map.colorSpace = THREE.SRGBColorSpace;
		map.anisotropy = 4;
		return map;
	}, [width, height, paint, variant]);
	useEffect(() => () => texture.dispose(), [texture]);
	return texture;
}

export function profile(...points: [number, number][]) {
	return points.map(([r, z]) => new THREE.Vector2(r, z));
}

// Repeat a machined detail around a bezel in a single draw call.
export function DialMarks({
	count,
	radius,
	depth = 0,
	offset = 0,
	children,
}: {
	count: number;
	radius: number;
	depth?: number;
	offset?: number;
	children: ReactNode;
}) {
	const ref = useRef<THREE.InstancedMesh>(null);
	useLayoutEffect(() => {
		const mesh = ref.current;
		if (!mesh) return;
		const matrix = new THREE.Matrix4();
		for (let i = 0; i < count; i++) {
			const angle = (TAU * i) / count + offset;
			matrix.makeRotationZ(angle);
			matrix.setPosition(
				-Math.sin(angle) * radius,
				Math.cos(angle) * radius,
				depth,
			);
			mesh.setMatrixAt(i, matrix);
		}
		mesh.instanceMatrix.needsUpdate = true;
		mesh.computeBoundingSphere();
	}, [count, radius, depth, offset]);
	return (
		<instancedMesh ref={ref} args={[undefined, undefined, count]}>
			{children}
		</instancedMesh>
	);
}

function drawHalo(ctx: CanvasRenderingContext2D, spread: number) {
	const fade = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
	fade.addColorStop(0, '#fff');
	fade.addColorStop(spread, '#ffffff66');
	fade.addColorStop(0.75, '#ffffff0a');
	fade.addColorStop(1, '#ffffff00');
	ctx.fillStyle = fade;
	ctx.fillRect(0, 0, 128, 128);
}

export function Halo({
	color,
	size,
	position,
	opacity = 0.65,
	shadow = false,
}: {
	color: string;
	size: Point | number;
	position?: Point;
	opacity?: number;
	shadow?: boolean;
}) {
	const texture = useArtwork(128, 128, drawHalo, shadow ? 0.46 : 0.32);
	if (shadow)
		return (
			<mesh position={position} scale={size}>
				<planeGeometry />
				<meshBasicMaterial
					map={texture}
					color={color}
					transparent
					toneMapped={false}
					opacity={opacity}
					depthWrite={false}
				/>
			</mesh>
		);
	return (
		<sprite position={position} scale={size}>
			<spriteMaterial
				map={texture}
				color={color}
				transparent
				toneMapped={false}
				depthWrite={false}
				opacity={opacity}
				blending={THREE.AdditiveBlending}
			/>
		</sprite>
	);
}
