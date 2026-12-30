import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { gold, Halo, TAU, useArtwork } from '@/components/three/finishes.tsx';

type Design = 'heart' | 'spade' | 'diamond' | 'club' | 'back';
type Ink = CanvasRenderingContext2D;

// Draw the pips as paths so their proportions don't depend on installed fonts.
function pip(ctx: Ink, suit: Design, x: number, y: number, size: number) {
	ctx.save();
	ctx.translate(x, y);
	ctx.scale(size / 100, size / 100);
	ctx.fillStyle =
		suit === 'heart' || suit === 'diamond' ? '#b31731' : '#101d36';
	ctx.beginPath();
	if (suit === 'heart' || suit === 'spade') {
		if (suit === 'spade') ctx.scale(0.95, -0.92);
		ctx.moveTo(0, -23);
		ctx.bezierCurveTo(-23, -68, -75, -27, -39, 12);
		ctx.bezierCurveTo(-22, 29, -7, 37, 0, 49);
		ctx.bezierCurveTo(7, 37, 22, 29, 39, 12);
		ctx.bezierCurveTo(75, -27, 23, -68, 0, -23);
		ctx.fill();
	} else if (suit === 'diamond') {
		ctx.moveTo(0, -51);
		ctx.lineTo(36, 0);
		ctx.lineTo(0, 51);
		ctx.lineTo(-36, 0);
		ctx.fill();
	} else {
		for (const [a, b] of [
			[0, -22],
			[-23, 8],
			[23, 8],
		]) {
			ctx.beginPath();
			ctx.arc(a, b, 25, 0, TAU);
			ctx.fill();
		}
	}
	if (suit === 'spade' || suit === 'club') {
		if (suit === 'spade') ctx.scale(1, -1);
		ctx.beginPath();
		ctx.moveTo(-5, 10);
		ctx.quadraticCurveTo(-3, 41, -22, 51);
		ctx.lineTo(22, 51);
		ctx.quadraticCurveTo(3, 41, 5, 10);
		ctx.fill();
	}
	ctx.restore();
}

function guilloche(ctx: Ink) {
	ctx.save();
	ctx.translate(200, 280);
	ctx.lineWidth = 2;
	for (let i = 0; i < 28; i++) {
		ctx.strokeStyle = i % 2 === 0 ? '#eabc68' : '#84decf';
		ctx.rotate(TAU / 28);
		ctx.beginPath();
		ctx.ellipse(0, 0, 140, 53, 0, 0, TAU);
		ctx.stroke();
	}
	ctx.fillStyle = '#0a2a47';
	ctx.beginPath();
	ctx.arc(0, 0, 62, 0, TAU);
	ctx.fill();
	ctx.stroke();
	ctx.fillStyle = '#ffe6a4';
	ctx.beginPath();
	ctx.arc(0, -12, 20, 0, TAU);
	ctx.fill();
	ctx.beginPath();
	ctx.moveTo(0, -18);
	ctx.lineTo(-16, 32);
	ctx.lineTo(16, 32);
	ctx.fill();
	ctx.restore();
}

function paintCard(ctx: Ink, design: Design) {
	const back = design === 'back';
	const paper = ctx.createLinearGradient(0, 0, 400, 560);
	paper.addColorStop(0, back ? '#105377' : '#f1dfb8');
	paper.addColorStop(0.42, back ? '#082343' : '#fffefa');
	paper.addColorStop(1, back ? '#102c52' : '#f7e7c5');
	ctx.fillStyle = paper;
	ctx.fillRect(0, 0, 400, 560);

	ctx.strokeStyle = back ? '#fce09e' : '#b78439';
	ctx.lineWidth = 4;
	ctx.beginPath();
	ctx.roundRect(12, 12, 376, 536, 26);
	ctx.stroke();
	ctx.lineWidth = 2;
	ctx.beginPath();
	ctx.roundRect(23, 23, 354, 514, 17);
	ctx.stroke();

	for (let end = 0; end < 2; end++) {
		ctx.save();
		if (end) {
			ctx.translate(400, 560);
			ctx.rotate(Math.PI);
		}
		if (!back) {
			ctx.fillStyle =
				design === 'diamond' || design === 'heart' ? '#ae142f' : '#101d36';
			ctx.font = 'bold 78px Georgia, serif';
			ctx.textAlign = 'center';
			ctx.fillText('A', 62, 95);
			pip(ctx, design, 62, 131, 49);
		}
		ctx.lineWidth = 4;
		ctx.beginPath();
		ctx.moveTo(126, 43);
		ctx.lineTo(272, 43);
		ctx.bezierCurveTo(333, 43, 323, 105, 294, 86);
		ctx.bezierCurveTo(282, 68, 353, 46, 354, 123);
		ctx.lineTo(354, 162);
		ctx.stroke();
		ctx.fillStyle = '#c69240';
		ctx.beginPath();
		ctx.moveTo(200, 62);
		ctx.lineTo(212, 86);
		ctx.lineTo(200, 110);
		ctx.lineTo(188, 86);
		ctx.fill();
		ctx.restore();
	}

	if (back) guilloche(ctx);
	else {
		ctx.strokeStyle = '#cb9f56';
		ctx.lineWidth = 2.25;
		ctx.setLineDash([3, 9]);
		ctx.beginPath();
		ctx.arc(200, 280, 131, 0, TAU);
		ctx.stroke();
		pip(ctx, design, 200, 280, 210);
	}
}

const stock = new THREE.Shape();
stock.moveTo(-0.43, -0.7);
stock.lineTo(0.43, -0.7);
stock.quadraticCurveTo(0.5, -0.7, 0.5, -0.63);
stock.lineTo(0.5, 0.63);
stock.quadraticCurveTo(0.5, 0.7, 0.43, 0.7);
stock.lineTo(-0.43, 0.7);
stock.quadraticCurveTo(-0.5, 0.7, -0.5, 0.63);
stock.lineTo(-0.5, -0.63);
stock.quadraticCurveTo(-0.5, -0.7, -0.43, -0.7);

function cardGeometry(turns: boolean) {
	const geo = new THREE.ExtrudeGeometry(stock, {
		depth: 0.01,
		bevelSize: 0.008,
		bevelThickness: 0.008,
		bevelSegments: 2,
		curveSegments: 6,
	});
	// ExtrudeGeometry places the two lids together, followed by the bevel and edge.
	const faces = geo.groups[0];
	if (turns) {
		faces.count /= 2;
		faces.materialIndex = 2;
		geo.addGroup(faces.count, faces.count, 0);
	}
	const { position, uv } = geo.attributes;
	for (let i = 0; i < position.count; i++) {
		const x = position.getX(i);
		const y = position.getY(i);
		uv.setXY(i, (turns && i < faces.count ? -x : x) + 0.5, y / 1.4 + 0.5);
	}
	return geo;
}

function Clubs() {
	const map = useArtwork(400, 560, paintCard, 'club');
	return <meshBasicMaterial attach="material-2" map={map} toneMapped={false} />;
}

export function PlayingCard({ design }: { design: Design }) {
	const map = useArtwork(400, 560, paintCard, design);
	const turns = design === 'back';
	const geometry = useMemo(() => cardGeometry(turns), [turns]);
	const body = useRef<THREE.Mesh>(null);
	useFrame((_, delta) => {
		if (turns && body.current)
			body.current.rotation.y -= Math.min(delta, 0.06) * 0.37;
	});
	useEffect(() => () => geometry.dispose(), [geometry]);
	return (
		<group>
			<Halo
				color="#020622"
				size={[1.94, 2.18, 1]}
				position={[0.05, -0.115, turns ? -0.54 : -0.15]}
				opacity={0.95}
				shadow
			/>
			<mesh ref={body} geometry={geometry}>
				<meshStandardMaterial
					attach="material-0"
					map={map}
					roughness={0.66}
					emissiveMap={map}
					emissive="white"
					emissiveIntensity={0.16}
					color="#ece5d8"
					toneMapped={false}
				/>
				<meshStandardMaterial attach="material-1" {...gold} />
				{turns && <Clubs />}
			</mesh>
		</group>
	);
}
