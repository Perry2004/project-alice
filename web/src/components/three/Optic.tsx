import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { gold, Halo, TAU } from './finishes.tsx';
import fragmentShader from './lens.frag.glsl?raw';

const vertexShader = `
	varying vec2 aperture;
	varying vec3 surface;
	void main(){
		aperture = vec2(position.x, -position.z);
		surface = normalize(normalMatrix * normal);
		gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
	}
`;

const keyhole = new THREE.Shape();
keyhole.absarc(0, 0.18, 0.28, -Math.PI / 3, (Math.PI * 4) / 3, false);
keyhole.lineTo(-0.25, -0.47);
keyhole.lineTo(0.25, -0.47);
keyhole.closePath();
const rim = {
	curveSegments: 24,
	depth: 0.045,
	bevelThickness: 0.027,
	bevelSize: 0.044,
	bevelSegments: 3,
};

export function Optic({ dark }: { dark: boolean }) {
	const uniforms = useMemo(
		() => ({
			time: { value: 0 },
			tint: { value: new THREE.Color(dark ? '#0ddcf6' : '#0bb3dc') },
		}),
		[dark],
	);
	const lens = useRef<THREE.ShaderMaterial>(null);
	useFrame((_, delta) => {
		if (lens.current) lens.current.uniforms.time.value += Math.min(delta, 0.06);
	});

	return (
		<group>
			<mesh rotation-x={Math.PI / 2} scale={[1, 0.3, 1]}>
				<sphereGeometry args={[1, 64, 24, 0, TAU, 0, Math.PI / 2]} />
				<shaderMaterial
					ref={lens}
					uniforms={uniforms}
					vertexShader={vertexShader}
					fragmentShader={fragmentShader}
				/>
			</mesh>
			<mesh position-z={0.29}>
				<extrudeGeometry args={[keyhole, rim]} />
				<meshBasicMaterial
					attach="material-0"
					color="#f2ffff"
					toneMapped={false}
				/>
				<meshStandardMaterial attach="material-1" {...gold} />
			</mesh>
			<Halo position={[0, 0, 0.38]} color="#67efff" size={1.6} opacity={0.42} />
			<Halo
				position={[0, 0, 0.38]}
				color="#53ddff"
				size={[3.8, 0.085, 1]}
				opacity={0.74}
			/>
		</group>
	);
}
