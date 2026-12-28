import { Activity, GitBranch, Globe } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import type { RenderedWorldPage, RunTrace } from '@/lib/types';
import { CodeBlock } from '../CodeBlock.tsx';
import { HtmlPreview } from '../preview/HtmlPreview.tsx';

const ORIGIN_LABELS: Record<RenderedWorldPage['origin'], string> = {
	seed: 'Seed',
	passthrough: 'Passthrough',
	augment: 'Augment',
	generate: 'Generated',
};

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

	const active = pages.find((p) => p.url === selectedUrl) ?? pages[0] ?? null;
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

			<div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6 items-stretch">
				<div className="lg:relative">
					<Card
						className={
							active ? 'gap-0 py-0 lg:absolute lg:inset-0' : 'gap-0 py-0'
						}
					>
						<div className="shrink-0 px-4 py-3 border-b bg-muted/40 text-xs font-medium text-muted-foreground flex items-center justify-between">
							<span>Pages ({pages.length})</span>
							<span className="font-mono">{ws.coldRenders} cold</span>
						</div>
						<div className="max-h-72 lg:max-h-none lg:flex-1 lg:min-h-0 overflow-y-auto divide-y">
							{pages.map((page) => {
								const isSelected = page.url === active?.url;
								return (
									<Button
										key={page.url}
										variant={isSelected ? 'secondary' : 'ghost'}
										onClick={() => setSelectedUrl(page.url)}
										className="w-full h-auto flex-col items-start gap-1 rounded-none px-4 py-3 text-left font-normal"
									>
										<div className="w-full flex items-center justify-between gap-2">
											<span className="font-mono text-xs font-medium truncate">
												{page.host || page.url}
											</span>
											<div className="flex items-center gap-1.5 shrink-0">
												<Badge
													variant={
														page.origin !== 'seed' ? 'secondary' : 'outline'
													}
												>
													{ORIGIN_LABELS[page.origin]}
												</Badge>
												<span className="font-mono text-xs text-muted-foreground">
													{page.status}
												</span>
											</div>
										</div>
										<span className="w-full font-mono text-xs text-muted-foreground truncate">
											{page.url}
										</span>
									</Button>
								);
							})}
						</div>
					</Card>
				</div>

				{active && (
					<div className="space-y-4 min-w-0">
						{active.contentType.toLowerCase().includes('html') ? (
							<HtmlPreview
								html={active.body}
								url={active.url}
								badge={ORIGIN_LABELS[active.origin]}
							/>
						) : (
							<CodeBlock
								code={active.body}
								language={
									active.contentType.includes('json') ? 'json' : 'plaintext'
								}
								defaultWrap={true}
							/>
						)}

						{(active.summary ||
							active.facts.length > 0 ||
							active.links.length > 0) && (
							<Card>
								<CardHeader className="flex flex-row items-center justify-between gap-2">
									<CardTitle>Continuity Record</CardTitle>
									<Badge variant="outline" className="font-mono">
										{active.contentType}
									</Badge>
								</CardHeader>
								<CardContent className="text-sm">
									{active.summary && (
										<p className="text-foreground leading-relaxed">
											{active.summary}
										</p>
									)}
									{active.facts.length > 0 && (
										<div className="space-y-1.5">
											<div className="text-xs font-medium text-muted-foreground">
												Facts
											</div>
											<ul className="list-disc pl-5 space-y-1 text-sm">
												{active.facts.map((fact) => (
													<li key={fact}>{fact}</li>
												))}
											</ul>
										</div>
									)}
									{active.links.length > 0 && (
										<div className="space-y-1.5">
											<div className="text-xs font-medium text-muted-foreground">
												Links
											</div>
											<div className="flex flex-wrap gap-1.5">
												{active.links.map((link) => (
													<Button
														key={link}
														variant="outline"
														size="xs"
														className="font-mono"
														onClick={() => {
															if (pages.some((p) => p.url === link)) {
																setSelectedUrl(link);
															}
														}}
													>
														{link}
													</Button>
												))}
											</div>
										</div>
									)}
								</CardContent>
							</Card>
						)}
					</div>
				)}
			</div>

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
