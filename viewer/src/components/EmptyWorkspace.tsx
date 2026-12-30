import { Filigree, LookingGlassIllustration, SuitRule } from '@alice/shared';
import { Button } from '@alice/shared/components/ui/button';
import { Plus } from 'lucide-react';
import type { AppMode } from '@/lib/store';

export function EmptyWorkspace({
	mode,
	onCreate,
}: {
	mode: AppMode;
	onCreate: () => void;
}) {
	const runs = mode === 'runs';
	return (
		<div className="h-full overflow-y-auto">
			<div className="alice-empty relative isolate flex min-h-full flex-col items-center justify-center overflow-hidden px-5 py-10 text-center">
				<Filigree className="left-5 top-5 hidden size-24 text-wonderland-gold/55 sm:block" />
				<Filigree className="right-5 top-5 hidden size-24 -scale-x-100 text-wonderland-gold/55 sm:block" />
				<div className="alice-board" aria-hidden="true" />
				<div className="relative size-[clamp(9rem,31dvh,18rem)] drop-shadow-[0_14px_15px_#14203b26] dark:drop-shadow-[0_0_36px_#1d96bb45]">
					<LookingGlassIllustration />
				</div>
				<h1 className="max-w-xl text-balance font-serif text-4xl font-semibold tracking-tight md:text-5xl">
					{runs ? 'Through the ' : 'Wonderland '}
					<em className="font-medium text-wonderland-teal">
						{runs ? 'Looking-Glass' : 'Archives'}
					</em>
				</h1>
				<p className="mt-4 max-w-sm text-balance leading-relaxed text-muted-foreground">
					{runs
						? 'Start a run to follow an agent through a world you composed.'
						: 'Create a world to define its premise, files, sites, and clock.'}
				</p>
				<Button
					variant="gilt"
					size="lg"
					className="mt-6 h-11 gap-2 px-5"
					onClick={onCreate}
				>
					<Plus className="size-4" />
					{runs ? 'New Run' : 'New World'}
				</Button>
				<div className="mt-10 w-full max-w-sm">
					<SuitRule />
				</div>
			</div>
		</div>
	);
}
