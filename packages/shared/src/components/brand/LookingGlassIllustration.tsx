import { Heart, Spade } from 'lucide-react';
import { useId } from 'react';

export function LookingGlassIllustration() {
	const id = useId();
	return (
		<svg
			viewBox="0 0 400 400"
			className="absolute inset-0 size-full"
			aria-hidden="true"
		>
			<defs>
				<radialGradient id={`aperture-${id}`} cx="50%" cy="50%">
					<stop stopColor="#b8fff6" />
					<stop offset=".18" stopColor="#099fca" />
					<stop offset=".38" stopColor="#1c547e" />
					<stop offset=".85" stopColor="#0c172d" />
				</radialGradient>
				<linearGradient id={`brass-${id}`} x1="0%" x2="100%" y1="10%" y2="90%">
					<stop stopColor="#ae762e" />
					<stop offset=".3" stopColor="#ffd995" />
					<stop offset=".56" stopColor="#996025" />
					<stop offset=".82" stopColor="#f1c16a" />
					<stop offset="1" stopColor="#996025" />
				</linearGradient>
			</defs>
			<circle
				cx="200"
				cy="200"
				r="152"
				fill={`url(#aperture-${id})`}
				stroke={`url(#brass-${id})`}
				strokeWidth="7"
			/>
			<g fill="none" stroke="#f2c780">
				<circle
					cx="200"
					cy="200"
					r="145"
					strokeDasharray="1 6"
					strokeWidth="6"
				/>
				<circle cx="200" cy="200" r="136" strokeWidth="3" />
				{Array.from({ length: 12 }, (_, i) => i * 30).map((angle) => (
					<path
						key={angle}
						d="M200 64C76 118 110 291 224 237Q260 215 231 190"
						transform={`rotate(${angle} 200 200)`}
						opacity=".73"
						strokeWidth="1.6"
					/>
				))}
			</g>
			<circle
				cx="200"
				cy="200"
				r="42"
				fill="#0a91ad"
				stroke={`url(#brass-${id})`}
				strokeWidth="4"
			/>
			<path d="M195 200A10 10 0 1 1 205 200L209 218H191Z" fill="#eefefe" />
			{[true, false].map((red) => {
				const Suit = red ? Heart : Spade;
				return (
					<g
						key={String(red)}
						transform={
							red
								? 'translate(71 103) rotate(-29)'
								: 'translate(327 282) rotate(25)'
						}
					>
						<rect
							x="-32"
							y="-46"
							width={64}
							height={92}
							rx="5"
							fill="#fffaee"
							stroke="#b3823f"
							strokeWidth="2"
						/>
						<rect
							x="-28"
							y="-42"
							width={56}
							height={84}
							rx="3"
							fill="none"
							stroke="#d29e59"
						/>
						{[-1, 0, 1].map((i) => (
							<Suit
								key={i}
								x={i * 20 - (i ? 5 : 16)}
								y={i * 33 - (i ? 5 : 16)}
								width={i ? 10 : 32}
								height={i ? 10 : 32}
								fill={red ? '#b22a41' : '#142039'}
								stroke="none"
							/>
						))}
					</g>
				);
			})}
			<g
				transform="translate(307 94) rotate(42)"
				stroke={`url(#brass-${id})`}
				strokeWidth="8"
				fill="none"
			>
				<path d="M0 -18V69H22V59M0 47H13" />
				<path d="M11 -28C20 -53 -20 -53 -11 -28C-36 -37 -36 3 -11 -6C-20 19 20 19 11 -6C36 3 36 -37 11 -28Z" />
				<circle cy="-17" r="9" fill="#198a97" />
			</g>
			<g transform="translate(106 291) rotate(-20)">
				<circle
					cy="-58"
					r="10"
					stroke={`url(#brass-${id})`}
					strokeWidth="5"
					fill="none"
				/>
				<circle
					r="46"
					stroke={`url(#brass-${id})`}
					strokeWidth="8"
					fill="#fff3d6"
				/>
				<circle
					r="35"
					stroke="#15233d"
					strokeDasharray="2 16.326"
					strokeWidth="7"
					fill="none"
				/>
				<path
					d="M-21 -13L0 0L20 -22"
					stroke="#18243a"
					strokeWidth="4"
					fill="none"
				/>
				<path d="M0 0L24 10" stroke="#a92942" strokeWidth="2" />
			</g>
		</svg>
	);
}
