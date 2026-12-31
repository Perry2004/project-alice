import { Diamond, User } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatTimeOnly } from '../../../lib/utils.ts';
import { Card, CardContent } from '../../ui/card.tsx';
import { Separator } from '../../ui/separator.tsx';

export function TurnDivider() {
	return (
		<div className="mb-5 flex items-center gap-3" aria-hidden="true">
			<Separator className="flex-1 bg-gradient-to-r from-transparent via-border to-wonderland-gold/55" />
			<Diamond className="size-2.5 fill-current text-wonderland-gold/80" />
			<Separator className="flex-1 bg-gradient-to-l from-transparent via-border to-wonderland-gold/55" />
		</div>
	);
}

export function UserPrompt({
	text,
	index,
	timestamp,
	children,
}: {
	text: string;
	index?: number;
	timestamp?: string | null;
	children?: ReactNode;
}) {
	return (
		<Card
			size="sm"
			className="gap-0 border-l-[3px] border-wonderland-gold/80 bg-card/85"
		>
			<CardContent className="gap-2 sm:px-5">
				<div className="flex flex-wrap items-center gap-2">
					<User className="size-4 text-wonderland-teal" strokeWidth={1.75} />
					<span className="font-serif text-base font-semibold leading-tight">
						User {index}
					</span>
					{timestamp && (
						<time
							dateTime={timestamp}
							className="font-mono text-xs text-muted-foreground"
						>
							{formatTimeOnly(timestamp)}
						</time>
					)}
				</div>
				{text && (
					<p className="text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere">
						{text}
					</p>
				)}
				{children}
			</CardContent>
		</Card>
	);
}
