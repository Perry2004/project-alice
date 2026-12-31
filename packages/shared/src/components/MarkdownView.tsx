import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '../lib/utils.ts';

interface MarkdownViewProps {
	content: string;
	className?: string;
}

export function MarkdownView({ content, className }: MarkdownViewProps) {
	return (
		<div className={cn('alice-md', className)}>
			<ReactMarkdown
				remarkPlugins={[remarkGfm]}
				components={{
					img: ({ alt }) => <span>{alt ?? 'Image'}</span>,
					a: ({ href, children, title }) => (
						<a
							href={href}
							target="_blank"
							rel="noopener noreferrer"
							title={title}
						>
							{children}
						</a>
					),
				}}
			>
				{content}
			</ReactMarkdown>
		</div>
	);
}
