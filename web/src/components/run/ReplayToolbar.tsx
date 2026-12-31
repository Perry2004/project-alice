import type { TraceStory } from '@alice/shared';
import { Button, buttonVariants } from '@alice/shared/components/ui/button';
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from '@alice/shared/components/ui/popover';
import { ArrowLeft, Check, ChevronDown, Download, Home } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { type StaticRunPayload, traceRows } from '@/lib/traces.ts';

function RunPicker({ story, slug }: { story: TraceStory; slug: string }) {
	const [open, setOpen] = useState(false);
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger
				render={
					<Button variant="outline" size="sm" className="gap-1.5 text-xs" />
				}
			>
				Switch run <ChevronDown className="size-3.5" />
			</PopoverTrigger>
			<PopoverContent
				align="start"
				className="max-h-[min(24rem,60dvh)] w-[min(22rem,calc(100vw-2rem))] gap-1 overflow-y-auto p-1.5"
			>
				{traceRows(story).map(({ run, modelLabel, date, turns }) => (
					<Link
						key={run.slug}
						onClick={() => setOpen(false)}
						aria-current={run.slug === slug ? 'page' : undefined}
						to={`/run/${encodeURIComponent(run.slug)}`}
						className="flex items-center justify-between gap-2 rounded-md px-3 py-2 hover:bg-muted aria-current:bg-secondary"
					>
						<div className="min-w-0 space-y-1 font-mono text-xs wrap-anywhere">
							<div className="font-semibold text-wonderland-teal">
								{modelLabel}
							</div>
							<div className="text-muted-foreground">
								{date ?? run.runId} · {turns}
							</div>
						</div>
						{run.slug === slug && <Check className="size-4 shrink-0" />}
					</Link>
				))}
			</PopoverContent>
		</Popover>
	);
}

export function ReplayToolbar({
	payload,
	slug,
}: {
	payload: StaticRunPayload | null;
	slug: string;
}) {
	const story = payload?.story;
	return (
		<div className="border-b border-border/70 bg-card/60 backdrop-blur-sm">
			<div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-3 sm:gap-3 sm:px-6">
				<nav
					aria-label="Trace navigation"
					className="flex flex-wrap items-center gap-1 sm:gap-2"
				>
					<Link
						to="/traces"
						className={buttonVariants({
							variant: 'ghost',
							size: 'sm',
							className: 'gap-1.5 text-xs max-sm:px-1.5',
						})}
					>
						<ArrowLeft className="size-3.5" />
						<span className="max-sm:sr-only">Back to </span>Traces
					</Link>
					<Link
						to="/"
						className={buttonVariants({
							variant: 'ghost',
							size: 'sm',
							className: 'gap-1.5 text-xs max-sm:px-1.5',
						})}
					>
						<Home className="size-3.5" />
						<span className="max-sm:sr-only">Home</span>
					</Link>
					{story && story.runs.length > 1 && (
						<RunPicker story={story} slug={slug} />
					)}
				</nav>
				{payload && (
					<div className="flex flex-wrap items-center gap-1.5">
						{payload.downloads.map(({ filename, url }) => (
							<a
								key={filename}
								href={url}
								download={`${slug}-${filename}`}
								className={buttonVariants({
									variant: 'outline',
									size: 'xs',
									className: 'gap-1 font-mono text-[11px] max-sm:px-1.5',
								})}
							>
								<Download className="hidden size-3 sm:block" />
								{filename}
							</a>
						))}
					</div>
				)}
			</div>
		</div>
	);
}
