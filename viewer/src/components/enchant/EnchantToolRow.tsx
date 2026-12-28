import { FileCode } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
	TraceCollapsible,
	TraceCollapsibleContent,
	TraceCollapsibleTrigger,
	TraceDescription,
	TraceIcon,
	TraceLine,
	TraceTitle,
} from '@/components/ui/trace';
import type { EnchantToolCall } from '@/lib/types';
import { CodeBlock } from '../CodeBlock.tsx';
import { HtmlPreview } from '../preview/HtmlPreview.tsx';

export function EnchantToolRow({
	call,
	forceExpanded,
}: {
	call: EnchantToolCall;
	forceExpanded: boolean | null;
}) {
	const [open, setOpen] = useState(false);

	useEffect(() => {
		if (forceExpanded !== null) setOpen(forceExpanded);
	}, [forceExpanded]);

	const meta = [
		call.htmlPreview ? 'HTML' : null,
		call.isError ? 'error' : null,
	].filter(Boolean);

	return (
		<TraceCollapsible open={open} onOpenChange={setOpen}>
			<TraceCollapsibleTrigger>
				<TraceLine status={call.isError ? 'error' : undefined}>
					<TraceIcon>
						<FileCode />
					</TraceIcon>
					<TraceTitle className="font-mono text-xs">
						<span className="font-medium text-foreground">{call.toolName}</span>
						{call.summary && (
							<span className="ml-1.5 text-muted-foreground">
								{call.summary}
							</span>
						)}
					</TraceTitle>
					{meta.length > 0 && (
						<TraceDescription className="font-mono text-xs">
							{meta.join(' · ')}
						</TraceDescription>
					)}
				</TraceLine>
			</TraceCollapsibleTrigger>
			<TraceCollapsibleContent>
				<div className="space-y-3 py-1.5 text-foreground">
					{call.htmlPreview && (
						<HtmlPreview
							html={call.htmlPreview.html}
							url={call.htmlPreview.url}
							title={call.htmlPreview.title}
							badge={call.htmlPreview.badge}
							heightClass="h-65"
						/>
					)}
					<div className="space-y-1.5">
						<div className="text-xs font-medium text-muted-foreground">
							Arguments
						</div>
						<CodeBlock
							code={JSON.stringify(call.input, null, 2)}
							language="json"
							defaultWrap={true}
							maxHeightClass="max-h-60"
						/>
					</div>
					{call.output !== undefined && (
						<div className="space-y-1.5">
							<div className="text-xs font-medium text-muted-foreground">
								Result
							</div>
							<CodeBlock
								code={JSON.stringify(call.output, null, 2)}
								language="json"
								defaultWrap={true}
								maxHeightClass="max-h-60"
							/>
						</div>
					)}
				</div>
			</TraceCollapsibleContent>
		</TraceCollapsible>
	);
}
