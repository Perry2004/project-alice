import { Globe } from 'lucide-react';
import type { BundleSeedPage, RenderedWorldPage } from '../../lib/types.ts';
import { CodeBlock } from '../CodeBlock.tsx';
import { Alert, AlertDescription } from '../ui/alert.tsx';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card.tsx';
import { HtmlPreview } from './HtmlPreview.tsx';

type Page = BundleSeedPage | RenderedWorldPage;

const originLabels: Record<RenderedWorldPage['origin'], string> = {
	seed: 'Seed',
	passthrough: 'Passthrough',
	augment: 'Augment',
	generate: 'Generated',
};

interface PageBrowserProps {
	pages: Page[];
	selectedUrl?: string;
	onSelectUrl: (url: string) => void;
	coldRenders?: number;
}

export function PageBrowser({
	pages,
	selectedUrl,
	onSelectUrl,
	coldRenders,
}: PageBrowserProps) {
	const active = pages.find((page) => page.url === selectedUrl) ?? pages[0];
	if (!active) {
		return (
			<Alert>
				<Globe className="size-4" />
				<AlertDescription>No pages available.</AlertDescription>
			</Alert>
		);
	}
	const recorded = 'origin' in active;
	return (
		<div className="@container">
			<div className="grid grid-cols-1 gap-4 @[43rem]:grid-cols-[minmax(15rem,33%)_minmax(0,1fr)] @[43rem]:gap-5">
				<div className="relative min-w-0 @[43rem]:min-h-72">
					<Card className="gap-0 py-0 @[43rem]:absolute @[43rem]:inset-0">
						<div className="flex shrink-0 items-center justify-between border-b bg-muted/40 px-4 py-2">
							<h3 className="font-serif text-base font-semibold">
								{recorded ? 'Pages' : 'Seed URLs'}{' '}
								<span className="font-mono text-xs font-normal text-muted-foreground">
									({pages.length})
								</span>
							</h3>
							{coldRenders !== undefined && (
								<span className="font-mono text-xs text-muted-foreground">
									{coldRenders} cold
								</span>
							)}
						</div>
						<div className="max-h-48 divide-y overflow-y-auto @[43rem]:min-h-0 @[43rem]:max-h-none @[43rem]:flex-1">
							{pages.map((page) => {
								const selected = page.url === active.url;
								const path = page.url.replace(/^https?:\/\/[^/]+/i, '') || '/';
								return (
									<Button
										key={page.url}
										variant={selected ? 'secondary' : 'ghost'}
										aria-pressed={selected}
										title={page.url}
										onClick={() => onSelectUrl(page.url)}
										className="h-auto w-full flex-col items-stretch gap-1 rounded-none border-0 px-4 py-2.5 text-left font-mono text-xs font-normal aria-pressed:bg-accent aria-pressed:text-accent-foreground aria-pressed:shadow-[inset_3px_0_var(--wonderland-teal)]"
									>
										<span className="flex items-center justify-between gap-2">
											<span className="truncate font-semibold">
												{page.host || page.url}
											</span>
											<Badge
												variant={page.status >= 400 ? 'destructive' : 'outline'}
												className="text-[11px]"
											>
												{page.status}
											</Badge>
										</span>
										<span className="truncate">{path}</span>
										<span className="truncate text-[11px] text-muted-foreground">
											{'origin' in page && `${originLabels[page.origin]} · `}
											{page.contentType}
										</span>
									</Button>
								);
							})}
						</div>
					</Card>
				</div>
				<div className="min-w-0 space-y-4">
					{active.contentType.toLowerCase().includes('html') ? (
						<HtmlPreview
							html={active.body}
							url={active.url}
							badge={
								recorded ? originLabels[active.origin] : String(active.status)
							}
						/>
					) : (
						<CodeBlock
							code={active.body}
							language={
								active.contentType.includes('json') ? 'json' : 'plaintext'
							}
							defaultWrap
						/>
					)}
					{(active.summary ||
						active.facts.length > 0 ||
						active.links.length > 0) && (
						<Card size="sm" className="gap-3">
							{recorded && (
								<CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
									<CardTitle>Continuity Record</CardTitle>
									<Badge variant="outline" className="max-w-full font-mono">
										<span className="truncate">{active.contentType}</span>
									</Badge>
								</CardHeader>
							)}
							<CardContent className="text-sm leading-relaxed wrap-anywhere">
								{active.summary && <p>{active.summary}</p>}
								{active.facts.length > 0 && (
									<div className="space-y-1.5">
										<h4 className="font-serif text-base font-semibold">
											Facts
										</h4>
										<ul className="list-disc space-y-1 pl-5 marker:text-wonderland-gold">
											{active.facts.map((fact) => (
												<li key={fact}>{fact}</li>
											))}
										</ul>
									</div>
								)}
								{active.links.length > 0 && (
									<div className="space-y-1.5">
										<h4 className="font-serif text-base font-semibold">
											Links
										</h4>
										<div className="flex flex-wrap gap-1.5">
											{active.links.map((link) =>
												pages.some((p) => p.url === link) ? (
													<Button
														key={link}
														variant="outline"
														size="xs"
														className="max-w-full font-mono"
														title={link}
														onClick={() => onSelectUrl(link)}
													>
														<span className="truncate">{link}</span>
													</Button>
												) : (
													<span
														key={link}
														className="font-mono text-xs text-muted-foreground"
													>
														{link}
													</span>
												),
											)}
										</div>
									</div>
								)}
							</CardContent>
						</Card>
					)}
				</div>
			</div>
		</div>
	);
}
