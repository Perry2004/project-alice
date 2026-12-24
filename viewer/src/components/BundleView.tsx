import {
	ArrowRight,
	BookOpen,
	Clock,
	Cpu,
	FileCode2,
	FolderOpen,
	Globe,
	Lock,
	Search,
	ShieldCheck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { ParsedBundle } from '@/lib/types';
import { formatIsoShort } from '@/lib/utils';
import { CodeBlock } from './CodeBlock.tsx';
import { HtmlPreview } from './HtmlPreview.tsx';
import { MarkdownView } from './MarkdownView.tsx';

interface BundleViewProps {
	bundle: ParsedBundle;
	onViewRunsForWorld: (worldName: string) => void;
}

function inferHomeFileLanguage(name: string): string {
	const lower = name.toLowerCase();
	if (lower.endsWith('.json')) return 'json';
	if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'yaml';
	if (lower.endsWith('.md')) return 'markdown';
	if (lower.endsWith('.sh')) return 'bash';
	if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
	if (lower.endsWith('.js')) return 'javascript';
	if (lower.endsWith('.html')) return 'html';
	return 'plaintext';
}

export function BundleView({ bundle, onViewRunsForWorld }: BundleViewProps) {
	const [selectedPageUrl, setSelectedPageUrl] = useState(
		bundle.seedPages[0]?.url ?? '',
	);
	const [loreSearch, setLoreSearch] = useState('');
	const [yamlSource, setYamlSource] = useState<'bundle' | 'world'>('bundle');

	useEffect(() => {
		setSelectedPageUrl(bundle.seedPages[0]?.url ?? '');
		setLoreSearch('');
		setYamlSource('bundle');
	}, [bundle.seedPages]);

	const activePage =
		bundle.seedPages.find((p) => p.url === selectedPageUrl) ??
		bundle.seedPages[0] ??
		null;

	const filteredLore = bundle.lore.filter((entry) => {
		const q = loreSearch.trim().toLowerCase();
		if (!q) return true;
		return (
			entry.id.toLowerCase().includes(q) ||
			entry.content.toLowerCase().includes(q) ||
			entry.tags.some((t) => t.toLowerCase().includes(q))
		);
	});

	return (
		<ScrollArea className="h-full">
			<div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
				{/* Bundle Header */}
				<div className="space-y-4">
					<div className="flex flex-wrap items-start justify-between gap-4">
						<div className="space-y-1.5">
							<div className="flex flex-wrap items-center gap-2.5">
								<h1 className="text-2xl font-semibold tracking-tight">
									{bundle.title}
								</h1>
								<span className="font-mono text-sm text-muted-foreground">
									{bundle.name}
								</span>
								<Badge
									variant={
										bundle.sourceStatus === 'fresh' ? 'secondary' : 'outline'
									}
									className="capitalize"
								>
									<ShieldCheck className="size-3" />
									{bundle.auditStatus}
								</Badge>
							</div>
							<div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground font-mono">
								<span className="inline-flex items-center gap-1.5">
									<Clock className="size-3.5" />
									{formatIsoShort(bundle.clock)}
								</span>
								<span className="inline-flex items-center gap-1.5">
									<Cpu className="size-3.5" />
									{bundle.builderModel}
								</span>
								<span>{bundle.seedPages.length} seed pages</span>
								<span>{bundle.homeFiles.length} home files</span>
								<span>{bundle.lore.length} lore</span>
							</div>
						</div>

						<Button onClick={() => onViewRunsForWorld(bundle.name)}>
							View runs for this world
							<ArrowRight className="size-4" />
						</Button>
					</div>

					{/* Hosts Badges */}
					{(bundle.allowedHosts.length > 0 ||
						bundle.privateHosts.length > 0) && (
						<div className="flex flex-wrap items-center gap-2">
							{bundle.allowedHosts.map((host) => (
								<Badge key={host} variant="outline" className="font-mono">
									<Globe className="size-3 text-muted-foreground" />
									{host}
								</Badge>
							))}
							{bundle.privateHosts.map((host) => (
								<Badge key={host} variant="secondary" className="font-mono">
									<Lock className="size-3" />
									{host}
								</Badge>
							))}
						</div>
					)}

					{/* Premise Card */}
					{bundle.premise && (
						<Card>
							<CardHeader>
								<CardTitle className="text-sm">Premise</CardTitle>
							</CardHeader>
							<CardContent>
								<p className="text-sm leading-relaxed text-foreground whitespace-pre-wrap">
									{bundle.premise}
								</p>
							</CardContent>
						</Card>
					)}
				</div>

				{/* 4 Tabs: Seed Pages | Home Files | Lore | Raw YAML */}
				<Tabs defaultValue="seed-pages" className="gap-6">
					<TabsList className="flex-wrap h-auto">
						<TabsTrigger value="seed-pages">
							<Globe className="size-4" />
							Seed Pages
							<Badge variant="secondary" className="font-mono">
								{bundle.seedPages.length}
							</Badge>
						</TabsTrigger>
						<TabsTrigger value="home-files">
							<FolderOpen className="size-4" />
							Home Files
							<Badge variant="secondary" className="font-mono">
								{bundle.homeFiles.length}
							</Badge>
						</TabsTrigger>
						<TabsTrigger value="lore">
							<BookOpen className="size-4" />
							Lore
							<Badge variant="secondary" className="font-mono">
								{bundle.lore.length}
							</Badge>
						</TabsTrigger>
						<TabsTrigger value="raw-yaml">
							<FileCode2 className="size-4" />
							Raw YAML
						</TabsTrigger>
					</TabsList>

					{/* Tab 1: Seed Pages */}
					<TabsContent value="seed-pages">
						{bundle.seedPages.length === 0 ? (
							<Alert>
								<Globe className="size-4" />
								<AlertDescription>
									No seed pages in this bundle.
								</AlertDescription>
							</Alert>
						) : (
							<div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-6 items-start">
								<Card className="gap-0 py-0 self-start lg:sticky lg:top-4">
									<div className="px-4 py-3 border-b bg-muted/40 text-xs font-medium text-muted-foreground">
										Seed URLs ({bundle.seedPages.length})
									</div>
									<div className="max-h-135 overflow-y-auto divide-y">
										{bundle.seedPages.map((page) => {
											const isSelected = page.url === activePage?.url;
											return (
												<Button
													key={page.url}
													variant={isSelected ? 'secondary' : 'ghost'}
													onClick={() => setSelectedPageUrl(page.url)}
													className="w-full h-auto flex-col items-start gap-1 rounded-none px-4 py-3 text-left font-normal"
												>
													<div className="w-full flex items-center justify-between gap-2">
														<span className="font-mono text-xs font-medium truncate">
															{page.host || page.url}
														</span>
														<Badge
															variant={
																page.status >= 400 ? 'destructive' : 'outline'
															}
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
													activePage.contentType.includes('json')
														? 'json'
														: 'plaintext'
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
																			if (
																				bundle.seedPages.some(
																					(p) => p.url === link,
																				)
																			) {
																				setSelectedPageUrl(link);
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
						)}
					</TabsContent>

					{/* Tab 2: Home Files */}
					<TabsContent value="home-files" className="space-y-4">
						{bundle.homeFiles.length === 0 ? (
							<Alert>
								<FolderOpen className="size-4" />
								<AlertDescription>
									No <code className="font-mono">/home/alice</code> files in
									this bundle.
								</AlertDescription>
							</Alert>
						) : (
							bundle.homeFiles.map((file) => (
								<Card key={file.path} className="gap-0 py-0 overflow-hidden">
									<div className="flex items-center justify-between gap-2 px-4 py-3 border-b bg-muted/40 text-xs">
										<span className="font-mono font-medium">{file.path}</span>
										<span className="font-mono text-muted-foreground">
											mtime: {formatIsoShort(file.asOf)}
										</span>
									</div>
									<CodeBlock
										code={file.text}
										language={inferHomeFileLanguage(file.name)}
										defaultWrap={true}
										className="border-0 rounded-none"
									/>
								</Card>
							))
						)}
					</TabsContent>

					{/* Tab 3: Lore */}
					<TabsContent value="lore" className="space-y-4">
						<div className="relative max-w-sm">
							<Search className="size-4 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
							<Input
								value={loreSearch}
								onChange={(e) => setLoreSearch(e.target.value)}
								placeholder="Search lore entries..."
								className="pl-8"
							/>
						</div>

						{filteredLore.length === 0 ? (
							<Alert>
								<BookOpen className="size-4" />
								<AlertDescription>
									No lore entries match your search.
								</AlertDescription>
							</Alert>
						) : (
							<div className="space-y-4">
								{filteredLore.map((entry) => (
									<Card key={entry.id}>
										<CardHeader>
											<div className="flex flex-wrap items-center gap-2">
												<CardTitle className="font-mono text-sm">
													{entry.id}
												</CardTitle>
												{entry.isPrivate && (
													<Badge variant="secondary">
														<Lock className="size-3" />
														private
													</Badge>
												)}
												{entry.isSecret && (
													<Badge variant="destructive">secret</Badge>
												)}
												{entry.tags.map((tag) => (
													<Badge
														key={tag}
														variant="outline"
														className="font-mono"
													>
														{tag}
													</Badge>
												))}
											</div>
											{entry.tags.length > 0 && (
												<CardDescription className="sr-only">
													Lore entry {entry.id}
												</CardDescription>
											)}
										</CardHeader>
										<CardContent>
											<MarkdownView content={entry.content} />
										</CardContent>
									</Card>
								))}
							</div>
						)}
					</TabsContent>

					{/* Tab 4: Raw YAML */}
					<TabsContent value="raw-yaml" className="space-y-4">
						<Tabs
							value={yamlSource}
							onValueChange={(v) => setYamlSource(v as 'bundle' | 'world')}
						>
							<TabsList>
								<TabsTrigger value="bundle" className="font-mono text-xs">
									.alice/bundles/{bundle.name}.bundle.yaml
								</TabsTrigger>
								<TabsTrigger
									value="world"
									disabled={!bundle.rawWorldYaml}
									className="font-mono text-xs"
								>
									worlds/{bundle.name}/world.yaml
								</TabsTrigger>
							</TabsList>
						</Tabs>

						<CodeBlock
							code={
								yamlSource === 'world' && bundle.rawWorldYaml
									? bundle.rawWorldYaml
									: bundle.rawBundleYaml
							}
							language="yaml"
							defaultWrap={false}
							maxHeightClass="max-h-150"
						/>
					</TabsContent>
				</Tabs>
			</div>
		</ScrollArea>
	);
}
