import type { ParsedBundle } from '@alice/shared';
import { MarkdownView } from '@alice/shared';
import { Alert, AlertDescription } from '@alice/shared/components/ui/alert';
import { Badge } from '@alice/shared/components/ui/badge';
import { Button } from '@alice/shared/components/ui/button';
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from '@alice/shared/components/ui/card';
import { Input } from '@alice/shared/components/ui/input';
import { BookOpen, ChevronDown, ChevronUp, Lock, Search } from 'lucide-react';
import { useState } from 'react';

const LORE_PREVIEW_CHARS = 240;

function truncateLorePreview(text: string): string {
	const trimmed = text.trim();
	if (trimmed.length <= LORE_PREVIEW_CHARS) return trimmed;
	const slice = trimmed.slice(0, LORE_PREVIEW_CHARS);
	const lastSpace = slice.lastIndexOf(' ');
	const cut =
		lastSpace > LORE_PREVIEW_CHARS * 0.6 ? slice.slice(0, lastSpace) : slice;
	return `${cut.trimEnd()}…`;
}

function LoreCard({ entry }: { entry: ParsedBundle['lore'][number] }) {
	const [expanded, setExpanded] = useState(false);
	const isLong = entry.content.trim().length > LORE_PREVIEW_CHARS;
	const displayedContent =
		!isLong || expanded ? entry.content : truncateLorePreview(entry.content);

	return (
		<Card>
			<CardHeader className="pb-2">
				<div className="flex items-center justify-between gap-2">
					<div className="flex flex-wrap items-center gap-2 min-w-0">
						<CardTitle className="font-mono text-sm">{entry.id}</CardTitle>
						{entry.isPrivate && (
							<Badge variant="secondary">
								<Lock className="size-3" />
								private
							</Badge>
						)}
						{entry.isSecret && <Badge variant="destructive">secret</Badge>}
						{entry.tags.map((tag) => (
							<Badge key={tag} variant="outline" className="font-mono">
								{tag}
							</Badge>
						))}
					</div>
					{isLong && (
						<Button
							type="button"
							variant="ghost"
							size="xs"
							onClick={() => setExpanded((v) => !v)}
							aria-expanded={expanded}
							className="shrink-0 text-muted-foreground hover:text-foreground"
						>
							{expanded ? (
								<>
									Show less
									<ChevronUp className="size-3.5" />
								</>
							) : (
								<>
									Show more
									<ChevronDown className="size-3.5" />
								</>
							)}
						</Button>
					)}
				</div>
			</CardHeader>
			<CardContent className="space-y-2">
				<MarkdownView content={displayedContent} />
			</CardContent>
		</Card>
	);
}

export function LoreTab({
	lore,
	search,
	onSearchChange,
}: {
	lore: ParsedBundle['lore'];
	search: string;
	onSearchChange: (value: string) => void;
}) {
	const q = search.trim().toLowerCase();
	const filtered = q
		? lore.filter(
				(entry) =>
					entry.id.toLowerCase().includes(q) ||
					entry.content.toLowerCase().includes(q) ||
					entry.tags.some((t) => t.toLowerCase().includes(q)),
			)
		: lore;

	return (
		<div className="space-y-4">
			<div className="relative max-w-sm">
				<Search className="size-4 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
				<Input
					value={search}
					onChange={(e) => onSearchChange(e.target.value)}
					placeholder="Search lore entries..."
					className="pl-8"
				/>
			</div>

			{filtered.length === 0 ? (
				<Alert>
					<BookOpen className="size-4" />
					<AlertDescription>
						{search ? 'No matching lore entries.' : 'No lore entries.'}
					</AlertDescription>
				</Alert>
			) : (
				<div className="space-y-3">
					{filtered.map((entry) => (
						<LoreCard key={entry.id} entry={entry} />
					))}
				</div>
			)}
		</div>
	);
}
