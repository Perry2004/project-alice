import * as THREE from 'three';
import {
	brushed,
	enamel,
	Halo,
	paleGold,
	profile,
	TAU,
} from '@/components/three/finishes.tsx';

const bow = new THREE.Shape();
bow.moveTo(0.19, 0.19);
bow.bezierCurveTo(0.36, 0.59, -0.36, 0.59, -0.19, 0.19);
bow.bezierCurveTo(-0.59, 0.36, -0.59, -0.36, -0.19, -0.19);
bow.bezierCurveTo(-0.36, -0.59, 0.36, -0.59, 0.19, -0.19);
bow.bezierCurveTo(0.59, -0.36, 0.59, 0.36, 0.19, 0.19);
for (let i = 0; i < 4; i++) {
	const angle = (TAU * i) / 4;
	const pt = (x: number, y: number): [number, number] => [
		x * Math.cos(angle) - y * Math.sin(angle),
		x * Math.sin(angle) + y * Math.cos(angle),
	];
	const hole = new THREE.Path();
	hole.moveTo(...pt(0, 0.104));
	hole.bezierCurveTo(...pt(-0.26, 0.278), ...pt(-0.094, 0.42), ...pt(0, 0.389));
	hole.bezierCurveTo(...pt(0.094, 0.42), ...pt(0.26, 0.278), ...pt(0, 0.104));
	bow.holes.push(hole);
}

function emboss(shape: THREE.Path, scale: number) {
	return new THREE.CatmullRomCurve3(
		shape
			.getPoints(20)
			.slice(0, -1)
			.map((p) => new THREE.Vector3(p.x * scale, p.y * scale, 0.066)),
		true,
	);
}
const outline = emboss(bow, 0.965);

const stem = profile(
	[0, -1.12],
	[0.058, -1.12],
	[0.069, -1.09],
	[0.069, -1.04],
	[0.058, -1.025],
	[0.061, -0.67],
	[0.087, -0.66],
	[0.087, -0.625],
	[0.066, -0.6],
	[0.061, -0.17],
	[0.077, -0.12],
	[0.111, -0.09],
	[0.112, -0.046],
	[0.098, -0.03],
	[0.077, 0.012],
	[0.074, 0.069],
	[0.111, 0.111],
	[0.13, 0.148],
	[0.127, 0.184],
	[0.068, 0.204],
	[0, 0.21],
);
const wards = new THREE.Shape();
wards.moveTo(0.02, -1.005);
for (const [x, y] of [
	[0.32, -1.005],
	[0.32, -0.938],
	[0.24, -0.938],
	[0.24, -0.87],
	[0.35, -0.87],
	[0.35, -0.726],
	[0.259, -0.726],
	[0.259, -0.802],
	[0.19, -0.802],
	[0.19, -0.726],
	[0.02, -0.726],
])
	wards.lineTo(x, y);
wards.closePath();
const lock = new THREE.Path();
lock.moveTo(0.077, -0.935);
lock.lineTo(0.077, -0.828);
lock.lineTo(0.159, -0.828);
lock.lineTo(0.159, -0.935);
lock.closePath();
wards.holes.push(lock);
const bevel = {
	depth: 0.073,
	bevelSize: 0.018,
	bevelThickness: 0.03,
	bevelSegments: 4,
	curveSegments: 18,
};

export function BrassKey() {
	return (
		<group>
			<Halo color="#1c0d05" position={[0.03, 0.51, -0.21]} size={1.67} shadow />
			<mesh>
				<latheGeometry args={[stem, 36]} />
				<meshPhysicalMaterial {...brushed} />
			</mesh>
			{[-0.56, -0.19, 0.07].map((y) => (
				<mesh key={y} position-y={y} rotation-x={Math.PI / 2}>
					<torusGeometry args={[y > 0 ? 0.08 : 0.064, 0.014, 8, 24]} />
					<meshStandardMaterial {...enamel} />
				</mesh>
			))}
			<mesh position-z={-0.036}>
				<extrudeGeometry args={[wards, bevel]} />
				<meshPhysicalMaterial {...brushed} />
			</mesh>
			<group position-y={0.61}>
				<mesh position-z={-0.036}>
					<extrudeGeometry args={[bow, bevel]} />
					<meshPhysicalMaterial {...brushed} />
				</mesh>
				<mesh>
					<tubeGeometry args={[outline, 96, 0.011, 6, true]} />
					<meshStandardMaterial {...paleGold} />
				</mesh>
				<mesh position-z={0.063}>
					<torusGeometry args={[0.119, 0.029, 10, 36]} />
					<meshStandardMaterial {...paleGold} />
				</mesh>
				<mesh position-z={0.073} scale-z={0.67}>
					<icosahedronGeometry args={[0.114, 0]} />
					<meshPhysicalMaterial
						color="#007579"
						emissive="#00595a"
						roughness={0.12}
						clearcoat={1}
					/>
				</mesh>
				{[-1, 1].flatMap((x) =>
					[-1, 1].map((y) => (
						<mesh key={x * 2 + y} position={[0.168 * x, 0.168 * y, 0.056]}>
							<sphereGeometry args={[0.036, 10, 8]} />
							<meshStandardMaterial {...paleGold} />
						</mesh>
					)),
				)}
			</group>
		</group>
	);
}
