import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Halo } from '@/components/three/finishes.tsx';
import { nodes, type Route, type TrafficStageId } from './layout.ts';

const vertexShader = `
	uniform float strength;
	varying float along;
	void main() {
		along=uv.x;
		vec3 shell=position+normal*strength*0.58;
		gl_Position=projectionMatrix*modelViewMatrix*vec4(shell,1.);
	}
`;

const fragmentShader = `
	uniform vec3 tint;
	uniform float strength;
	uniform float progress;
	uniform float gain;
	uniform float tail;
	uniform float light;
	varying float along;
	void main() {
		float d = progress - along;
		float streak = smoothstep(0., tail, tail - d) * smoothstep(-0.022,0.,d) * gain;
		vec3 col = tint * (0.7 + strength*0.3 + streak) + (1.-light) * vec3(streak*0.72);
		float alpha = min(1., 0.62 + light*0.05 + strength*0.31 + streak);
		gl_FragColor = vec4(col,alpha);
		#include <colorspace_fragment>
	}
`;

function carriesTraffic({ branch, returning }: Route, active: TrafficStageId) {
	if (active === 'gateway') return branch !== 'clock' && branch !== 'trace';
	if (active === 'state' && branch === 'microvm') return returning;
	return nodes[branch].stage === active;
}

export function Signal({
	route,
	active,
	dark,
	compact,
	offset,
}: {
	route: Route;
	active: TrafficStageId;
	dark: boolean;
	compact: boolean;
	offset: number;
}) {
	const { path, branch, returning } = route;
	const secondary = branch === 'trace' || branch === 'clock';
	const blocked = branch === 'block';
	const color =
		nodes[branch === 'microvm' && returning ? 'gateway' : branch][
			dark ? 'dark' : 'light'
		];
	const size = (compact ? 0.77 : 1) * (secondary ? 0.65 : 1);
	const selected = carriesTraffic(route, active);
	const { curve, arrow, rotation, rate } = useMemo(() => {
		const z = returning ? -39 : -16;
		const [p, a, b, q] = path.map(
			([x, y], i) => new THREE.Vector3(x, -y, i === 0 || i === 3 ? -29 : z),
		);
		const curve = new THREE.CubicBezierCurve3(p, a, b, q);
		const dir = curve.getTangentAt(0.61);
		const rotation = new THREE.Quaternion().setFromUnitVectors(
			new THREE.Vector3(0, 1, 0),
			dir,
		);
		return {
			curve,
			arrow: curve.getPointAt(0.61),
			rotation,
			rate: (compact ? 59 : 89) / curve.getLength(),
		};
	}, [path, returning, compact]);
	const uniforms = useMemo(
		() => ({
			tint: { value: new THREE.Color(color) },
			progress: { value: 0 },
			gain: { value: 1 },
			strength: { value: 0 },
			light: { value: dark ? 0 : 1 },
			tail: { value: Math.min(0.4, 55 / curve.getLength()) },
		}),
		[curve, color, dark],
	);
	const line = useRef<THREE.ShaderMaterial>(null);
	const pulse = useRef<THREE.Group>(null);
	const speed = useRef(1);
	const phase = useRef(offset);
	const focus = useRef(0);
	useFrame(({ frameloop }, delta) => {
		if (!line.current || !pulse.current) return;
		const dt = Math.min(0.06, delta);
		const target = selected ? 1 : 0;
		focus.current =
			frameloop === 'demand'
				? target
				: THREE.MathUtils.damp(focus.current, target, 5.8, dt);
		speed.current = THREE.MathUtils.damp(
			speed.current,
			active === 'clock' && !secondary ? 0.23 : 1,
			3.2,
			dt,
		);
		phase.current = (phase.current + dt * rate * speed.current) % 1;
		const t = phase.current;
		const impact = blocked ? Math.max(0, (t - 0.86) / 0.14) : 0;
		const head = blocked ? Math.min(1, t / 0.91) : t;
		const gain = Math.min(1, t * 10, blocked ? 1 - impact : (1 - t) * 14);
		const u = line.current.uniforms;
		u.progress.value = head;
		u.strength.value = focus.current;
		u.gain.value = gain;
		curve.getPointAt(head, pulse.current.position);
		pulse.current.position.z += 3;
		if (impact) {
			pulse.current.position.x -= impact * 10;
			pulse.current.position.y += impact * 13;
		}
		pulse.current.scale.setScalar(size * (1 + 0.28 * focus.current) * gain);
	});

	return (
		<group>
			<mesh>
				<tubeGeometry args={[curve, 48, 1.45 * size, 6, false]} />
				<shaderMaterial
					ref={line}
					uniforms={uniforms}
					vertexShader={vertexShader}
					fragmentShader={fragmentShader}
					transparent
					depthWrite={false}
				/>
			</mesh>
			{!secondary && (
				<mesh position={arrow} quaternion={rotation}>
					<coneGeometry args={[5.8 * size, 12 * size, 10]} />
					<meshBasicMaterial color={color} toneMapped={false} />
				</mesh>
			)}
			<group ref={pulse}>
				<mesh>
					<sphereGeometry args={[5.4, 14, 10]} />
					<meshBasicMaterial color={color} toneMapped={false} />
				</mesh>
				<mesh position-z={5.47}>
					<circleGeometry args={[dark ? 3.3 : 2.85, 14]} />
					<meshBasicMaterial color="#fffcda" toneMapped={false} />
				</mesh>
				<Halo
					color={color}
					size={dark ? 42 : 35}
					position={[0, 0, dark ? 6 : -1]}
					opacity={dark ? 0.7 : 0.36}
					shadow={!dark}
				/>
			</group>
		</group>
	);
}
