import type { TracesManifest } from '@alice/shared';
import { Alert, AlertDescription } from '@alice/shared/components/ui/alert';
import { Badge } from '@alice/shared/components/ui/badge';
import { buttonVariants } from '@alice/shared/components/ui/button';
import { Card } from '@alice/shared/components/ui/card';
import { Separator } from '@alice/shared/components/ui/separator';
import { Skeleton } from '@alice/shared/components/ui/skeleton';
import { AlertCircle, ArrowRight, Cpu } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchTracesManifest, traceRows } from '@/lib/traces.ts';

export function TracesPage() {
	const [manifest, setManifest] = useState<TracesManifest | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [loading, setLoading] = useState(true);

	useEffect(() => {
		let cancelled = false;
		fetchTracesManifest()
			.then((data) => {
				if (!cancelled) {
					setManifest(data);
					setLoading(false);
				}
			})
			.catch((err) => {
				if (!cancelled) {
					setError(err instanceof Error ? err.message : String(err));
					setLoading(false);
				}
			});
		return () => {
			cancelled = true;
		};
	}, []);

	const rows = manifest?.stories.flatMap(traceRows) ?? [];

	return (
		<div className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6 sm:py-14">
			<h1 className="font-serif text-3xl font-semibold tracking-tight">
				Traces
			</h1>

			{loading && (
				<Card className="divide-y divide-border/70 p-2">
					<Skeleton className="m-3 h-16 rounded-lg" />
					<Skeleton className="m-3 h-16 rounded-lg" />
				</Card>
			)}

			{error && (
				<Alert variant="destructive">
					<AlertCircle className="size-4" />
					<AlertDescription>
						{error}. Run <code className="font-mono">pnpm web:export</code> with{' '}
						<code className="font-mono">--run &lt;run-id&gt;</code> to generate
						a local preview.
					</AlertDescription>
				</Alert>
			)}

			{!loading && !error && rows.length === 0 && (
				<p className="text-muted-foreground">No recorded runs yet.</p>
			)}
			{!loading && !error && rows.length > 0 && (
				<Card className="gap-0 overflow-hidden border-border/80 bg-card/85 py-0">
					{rows.map((row, idx) => (
						<Fragment key={row.run.slug}>
							{idx > 0 && <Separator />}
							<Link
								to={`/run/${encodeURIComponent(row.run.slug)}`}
								className="group flex flex-col gap-3 px-5 py-6 text-foreground no-underline transition-colors hover:bg-muted/40 sm:flex-row sm:items-center sm:justify-between"
							>
								<div className="min-w-0 space-y-2">
									<div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
										<span
											className="font-serif text-lg font-semibold tracking-tight transition-colors group-hover:text-wonderland-teal wrap-anywhere"
											title={row.world}
										>
											{row.title}
										</span>
										<Badge
											variant="secondary"
											className="h-auto max-w-full gap-1.5 whitespace-normal py-0.5 font-mono text-xs text-wonderland-teal wrap-anywhere"
										>
											<Cpu className="size-3 shrink-0" />
											{row.modelLabel}
										</Badge>
									</div>
									<div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs text-muted-foreground">
										<span>
											{row.turns} · {row.run.toolCallCount}{' '}
											{row.run.toolCallCount === 1 ? 'tool' : 'tools'} ·{' '}
											{row.run.worldPagesCount}{' '}
											{row.run.worldPagesCount === 1 ? 'page' : 'pages'}
										</span>
										{row.date && <span>{row.date}</span>}
									</div>
								</div>

								<span
									className={buttonVariants({
										variant: 'ghost',
										size: 'sm',
										className:
											'shrink-0 gap-1.5 self-start text-xs sm:self-center',
									})}
								>
									Replay
									<ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
								</span>
							</Link>
						</Fragment>
					))}
				</Card>
			)}
		</div>
	);
}
