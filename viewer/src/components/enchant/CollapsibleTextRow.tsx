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
import { CodeBlock } from '../CodeBlock.tsx';
import { MarkdownView } from '../MarkdownView.tsx';

export function CollapsibleTextRow({
	icon,
	title,
	description,
	content,
	markdown = true,
	status,
	forceExpanded,
}: {
	icon: React.ReactNode;
	title: string;
	description?: string;
	content: string;
	markdown?: boolean;
	status?: 'error';
	forceExpanded: boolean | null;
}) {
	const [open, setOpen] = useState(false);

	useEffect(() => {
		if (forceExpanded !== null) setOpen(forceExpanded);
	}, [forceExpanded]);

	return (
		<TraceCollapsible open={open} onOpenChange={setOpen}>
			<TraceCollapsibleTrigger>
				<TraceLine status={status}>
					<TraceIcon>{icon}</TraceIcon>
					<TraceTitle>{title}</TraceTitle>
					{description && <TraceDescription>{description}</TraceDescription>}
				</TraceLine>
			</TraceCollapsibleTrigger>
			<TraceCollapsibleContent>
				<div className="py-1 text-foreground">
					{markdown ? (
						<MarkdownView content={content} />
					) : (
						<CodeBlock
							code={content}
							language="plaintext"
							defaultWrap={true}
							maxHeightClass="max-h-90"
						/>
					)}
				</div>
			</TraceCollapsibleContent>
		</TraceCollapsible>
	);
}
