import { gold, Halo, profile } from '@/components/three/finishes.tsx';

const ivory = profile(
	[0, -0.55],
	[0.24, -0.55],
	[0.258, -0.53],
	[0.26, -0.485],
	[0.24, -0.47],
	[0.246, -0.44],
	[0.243, -0.41],
	[0.192, -0.37],
	[0.184, -0.33],
	[0.162, -0.31],
	[0.102, -0.22],
	[0.067, -0.085],
	[0.07, 0.038],
	[0.098, 0.105],
	[0.165, 0.113],
	[0.17, 0.14],
	[0.108, 0.157],
	[0.096, 0.19],
	[0.166, 0.348],
	[0.17, 0.38],
	[0.127, 0.395],
	[0.094, 0.435],
	[0, 0.44],
);

export function ChessKing() {
	return (
		<group>
			<Halo size={1.5} position={[0, -0.13, -0.27]} color="#02060d" shadow />
			<mesh>
				<latheGeometry args={[ivory, 36]} />
				<meshStandardMaterial
					color="#ffe9ba"
					metalness={0.12}
					roughness={0.33}
				/>
			</mesh>
			{[
				[0.245, -0.465],
				[0.153, 0.139],
				[0.16, 0.372],
			].map(([r, y]) => (
				<mesh key={y} position-y={y} rotation-x={Math.PI / 2}>
					<torusGeometry args={[r, 0.017, 7, 36]} />
					<meshStandardMaterial {...gold} />
				</mesh>
			))}
			<mesh position-y={0.513}>
				<boxGeometry args={[0.052, 0.21, 0.05]} />
				<meshStandardMaterial {...gold} />
			</mesh>
			<mesh position-y={0.543}>
				<boxGeometry args={[0.162, 0.052, 0.05]} />
				<meshStandardMaterial {...gold} />
			</mesh>
		</group>
	);
}
