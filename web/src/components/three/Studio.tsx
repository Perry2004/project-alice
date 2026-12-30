import { useFrame, useThree } from '@react-three/fiber';
import { useReducedMotion } from 'motion/react';
import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// Bake reflections once per renderer, without a remote HDR or a per-frame cube camera.
export function StudioLights({ dark }: { dark: boolean }) {
	const gl = useThree((s) => s.gl);
	const scene = useThree((s) => s.scene);
	useLayoutEffect(() => {
		const room = new RoomEnvironment();
		const generator = new THREE.PMREMGenerator(gl);
		const environment = generator.fromScene(room, 0.02, 0.1, 80, { size: 128 });
		scene.environment = environment.texture;
		room.dispose();
		generator.dispose();
		return () => {
			scene.environment = null;
			environment.dispose();
		};
	}, [gl, scene]);

	useLayoutEffect(() => {
		scene.environmentIntensity = dark ? 0.43 : 0.58;
	}, [dark, scene]);

	return (
		<>
			<directionalLight
				color="#ffe6bd"
				intensity={dark ? 1.84 : 2.13}
				position={[-3, 5, 4]}
			/>
			<directionalLight
				color="#93daff"
				intensity={dark ? 2.6 : 1.8}
				position={[3, 1, -3]}
			/>
			<directionalLight
				color="#ffb85e"
				intensity={0.77}
				position={[3, -4, 1]}
			/>
			<hemisphereLight args={['#ffeede', '#6c8ba8', dark ? 0.15 : 0.3]} />
		</>
	);
}

// Orbit about the model's origin. Keeping the tilt bounded preserves the labels
// on the diagram and a view through the mouth of the tunnel at every angle.
export function OrbitRig({
	children,
	limit = 0.24,
	peek = 0,
}: {
	children: ReactNode;
	limit?: number;
	peek?: number;
}) {
	const canvas = useThree((s) => s.gl.domElement);
	const invalidate = useThree((s) => s.invalidate);
	const group = useRef<THREE.Group>(null);
	const reduced = useReducedMotion();
	const target = useRef({ x: 0, y: 0, z: 0 });

	useEffect(() => {
		let drag: { id: number; x: number; y: number } | null = null;
		const orbit = target.current;
		const reset = () => {
			if (drag) return;
			orbit.x = orbit.y = orbit.z = 0;
			invalidate();
		};
		const down = (e: PointerEvent) => {
			if (!e.isPrimary || e.button !== 0) return;
			drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
			canvas.setPointerCapture(e.pointerId);
			canvas.style.cursor = 'grabbing';
		};
		const move = (e: PointerEvent) => {
			if (!e.isPrimary || (!drag && (reduced || e.pointerType === 'touch')))
				return;
			const rect = canvas.getBoundingClientRect();
			if (drag) {
				const rate = 4 / Math.min(rect.width, rect.height);
				orbit.y =
					THREE.MathUtils.clamp((e.clientX - drag.x) * rate, -1, 1) * limit;
				orbit.x =
					THREE.MathUtils.clamp((e.clientY - drag.y) * rate, -1, 1) *
					limit *
					0.68;
			} else {
				orbit.y = ((e.clientX - rect.left) / rect.width - 0.5) * limit * 0.65;
				orbit.x = ((e.clientY - rect.top) / rect.height - 0.5) * limit * 0.44;
			}
			orbit.z = reduced ? 0 : peek;
			invalidate();
		};
		const up = (e: PointerEvent) => {
			if (drag?.id !== e.pointerId) return;
			drag = null;
			canvas.style.cursor = '';
			reset();
		};
		canvas.addEventListener('pointerdown', down);
		canvas.addEventListener('pointermove', move);
		canvas.addEventListener('lostpointercapture', up);
		canvas.addEventListener('pointerleave', reset);
		return () => {
			canvas.removeEventListener('pointerdown', down);
			canvas.removeEventListener('pointermove', move);
			canvas.removeEventListener('lostpointercapture', up);
			canvas.removeEventListener('pointerleave', reset);
		};
	}, [canvas, limit, peek, invalidate, reduced]);

	useFrame((_, delta) => {
		const rig = group.current;
		if (!rig) return;
		const t = reduced ? 1 : 1 - Math.exp(-5.5 * delta);
		rig.rotation.x = THREE.MathUtils.lerp(rig.rotation.x, target.current.x, t);
		rig.rotation.y = THREE.MathUtils.lerp(rig.rotation.y, target.current.y, t);
		rig.position.z = THREE.MathUtils.lerp(rig.position.z, target.current.z, t);
	});

	return <group ref={group}>{children}</group>;
}
