import { CodeBlock } from '@alice/shared';
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from '@alice/shared/components/ui/tabs';
import { Clock, Cpu, Eye, Globe, Network } from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import type { TrafficStageId } from './TrafficFlowCanvas.tsx';
import { TrafficFlowScene } from './TrafficFlowScene.tsx';

const STAGES = [
	{
		id: 'microvm',
		name: 'Real microVM',
		icon: Cpu,
		title: 'An isolated Linux guest',
		description:
			'The agent runs real bash and tools. Each run gets its own qcow2 disk overlay, so files persist when you resume.',
		example: 'sha256sum /home/k_valen/manifest.json',
	},
	{
		id: 'gateway',
		name: 'Host Gateway',
		icon: Network,
		title: 'DNS, TLS, and web traffic',
		description:
			'The gateway resolves local domains and intercepts HTTP and HTTPS. It can send a request to the world renderer, pass it through to the real site, or block it.',
		example: 'curl -s https://helios-response.org/bulletins/904',
	},
	{
		id: 'state',
		name: 'Composed World',
		icon: Globe,
		title: 'Pages and APIs on demand',
		description:
			'Define the premise, domains, seed files, and clock in world.yaml. An LLM generates or augments pages on the fly. The world state store keeps changes consistent across requests.',
		example: 'pnpm enchant --world <name>',
	},
	{
		id: 'clock',
		name: 'World Control',
		icon: Clock,
		title: 'Pause, resume, and jump forward',
		description:
			'Pause the guest clock during generation. Resume a run at the same moment or jump forward in time with the --time option.',
		example: 'pnpm prompt --resume <id> --time +2h --prompt "..."',
	},
	{
		id: 'observability',
		name: 'Full Observability',
		icon: Eye,
		title: 'Thoughts, tool calls, and replies',
		description:
			'Inspect every thought, tool call, and rendered world page live in the local Web UI. The trace viewer pairs the session timeline with intercepted pages and continuity records.',
		example: 'session.jsonl · world.json',
	},
] as const;

export function ArchitectureShowcase() {
	const [activeId, setActiveId] = useState<TrafficStageId>('microvm');

	return (
		<section className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-16">
			<div className="mx-auto mb-8 max-w-2xl text-balance text-center">
				<h2 className="font-serif text-4xl font-semibold tracking-tight sm:text-[2.5rem] lg:text-5xl">
					Architecture
				</h2>
				<p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
					An AI agent runs in a real Linux microVM. Project ALICE intercepts
					DNS, TLS, and web traffic and generates pages on the fly from{' '}
					<code className="font-mono text-[0.9em] text-foreground">
						world.yaml
					</code>
					.
				</p>
			</div>

			<TrafficFlowScene activeStage={activeId} onSelectStage={setActiveId} />

			<Tabs
				value={activeId}
				onValueChange={setActiveId}
				className="mt-7 gap-6 sm:mt-9"
			>
				<TabsList
					variant="line"
					aria-label="Architecture"
					className="h-auto w-full flex-wrap gap-2 border-b border-wonderland-gold/30 pb-3 md:flex-nowrap md:justify-between md:gap-1 md:pb-1"
				>
					{STAGES.map((stage) => {
						const Icon = stage.icon;
						return (
							<TabsTrigger
								key={stage.id}
								value={stage.id}
								onMouseEnter={() => setActiveId(stage.id)}
								className="h-auto flex-none gap-2 rounded-none px-2 py-2 font-serif text-base max-[375px]:px-1 max-[375px]:text-[15px] data-active:border-transparent data-active:shadow-none text-muted-foreground data-active:text-[#086463] after:bg-wonderland-gold dark:data-active:text-wonderland-teal md:px-1 md:text-[clamp(0.9375rem,1.7vw,1.125rem)] lg:px-2"
							>
								<Icon
									className="size-4 max-[375px]:hidden sm:max-[890px]:hidden"
									strokeWidth={1.8}
								/>
								{stage.name}
							</TabsTrigger>
						);
					})}
				</TabsList>
				{STAGES.map((stage) => (
					<TabsContent key={stage.id} value={stage.id}>
						<motion.div
							initial={{ opacity: 0, y: 5 }}
							animate={{ opacity: 1, y: 0 }}
							transition={{ duration: 0.22 }}
							className="grid min-w-0 items-center gap-5 px-2 md:min-h-36 md:grid-cols-2 md:gap-12"
						>
							<div>
								<h3 className="font-serif text-2xl font-semibold tracking-tight">
									{stage.title}
								</h3>
								<p className="mt-2 text-base leading-relaxed text-muted-foreground">
									{stage.description}
								</p>
							</div>
							<CodeBlock
								code={stage.example}
								language={stage.id === 'observability' ? 'plaintext' : 'bash'}
								showWrapToggle={false}
								defaultWrap
								className="min-w-0 border-[#ba955a]/45 bg-card/60 [&_pre]:text-sm"
							/>
						</motion.div>
					</TabsContent>
				))}
			</Tabs>
		</section>
	);
}
