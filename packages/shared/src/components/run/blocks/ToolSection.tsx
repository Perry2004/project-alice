import { Code2, Eye, FileCode, Terminal } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ImageAttachment, ToolBlock } from '../../../lib/types.ts';
import { formatDuration } from '../../../lib/utils.ts';
import { CodeBlock } from '../../CodeBlock.tsx';
import { HtmlPreview } from '../../preview/HtmlPreview.tsx';
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs.tsx';
import {
	TraceCollapsible,
	TraceCollapsibleContent,
	TraceCollapsibleTrigger,
	TraceDescription,
	TraceIcon,
	TraceLine,
	TraceTitle,
} from '../../ui/trace.tsx';
import { ImageThumbnails } from './ImageThumbnails.tsx';

function renderToolResultBody(res: NonNullable<ToolBlock['result']>) {
	if (res.htmlDocs.length > 0) {
		return (
			<div className="space-y-3">
				{res.htmlDocs.map((doc) => (
					<HtmlPreview
						key={doc.offset}
						html={doc.html}
						url={doc.url}
						title={doc.title}
						heightClass="h-65"
						badge={doc.matchedWorldPage ? 'world.json' : undefined}
					/>
				))}
			</div>
		);
	}
	if (res.kind === 'json' || res.kind === 'yaml' || res.kind === 'code') {
		return (
			<CodeBlock
				code={res.rawText}
				language={res.language}
				defaultWrap={true}
				maxHeightClass="max-h-95"
			/>
		);
	}
	if (res.rawText.trim().length > 0) {
		return (
			<CodeBlock
				code={res.rawText}
				language="plaintext"
				defaultWrap={false}
				maxHeightClass="max-h-90"
			/>
		);
	}
	if (res.images.length === 0) {
		return (
			<div className="text-xs text-muted-foreground italic">(empty output)</div>
		);
	}
	return null;
}

export function ToolSection({
	block,
	forceExpanded,
	onZoomImage,
}: {
	block: ToolBlock;
	forceExpanded: boolean | null;
	onZoomImage: (img: ImageAttachment) => void;
}) {
	const [open, setOpen] = useState(Boolean(forceExpanded));
	const [viewMode, setViewMode] = useState<'rendered' | 'raw'>('rendered');

	useEffect(() => {
		if (forceExpanded !== null) setOpen(forceExpanded);
	}, [forceExpanded]);

	const res = block.result;
	const isError = res?.isError ?? false;
	const metaParts = [
		res && res.htmlDocs.length > 0 ? `${res.htmlDocs.length} HTML` : null,
		res && res.images.length > 0 ? `${res.images.length} img` : null,
		res?.durationMs != null ? formatDuration(res.durationMs) : null,
		!res ? 'no result' : isError ? 'error' : null,
	].filter(Boolean);

	return (
		<TraceCollapsible open={open} onOpenChange={setOpen}>
			<TraceCollapsibleTrigger>
				<TraceLine status={isError ? 'error' : undefined}>
					<TraceIcon>
						{block.name === 'bash' ? (
							<Terminal className="text-wonderland-teal" strokeWidth={1.75} />
						) : (
							<FileCode className="text-wonderland-teal" strokeWidth={1.75} />
						)}
					</TraceIcon>
					<TraceTitle className="font-mono text-xs">
						<span className="font-medium text-foreground">{block.name}</span>
						{block.summary && (
							<span className="ml-1.5 text-muted-foreground">
								{block.summary}
							</span>
						)}
					</TraceTitle>
					{metaParts.length > 0 && (
						<TraceDescription className="font-mono text-xs">
							{metaParts.join(' · ')}
						</TraceDescription>
					)}
				</TraceLine>
			</TraceCollapsibleTrigger>

			<TraceCollapsibleContent>
				<div className="space-y-3 py-1.5 text-foreground">
					<div className="space-y-1.5">
						<div className="text-xs font-medium text-muted-foreground">
							Arguments
						</div>
						{block.name === 'bash' &&
						typeof block.arguments.command === 'string' ? (
							<CodeBlock
								code={block.arguments.command}
								language="bash"
								defaultWrap={true}
								maxHeightClass="max-h-45"
							/>
						) : (
							<CodeBlock
								code={JSON.stringify(block.arguments, null, 2)}
								language="json"
								defaultWrap={true}
								maxHeightClass="max-h-45"
							/>
						)}
					</div>

					{res && (
						<div className="space-y-2">
							<div className="flex items-center justify-between gap-2">
								<div className="text-xs font-medium text-muted-foreground">
									Output
								</div>
								<Tabs
									value={viewMode}
									onValueChange={(v) => setViewMode(v as 'rendered' | 'raw')}
								>
									<TabsList>
										<TabsTrigger value="rendered">
											<Eye className="size-3.5" strokeWidth={1.75} />
											Rendered
										</TabsTrigger>
										<TabsTrigger value="raw">
											<Code2 className="size-3.5" strokeWidth={1.75} />
											Raw
										</TabsTrigger>
									</TabsList>
								</Tabs>
							</div>

							{viewMode === 'raw' ? (
								<CodeBlock
									code={res.rawText || '(empty output)'}
									language="plaintext"
									defaultWrap={false}
									maxHeightClass="max-h-95"
								/>
							) : (
								<div className="space-y-3">
									<ImageThumbnails images={res.images} onZoom={onZoomImage} />
									{renderToolResultBody(res)}
								</div>
							)}
						</div>
					)}
				</div>
			</TraceCollapsibleContent>
		</TraceCollapsible>
	);
}
