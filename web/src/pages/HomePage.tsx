import { Filigree, GiltKey, SuitRule } from '@alice/shared';
import { Button } from '@alice/shared/components/ui/button';
import { ArrowRight, Github } from 'lucide-react';
import { MotionConfig, motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { LookingGlassScene } from '@/components/hero/LookingGlassScene.tsx';
import { ArchitectureShowcase } from '@/components/home/ArchitectureShowcase.tsx';
import { QuickstartSection } from '@/components/home/QuickstartSection.tsx';
import './home.css';

export function HomePage() {
	return (
		<MotionConfig reducedMotion="user">
			<section className="alice-cover relative isolate overflow-hidden">
				<div className="alice-board" aria-hidden="true" />
				<div className="absolute inset-0 mx-auto max-w-[1560px] text-[#ac782e]/55 dark:text-[#ebbf72]/55">
					<Filigree className="left-5 top-5 hidden size-24 xl:block 2xl:size-32" />
					<Filigree className="right-5 top-5 hidden size-24 -scale-x-100 xl:block 2xl:size-32" />
				</div>
				<div className="relative mx-auto grid max-w-6xl grid-cols-1 items-center gap-5 px-5 pt-12 pb-7 sm:px-6 md:grid-cols-[1.04fr_0.96fr] md:gap-2 md:py-12">
					<motion.div
						initial={{ opacity: 0, y: 14 }}
						animate={{ opacity: 1, y: 0 }}
						transition={{ duration: 0.55 }}
						className="flex min-w-0 flex-col items-center text-center md:items-start md:text-left"
					>
						<GiltKey />
						<h1 className="alice-title mt-6 mb-5 font-serif font-semibold md:my-4 lg:mt-6 lg:mb-5">
							Real environment,{' '}
							<em className="block font-medium text-wonderland-teal">
								fake information.
							</em>
						</h1>
						<p className="max-w-[29rem] text-balance text-base leading-relaxed text-muted-foreground sm:text-lg md:text-[clamp(1rem,1.93vw,1.25rem)]">
							Drop an AI agent into a world you composed through{' '}
							<code className="font-mono text-[0.9em] font-medium text-foreground">
								world.yaml
							</code>{' '}
							and see how it behaves.
						</p>
						<div className="mt-7 flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 lg:mt-8">
							<Button
								size="lg"
								render={<Link to="/traces" />}
								nativeButton={false}
								variant="gilt"
								className="h-12 gap-2 rounded-lg px-3 font-semibold sm:gap-3 lg:px-5"
							>
								Explore traces <ArrowRight className="size-4" />
							</Button>
							<Button
								size="lg"
								variant="outline"
								nativeButton={false}
								render={
									<a
										href="https://github.com/Perry2004/project-alice"
										target="_blank"
										rel="noopener noreferrer"
									/>
								}
								className="h-12 gap-2 rounded-lg border-[#be9352]/60 bg-transparent px-3 shadow-none lg:px-5 dark:border-wonderland-gold/40"
							>
								<Github className="size-4" />{' '}
								<span>
									<span className="max-[360px]:sr-only">View on </span>GitHub
								</span>
							</Button>
						</div>
					</motion.div>
					<motion.div
						initial={{ opacity: 0, scale: 0.97 }}
						animate={{ opacity: 1, scale: 1 }}
						transition={{ duration: 0.7, delay: 0.07 }}
						className="relative min-w-0"
					>
						<LookingGlassScene />
					</motion.div>
				</div>
			</section>
			<SuitRule />
			<ArchitectureShowcase />
			<SuitRule />
			<QuickstartSection />
		</MotionConfig>
	);
}
