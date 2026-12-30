import { ArrowUpRight, Clock, Globe } from 'lucide-react';
import { useRef, useState } from 'react';
import type { WorldSnapshot } from '../../lib/parsers/parseWorld.ts';
import { formatUtcTimestamp } from '../../lib/utils.ts';
import { CodeBlock } from '../CodeBlock.tsx';
import { PageBrowser } from '../preview/PageBrowser.tsx';
import { buttonVariants } from '../ui/button.tsx';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from '../ui/dialog.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs.tsx';
import { HomeFilesTab } from './HomeFilesTab.tsx';
import { LoreTab } from './LoreTab.tsx';
import { WorldOverview, WorldRoutingPanel } from './WorldOverview.tsx';
import { WorldPremise } from './WorldPremise.tsx';

interface RunWorldProps {
	name: string;
	world: WorldSnapshot;
	worldYaml?: string | null;
}

function WorldDetails({ name, world, worldYaml }: RunWorldProps) {
	const [search, setSearch] = useState('');
	const body = useRef<HTMLDivElement>(null);
	const [selectedUrl, setSelectedUrl] = useState<string>();
	const { lore, homeFiles, seedPages } = world;
	return (
		<>
			<DialogHeader className="shrink-0 gap-1.5">
				<DialogTitle className="flex items-center gap-2">
					<Globe className="size-5 shrink-0 text-wonderland-gold" />
					{world.title}
				</DialogTitle>
				<DialogDescription className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs wrap-anywhere">
					<span>{name}</span>
					{world.clock && (
						<span className="inline-flex items-center gap-1.5">
							<Clock className="size-3.5 shrink-0 text-wonderland-gold" />
							{formatUtcTimestamp(world.clock)}
						</span>
					)}
				</DialogDescription>
			</DialogHeader>
			<Tabs
				defaultValue="overview"
				onValueChange={() => body.current?.scrollTo({ top: 0 })}
				className="min-h-0 flex-1 gap-3"
			>
				<TabsList
					aria-label="World information"
					className="h-auto w-full shrink-0 flex-wrap justify-start gap-1 **:data-[slot=tabs-trigger]:h-auto **:data-[slot=tabs-trigger]:min-h-8 max-md:**:data-[slot=tabs-trigger]:basis-[30%] max-md:**:data-[slot=tabs-trigger]:px-1 max-md:**:data-[slot=tabs-trigger]:text-xs"
				>
					<TabsTrigger value="overview">Overview</TabsTrigger>
					{lore.length > 0 && (
						<TabsTrigger value="lore">Lore ({lore.length})</TabsTrigger>
					)}
					{world.hasRouting && (
						<TabsTrigger value="routing">Routing</TabsTrigger>
					)}
					{homeFiles.length > 0 && (
						<TabsTrigger value="files">
							<span>
								<span className="max-md:sr-only">Guest </span>Files (
								{homeFiles.length})
							</span>
						</TabsTrigger>
					)}
					{seedPages.length > 0 && (
						<TabsTrigger value="pages">
							<span className="max-md:capitalize">
								<span className="max-md:sr-only">Seed </span>pages (
								{seedPages.length})
							</span>
						</TabsTrigger>
					)}
					{worldYaml && <TabsTrigger value="yaml">world.yaml</TabsTrigger>}
				</TabsList>
				<div
					ref={body}
					className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pt-1 pb-2 wrap-anywhere"
				>
					<TabsContent value="overview">
						<WorldOverview world={world} />
					</TabsContent>
					<TabsContent value="lore">
						<LoreTab lore={lore} search={search} onSearchChange={setSearch} />
					</TabsContent>
					<TabsContent value="routing">
						<WorldRoutingPanel routing={world.routing} />
					</TabsContent>
					<TabsContent value="files">
						<HomeFilesTab files={homeFiles} />
					</TabsContent>
					<TabsContent value="pages">
						<PageBrowser
							pages={seedPages}
							selectedUrl={selectedUrl}
							onSelectUrl={setSelectedUrl}
						/>
					</TabsContent>
					{worldYaml && (
						<TabsContent value="yaml">
							<CodeBlock
								code={worldYaml}
								language="yaml"
								defaultWrap
								showWrapToggle={false}
							/>
						</TabsContent>
					)}
				</div>
			</Tabs>
		</>
	);
}

export function RunWorld(props: RunWorldProps) {
	return (
		<section
			aria-label="World background"
			className="space-y-1.5 border-l-2 border-wonderland-teal/55 pl-3.5"
		>
			<Dialog>
				<DialogTrigger
					className={buttonVariants({
						size: 'sm',
						variant: 'ghost',
						className:
							'-ml-1.5 gap-1.5 px-1.5 font-serif text-base font-semibold',
					})}
				>
					<Globe className="size-4 text-wonderland-teal" />
					World
					<ArrowUpRight className="size-3.5 text-wonderland-gold" />
				</DialogTrigger>
				<DialogContent className="flex h-[min(85dvh,52rem)] max-h-[calc(100dvh-1rem)] flex-col gap-3 overflow-hidden p-4 sm:max-w-[min(56rem,calc(100%-2rem))] sm:p-6">
					<WorldDetails {...props} />
				</DialogContent>
			</Dialog>
			{props.world.premise && <WorldPremise premise={props.world.premise} />}
		</section>
	);
}
