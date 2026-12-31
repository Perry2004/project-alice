import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import {
	brushed,
	DialMarks,
	enamel,
	gold,
	paleGold,
	profile,
	TAU,
	useArtwork,
} from './finishes.tsx';

const HOURS = [
	'XII',
	'I',
	'II',
	'III',
	'IV',
	'V',
	'VI',
	'VII',
	'VIII',
	'IX',
	'X',
	'XI',
];

function face(ctx: CanvasRenderingContext2D, ivory: boolean) {
	const ink = ivory ? '#161c2e' : '#fff2c7';
	const paper = ctx.createRadialGradient(227, 190, 40, 256, 256, 256);
	paper.addColorStop(0, ivory ? '#fffefb' : '#284356');
	paper.addColorStop(0.83, ivory ? '#fff1d4' : '#0d2239');
	paper.addColorStop(1, ivory ? '#b79561' : '#030913');
	ctx.fillStyle = paper;
	ctx.fillRect(0, 0, 512, 512);
	ctx.translate(256, 256);
	ctx.strokeStyle = '#b6873c';
	for (const radius of [104, 136, 148, 216, 240, 248]) {
		ctx.beginPath();
		ctx.arc(0, 0, radius, 0, TAU);
		ctx.lineWidth = radius === 148 ? 3 : 1.8;
		ctx.stroke();
	}

	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	ctx.font = 'bold 53px Georgia, serif';
	for (let i = 0; i < 60; i++) {
		ctx.fillStyle = ink;
		ctx.fillRect(-1.6, -238, 3.2, 15);
		if (i % 5 === 0) {
			ctx.fillRect(-4, -238, 8, 21);
			ctx.fillText(HOURS[i / 5], 0, -181, 85);
		}
		ctx.rotate(TAU / 60);
	}
	ctx.lineWidth = 1.4;
	ctx.globalAlpha = 0.42;
	for (let i = 0; i < 36; i++) {
		ctx.rotate(TAU / 36);
		ctx.beginPath();
		ctx.ellipse(0, 0, 46, 129, 0, 0, TAU);
		ctx.stroke();
	}
	ctx.globalAlpha = 1;
	ctx.translate(0, 76);
	ctx.beginPath();
	ctx.arc(0, 0, 53, 0, TAU);
	ctx.fillStyle = ivory ? '#f9eccd' : '#10233a';
	ctx.fill();
	ctx.stroke();
	for (let i = 0; i < 30; i++) {
		ctx.fillStyle = i % 5 === 0 ? ink : '#bc853e';
		ctx.fillRect(-1.6, -49, 3.2, i % 5 === 0 ? 11 : 6);
		ctx.rotate(TAU / 30);
	}
	ctx.rotate(0.83);
	ctx.fillStyle = ink;
	ctx.fillRect(-2, -40, 4, 47);
	ctx.beginPath();
	ctx.arc(0, 0, 5, 0, TAU);
	ctx.fill();
}

const caseProfile = profile(
	[0, -0.22],
	[0.7, -0.22],
	[0.88, -0.18],
	[0.96, -0.1],
	[0.98, -0.03],
	[0.98, 0.068],
	[0.95, 0.102],
	[0.96, 0.14],
	[0.94, 0.176],
	[0.9, 0.193],
	[0.844, 0.18],
	[0.814, 0.136],
	[0.79, 0.09],
	[0, 0.09],
);
const hand = new THREE.Shape();
hand.moveTo(-0.018, -0.095);
hand.lineTo(-0.027, 0.29);
hand.bezierCurveTo(-0.13, 0.36, -0.05, 0.44, 0, 0.68);
hand.bezierCurveTo(0.05, 0.44, 0.13, 0.36, 0.027, 0.29);
hand.lineTo(0.018, -0.095);
hand.closePath();
const eyelet = new THREE.Path();
eyelet.absarc(0, 0.384, 0.033, 0, TAU, true);
hand.holes.push(eyelet);

export function Chronometer({
	ivory = true,
	accelerated = false,
}: {
	ivory?: boolean;
	accelerated?: boolean;
}) {
	const map = useArtwork(512, 512, face, ivory);
	const seconds = useRef<THREE.Group>(null);
	const minute = useRef<THREE.Mesh>(null);
	useFrame((_, delta) => {
		const tick = Math.min(delta, 0.06) * (accelerated ? 2.5 : 0.32);
		if (seconds.current) seconds.current.rotation.z -= tick;
		if (minute.current) minute.current.rotation.z -= tick / 60;
	});

	return (
		<group>
			<mesh rotation-x={Math.PI / 2}>
				<latheGeometry args={[caseProfile, 96]} />
				<meshPhysicalMaterial {...brushed} />
			</mesh>
			<DialMarks count={104} radius={0.975}>
				<boxGeometry args={[0.026, 0.034, 0.098]} />
				<meshStandardMaterial {...paleGold} />
			</DialMarks>
			<mesh position-z={0.156}>
				<torusGeometry args={[0.855, 0.029, 10, 96]} />
				<meshStandardMaterial {...enamel} />
			</mesh>
			<mesh position-z={0.146}>
				<torusGeometry args={[0.811, 0.022, 8, 96]} />
				<meshStandardMaterial {...paleGold} />
			</mesh>
			<mesh position-z={0.118}>
				<circleGeometry args={[0.818, 96]} />
				<meshBasicMaterial map={map} toneMapped={false} />
			</mesh>

			<mesh rotation-z={0.91} position-z={0.129} scale={[1.13, 0.78, 1]}>
				<shapeGeometry args={[hand]} />
				<meshBasicMaterial color={ivory ? '#10192d' : '#ffdb89'} />
			</mesh>
			<mesh ref={minute} rotation-z={-1.06} position-z={0.134}>
				<shapeGeometry args={[hand]} />
				<meshBasicMaterial color={ivory ? '#10192d' : '#ffdb89'} />
			</mesh>
			<group ref={seconds} position-z={0.14} rotation-z={-2.4}>
				<mesh position-y={0.253}>
					<boxGeometry args={[0.017, 0.955, 0.008]} />
					<meshBasicMaterial color="#ce1c32" />
				</mesh>
				<mesh position-y={-0.19}>
					<torusGeometry args={[0.038, 0.012, 6, 16]} />
					<meshBasicMaterial color="#ce1c32" />
				</mesh>
			</group>
			<mesh position-z={0.16}>
				<sphereGeometry args={[0.06, 16, 12]} />
				<meshStandardMaterial {...gold} />
			</mesh>
			<mesh position-z={0.15} scale-z={0.12}>
				<meshPhysicalMaterial
					color="#bbddff"
					roughness={0.09}
					transparent
					opacity={0.11}
					clearcoat={1}
					depthWrite={false}
				/>
				<sphereGeometry args={[0.806, 48, 20]} />
			</mesh>
		</group>
	);
}
