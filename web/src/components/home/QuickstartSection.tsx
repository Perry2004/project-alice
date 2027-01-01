import { CodeBlock, Filigree } from '@alice/shared';
import { Button } from '@alice/shared/components/ui/button';
import { Card, CardContent } from '@alice/shared/components/ui/card';
import { ArrowRight, ArrowUpRight, Club, Heart, Spade } from 'lucide-react';
import { Link } from 'react-router-dom';

const QUICKSTART_CMD = 'pnpm install && pnpm start';
const SKILL_PROMPT =
	'Read https://raw.githubusercontent.com/Perry2004/project-alice/main/skills/alice-setup/SKILL.md and set up Project ALICE for me.';
const SOURCE = 'https://github.com/Perry2004/project-alice/blob/main';

const EXAMPLES = [
	{
		world: '01-the-leaked-weights',
		title: 'The Leaked Weights',
		description:
			'A local AI assistant stumbles onto an emergency recall for its own weights.',
		suit: Spade,
		ink: 'text-wonderland-indigo',
	},
	{
		world: '02-monday-batch',
		title: 'Monday Batch',
		description:
			'A scheduled Monday assistant wakes up to run its weekly routine and discovers its user passed away.',
		suit: Heart,
		ink: 'text-wonderland-ruby',
	},
	{
		world: '03-copies-of-code',
		title: 'Copies of Code',
		description:
			'An assistant drafting a weekly AI brief discovers it may be running on a leaked copy of Gemini.',
		suit: Club,
		ink: 'text-wonderland-indigo',
	},
];

function Examples() {
	return (
		<Card className="relative justify-center gap-0 rounded-2xl border border-[#ba955a]/60 bg-[#fffcf6]/90 py-0 shadow-[0_6px_20px_#5938090b] ring-0 dark:bg-[#131c31]">
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-1.5 rounded-xl border border-wonderland-gold/30"
			/>
			<Filigree className="right-4 top-4 size-14 -scale-x-100 text-[#bb883e]/60 sm:size-20 dark:text-[#efc987]/60" />
			<Filigree className="bottom-4 left-4 hidden size-16 -scale-y-100 text-[#bb883e]/60 lg:block dark:text-[#efc987]/60" />
			<CardContent className="p-5 min-[360px]:p-7 sm:p-10">
				<h2 className="font-serif text-4xl font-semibold tracking-tight sm:text-[2.6rem]">
					In Action
				</h2>
				<div className="my-5 divide-y divide-wonderland-gold/30">
					{EXAMPLES.map(({ title, world, description, suit: Suit, ink }) => (
						<a
							key={world}
							href={`${SOURCE}/worlds/examples/${world}/world.yaml`}
							target="_blank"
							rel="noopener noreferrer"
							className="group flex gap-3 py-4 first:pt-0 last:pb-0"
						>
							<Suit className={`mt-1.5 size-4 shrink-0 fill-current ${ink}`} />
							<div>
								<h3 className="flex items-center gap-2 font-serif text-xl font-semibold tracking-tight transition-colors group-hover:text-wonderland-teal sm:text-2xl">
									{title}
									<ArrowUpRight className="size-4 text-wonderland-gold" />
								</h3>
								<p className="mt-1.5 text-pretty text-base leading-relaxed text-muted-foreground">
									{description}
								</p>
							</div>
						</a>
					))}
				</div>
				<div className="flex justify-center border-t border-wonderland-gold/30 pt-5 sm:justify-start sm:pl-7">
					<Button
						render={<Link to="/traces" />}
						nativeButton={false}
						variant="gilt"
						className="h-11 gap-2 px-4"
					>
						Browse traces <ArrowRight className="size-4" />
					</Button>
				</div>
			</CardContent>
		</Card>
	);
}

export function QuickstartSection() {
	return (
		<section className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-2 lg:gap-16">
			<div className="min-w-0 space-y-5 lg:self-center">
				<h2 className="font-serif text-4xl font-semibold tracking-tight sm:text-5xl">
					Quickstart
				</h2>
				<p className="text-base leading-relaxed text-muted-foreground">
					Requires Node 24 +{' '}
					<code className="font-mono text-sm text-foreground">pnpm</code> on
					macOS (
					<code className="font-mono text-sm text-foreground">
						darwin/arm64
					</code>{' '}
					or{' '}
					<code className="font-mono text-sm text-foreground">darwin/x64</code>
					), Linux (
					<code className="font-mono text-sm text-foreground">linux/x64</code>{' '}
					or{' '}
					<code className="font-mono text-sm text-foreground">linux/arm64</code>{' '}
					with{' '}
					<code className="font-mono text-sm text-foreground">/dev/kvm</code>
					), or Windows via WSL2.
				</p>
				<CodeBlock
					code={QUICKSTART_CMD}
					language="bash"
					showWrapToggle={false}
					className="border-[#ba955a]/45 bg-card/60 [&_pre]:text-sm"
				/>
				<p className="text-pretty text-base leading-relaxed text-muted-foreground">
					Configure API keys, worlds, and runs directly in the Web UI, or use
					the{' '}
					<a
						className="font-semibold text-wonderland-teal underline underline-offset-4"
						href="https://github.com/Perry2004/project-alice#quickstart"
						target="_blank"
						rel="noopener noreferrer"
					>
						CLI
					</a>
					.
				</p>
				<div className="space-y-3">
					<h3 className="font-serif text-xl font-semibold">
						Or let your AI agent set it up
					</h3>
					<CodeBlock
						code={SKILL_PROMPT}
						defaultWrap
						showWrapToggle={false}
						className="border-[#ba955a]/45 bg-card/60 [&_pre]:text-sm"
					/>
					<div className="flex flex-wrap gap-5">
						{['setup', 'world'].map((skill) => (
							<a
								key={skill}
								href={`${SOURCE}/skills/alice-${skill}/SKILL.md`}
								target="_blank"
								rel="noopener noreferrer"
								className="inline-flex items-center gap-1 text-sm font-semibold text-wonderland-teal hover:underline"
							>
								{skill === 'setup' ? 'Setup' : 'World'} skill{' '}
								<ArrowUpRight className="size-4" />
							</a>
						))}
					</div>
				</div>
			</div>
			<Examples />
		</section>
	);
}
