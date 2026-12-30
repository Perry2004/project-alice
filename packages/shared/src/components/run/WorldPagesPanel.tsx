import { Activity, GitBranch, Globe } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { RenderedWorldPage, RunTrace } from '../../lib/types.ts';
import { PageBrowser } from '../preview/PageBrowser.tsx';
import { Alert, AlertDescription } from '../ui/alert.tsx';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from '../ui/dialog.tsx';

export function WorldPagesPanel({
	pages,
	trace,
	selectedUrl: controlledUrl,
	onSelectUrl,
}: {
	pages: RenderedWorldPage[];
	trace: RunTrace;
	selectedUrl?: string;
	onSelectUrl?: (url: string) => void;
}) {
	const [internalUrl, setInternalUrl] = useState<string>(pages[0]?.url ?? '');
	const selectedUrl = controlledUrl ?? internalUrl;
	const setSelectedUrl = onSelectUrl ?? setInternalUrl;
	const [decisionsOpen, setDecisionsOpen] = useState(false);
	const [mutationsOpen, setMutationsOpen] = useState(false);

	useEffect(() => {
		if (!pages.some((p) => p.url === selectedUrl)) {
			setSelectedUrl(pages[0]?.url ?? '');
		}
	}, [pages, selectedUrl, setSelectedUrl]);

	const ws = trace.worldState;

	if (!ws) {
		return (
			<Alert>
				<Globe className="size-4" />
				<AlertDescription>
					No paired <code className="font-mono">.world.json</code> state found
					for this run.
				</AlertDescription>
			</Alert>
		);
	}

	return (
		<div className="space-y-4">
			{(ws.decisions.length > 0 || ws.events.length > 0) && (
				<div className="flex flex-wrap items-center gap-2">
					{ws.decisions.length > 0 && (
						<Button
							size="sm"
							variant="outline"
							onClick={() => setDecisionsOpen(true)}
						>
							<GitBranch className="size-3.5 text-muted-foreground" />
							Routing Decisions
							<Badge variant="secondary" className="font-mono">
								{ws.decisions.length}
							</Badge>
						</Button>
					)}
					{ws.events.length > 0 && (
						<Button
							size="sm"
							variant="outline"
							onClick={() => setMutationsOpen(true)}
						>
							<Activity className="size-3.5 text-muted-foreground" />
							Mutations
							<Badge variant="secondary" className="font-mono">
								{ws.events.length}
							</Badge>
						</Button>
					)}
				</div>
			)}

			<PageBrowser
				pages={pages}
				selectedUrl={selectedUrl}
				onSelectUrl={setSelectedUrl}
				coldRenders={ws.coldRenders}
			/>

			<Dialog open={decisionsOpen} onOpenChange={setDecisionsOpen}>
				<DialogContent className="sm:max-w-2xl max-h-[80vh] flex flex-col">
					<DialogHeader>
						<DialogTitle>Routing Decisions ({ws.decisions.length})</DialogTitle>
					</DialogHeader>
					<div className="overflow-y-auto space-y-1.5 text-xs font-mono pr-1">
						{ws.decisions.map((d, idx) => (
							<div
								key={`${d.at}-${d.url}-${idx}`}
								className="flex items-center justify-between gap-3 border-b last:border-b-0 py-1.5"
							>
								<span className="truncate">
									[{d.action}/{d.source}] {d.method} {d.url}
								</span>
								<span className="text-muted-foreground shrink-0">
									{d.durationMs}ms
								</span>
							</div>
						))}
					</div>
				</DialogContent>
			</Dialog>

			<Dialog open={mutationsOpen} onOpenChange={setMutationsOpen}>
				<DialogContent className="sm:max-w-2xl max-h-[80vh] flex flex-col">
					<DialogHeader>
						<DialogTitle>Mutation Events ({ws.events.length})</DialogTitle>
					</DialogHeader>
					<div className="overflow-y-auto space-y-2 text-xs pr-1">
						{ws.events.map((ev) => (
							<div
								key={ev.id}
								className="rounded-md border px-3 py-2 flex flex-col gap-1"
							>
								<div className="flex items-center justify-between gap-2 font-mono">
									<span className="truncate">
										{ev.method} {ev.url}
									</span>
									<span className="text-muted-foreground shrink-0">
										{ev.at}
									</span>
								</div>
								<div className="text-muted-foreground">{ev.summary}</div>
							</div>
						))}
					</div>
				</DialogContent>
			</Dialog>
		</div>
	);
}
