import { Club, Diamond, Heart, Spade } from 'lucide-react';

function LookingGlassMark() {
	return (
		<svg
			viewBox="0 0 40 40"
			className="size-8 shrink-0 transition-transform duration-500 group-hover:-rotate-12 motion-reduce:transition-none"
			aria-hidden="true"
		>
			<circle
				cx="20"
				cy="20"
				r="18.5"
				fill="#15233d"
				stroke="#b4843c"
				strokeWidth="1.5"
			/>
			<circle
				cx="20"
				cy="20"
				r="15.3"
				fill="none"
				stroke="#f7d999"
				strokeWidth="2"
				strokeDasharray="1 3"
			/>
			<circle cx="20" cy="20" r="12.6" fill="#125969" stroke="#b4843c" />
			<path
				d="M17.6 20.8A4.9 4.9 0 1 1 22.4 20.8L24.1 28H15.9Z"
				fill="#ffeaaf"
			/>
		</svg>
	);
}

export function ProjectWordmark() {
	return (
		<span className="group inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-serif text-base font-semibold tracking-tight text-foreground sm:gap-2.5 sm:text-xl">
			<LookingGlassMark />
			Project ALICE
		</span>
	);
}

export function GiltKey() {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 148 36"
			className="h-9 w-auto text-[#aa7529] dark:text-wonderland-gold"
		>
			<g
				fill="none"
				stroke="currentColor"
				strokeWidth="1.65"
				strokeLinecap="round"
				strokeLinejoin="round"
			>
				<path d="M23 12C29 -1 7 -1 13 12C-1 6 -1 30 13 24C7 37 29 37 23 24C37 30 37 6 23 12Z" />
				<path d="M13 12L23 24M13 24L23 12M34 18H132M38 15V21M42 16V20M113 18V26H118V22H122V26H127V18" />
				<circle cx="18" cy="18" r="3.2" fill="var(--background)" />
				<path
					d="M138 18L142 15L146 18L142 21Z"
					fill="currentColor"
					stroke="none"
				/>
			</g>
		</svg>
	);
}

export function SuitRule() {
	return (
		<div
			aria-hidden="true"
			className="mx-auto flex max-w-6xl items-center justify-center gap-5 px-5 sm:gap-7"
		>
			<span className="alice-rule" />
			<div className="flex items-center gap-3.5 text-wonderland-indigo">
				<Spade className="size-4 fill-current" />
				<Heart className="size-4 fill-current text-wonderland-ruby" />
				<Diamond className="size-4 fill-current text-wonderland-ruby" />
				<Club className="size-4 fill-current" />
			</div>
			<span className="alice-rule rotate-180" />
		</div>
	);
}

export function Filigree({ className }: { className: string }) {
	return (
		<svg
			aria-hidden="true"
			viewBox="0 0 132 132"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.3"
			strokeLinecap="round"
			className={`pointer-events-none absolute ${className}`}
		>
			{['scale(1)', 'matrix(0 1 1 0 0 0)'].map((transform) => (
				<g key={transform} transform={transform}>
					<path d="M6 6H111M6 13C20 13 26 22 45 22C69 22 64 2 52 13C47 18 56 21 56 16M33 20C51 26 65 29 79 16C88 9 95 11 100 13" />
					<path d="M15 14C34 14 30 35 51 36C62 37 57 28 53 31M21 20C28 20 48 31 37 41" />
					<path
						fill="currentColor"
						stroke="none"
						d="M29 12C40 8 42 17 48 15C42 22 32 17 29 12ZM60 24C69 19 77 26 83 21C79 28 70 33 60 24ZM20 19C24 6 12 5 3 3C6 11 10 21 20 19ZM76 15Q70 3 66 17Q71 14 76 15ZM97 13Q105 10 111 15Q105 16 97 13Z"
					/>
					<path d="M32 32C23 50 61 66 48 44C43 38 38 46 43 48" />
					<path
						fill="currentColor"
						stroke="none"
						d="M115 6L121 3L130 6L121 9Z"
					/>
					<circle cx="90" cy="22" r="1.6" fill="currentColor" />
				</g>
			))}
			<path
				d="M17 17Q25 28 32 32M59 48Q60 59 70 60Q60 61 59 72Q58 61 48 60Q58 59 59 48Z"
				fill="currentColor"
			/>
		</svg>
	);
}

// Only decorate the margins when the reading column has room on both sides.
export function PageCorners() {
	return (
		<div
			aria-hidden="true"
			className="@container pointer-events-none absolute inset-x-0 top-0 z-30 mx-auto max-w-[86rem] text-wonderland-gold/45"
		>
			<Filigree className="left-5 top-5 hidden size-16 @[64rem]:block @[70rem]:size-24" />
			<Filigree className="right-5 top-5 hidden size-16 -scale-x-100 @[64rem]:block @[70rem]:size-24" />
		</div>
	);
}
