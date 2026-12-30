import { ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';
import { formatPremise } from '../../lib/utils.ts';

export function WorldPremise({ premise }: { premise: string }) {
	const description = useId();
	const [expanded, setExpanded] = useState(false);
	return (
		<button
			type="button"
			onClick={() => setExpanded((value) => !value)}
			aria-expanded={expanded}
			aria-describedby={description}
			aria-label={expanded ? 'Collapse world premise' : 'Expand world premise'}
			className="group flex w-full cursor-pointer items-start gap-2 text-left text-sm leading-relaxed text-muted-foreground transition-colors hover:text-foreground"
		>
			<span
				id={description}
				className={
					expanded
						? 'min-w-0 flex-1 whitespace-pre-line wrap-anywhere'
						: 'line-clamp-2 min-w-0 flex-1 wrap-anywhere'
				}
			>
				{formatPremise(premise)}
			</span>
			<ChevronDown className="mt-1 size-4 shrink-0 text-wonderland-gold transition-transform group-aria-expanded:rotate-180" />
		</button>
	);
}
