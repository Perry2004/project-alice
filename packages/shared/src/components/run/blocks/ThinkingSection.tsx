import { Brain } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ThinkingBlock } from '../../../lib/types.ts';
import { formatNumber } from '../../../lib/utils.ts';
import { MarkdownView } from '../../MarkdownView.tsx';
import {
	TraceCollapsible,
	TraceCollapsibleContent,
	TraceCollapsibleTrigger,
	TraceDescription,
	TraceIcon,
	TraceLine,
	TraceTitle,
} from '../../ui/trace.tsx';

export function ThinkingSection({
	block,
	forceExpanded,
}: {
	block: ThinkingBlock;
	forceExpanded: boolean | null;
}) {
	const hasText = Boolean(block.thinking && block.thinking.trim().length > 0);
	const [open, setOpen] = useState(false);

	useEffect(() => {
		if (forceExpanded !== null) setOpen(forceExpanded);
	}, [forceExpanded]);

	if (!hasText) {
		return (
			<TraceLine>
				<TraceIcon>
					<Brain className="text-wonderland-indigo" strokeWidth={1.75} />
				</TraceIcon>
				<TraceTitle>Thinking (not captured)</TraceTitle>
				{block.reasoningTokens > 0 && (
					<TraceDescription>
						{formatNumber(block.reasoningTokens)} tokens
					</TraceDescription>
				)}
			</TraceLine>
		);
	}

	return (
		<TraceCollapsible open={open} onOpenChange={setOpen}>
			<TraceCollapsibleTrigger>
				<TraceLine>
					<TraceIcon>
						<Brain className="text-wonderland-indigo" strokeWidth={1.75} />
					</TraceIcon>
					<TraceTitle>
						Thought
						{!open && block.thinking
							? ` -- ${block.thinking.replace(/\*\*/g, '').replace(/\s+/g, ' ').slice(0, 80)}`
							: ''}
					</TraceTitle>
					{block.reasoningTokens > 0 && (
						<TraceDescription>
							{formatNumber(block.reasoningTokens)} tokens
						</TraceDescription>
					)}
				</TraceLine>
			</TraceCollapsibleTrigger>
			<TraceCollapsibleContent>
				<div className="py-1 text-foreground">
					<MarkdownView content={block.thinking ?? ''} />
				</div>
			</TraceCollapsibleContent>
		</TraceCollapsible>
	);
}
