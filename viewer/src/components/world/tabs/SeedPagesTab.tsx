import { Globe } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import type { ParsedBundle } from '@/lib/types';
import { CodeBlock } from '../../CodeBlock.tsx';
import { HtmlPreview } from '../../preview/HtmlPreview.tsx';

export function SeedPagesTab({
	pages,
	selectedUrl,
	onSelectUrl,
}: {
	pages: ParsedBundle['seedPages'];
	selectedUrl: string;
	onSelectUrl: (url: string) => void;
}) {
	if (pages.length === 0) {
		return (
			<Alert>
				<Globe className="size-4" />
				<AlertDescription>No seed pages.</AlertDescription>
			</Alert>
		);
	}

	const activePage = pages.find((p) => p.url === selectedUrl) ?? pages[0];

	return (
		<div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6 items-stretch">
			<div className="lg:relative">
				<Card className="gap-0 py-0 lg:absolute lg:inset-0">
					<div className="shrink-0 px-4 py-3 border-b bg-muted/40 text-xs font-medium text-muted-foreground">
						Seed URLs ({pages.length})
					</div>
					<div className="max-h-72 lg:max-h-none lg:flex-1 lg:min-h-0 overflow-y-auto divide-y">
						{pages.map((page) => {
							const isSelected = page.url === activePage?.url;
							return (
								<Button
									key={page.url}
									variant={isSelected ? 'secondary' : 'ghost'}
									onClick={() => onSelectUrl(page.url)}
									className="w-full h-auto flex-col items-start gap-1 rounded-none px-4 py-3 text-left font-normal"
								>
									<div className="w-full flex items-center justify-between gap-2">
										<span className="font-mono text-xs font-medium truncate">
											{page.host || page.url}
										</span>
										<Badge
											variant={page.status >= 400 ? 'destructive' : 'outline'}
											className="font-mono"
										>
											{page.status}
										</Badge>
									</div>
									<span className="w-full font-mono text-xs text-muted-foreground truncate">
										{page.url}
									</span>
									<span className="w-full font-mono text-[11px] text-muted-foreground truncate">
										{page.contentType}
									</span>
								</Button>
							);
						})}
					</div>
				</Card>
			</div>

			{activePage && (
				<div className="space-y-4 min-w-0">
					{activePage.contentType.toLowerCase().includes('html') ? (
						<HtmlPreview
							html={activePage.body}
							url={activePage.url}
							badge={`${activePage.status}`}
						/>
					) : (
						<CodeBlock
							code={activePage.body}
							language={
								activePage.contentType.includes('json') ? 'json' : 'plaintext'
							}
							defaultWrap={true}
						/>
					)}

					{(activePage.summary ||
						activePage.facts.length > 0 ||
						activePage.links.length > 0) && (
						<Card>
							<CardContent className="text-sm">
								{activePage.summary && (
									<p className="text-foreground leading-relaxed">
										{activePage.summary}
									</p>
								)}
								{activePage.facts.length > 0 && (
									<div className="space-y-1.5">
										<div className="text-xs font-medium text-muted-foreground">
											Facts
										</div>
										<ul className="list-disc pl-5 space-y-1 text-sm">
											{activePage.facts.map((fact) => (
												<li key={fact}>{fact}</li>
											))}
										</ul>
									</div>
								)}
								{activePage.links.length > 0 && (
									<div className="space-y-1.5">
										<div className="text-xs font-medium text-muted-foreground">
											Links
										</div>
										<div className="flex flex-wrap gap-1.5">
											{activePage.links.map((link) => (
												<Button
													key={link}
													variant="outline"
													size="xs"
													className="font-mono"
													onClick={() => {
														if (pages.some((p) => p.url === link)) {
															onSelectUrl(link);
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
	);
}
