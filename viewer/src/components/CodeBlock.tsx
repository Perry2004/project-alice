import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import plaintext from 'highlight.js/lib/languages/plaintext';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import { Check, Copy, WrapText } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Toggle } from '@/components/ui/toggle';
import { cn } from '@/lib/utils';

hljs.registerLanguage('bash', bash);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('json', json);
hljs.registerLanguage('markdown', markdown);
hljs.registerLanguage('plaintext', plaintext);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('html', xml);
hljs.registerLanguage('yaml', yaml);

function renderHighlightedNodes(html: string): ReactNode[] {
	if (typeof DOMParser === 'undefined') return [html];
	const doc = new DOMParser().parseFromString(
		`<pre>${html}</pre>`,
		'text/html',
	);
	const root = doc.body.firstElementChild;
	if (!root) return [html];
	let keyCounter = 0;
	const convert = (node: ChildNode): ReactNode => {
		if (node.nodeType === Node.TEXT_NODE) {
			return node.textContent;
		}
		if (node.nodeType === Node.ELEMENT_NODE) {
			const el = node as HTMLElement;
			const key = `hl-${keyCounter++}`;
			const children = Array.from(el.childNodes).map(convert);
			return (
				<span key={key} className={el.className || undefined}>
					{children}
				</span>
			);
		}
		return null;
	};
	return Array.from(root.childNodes).map(convert);
}

interface CodeBlockProps {
	code: string;
	language?: string;
	maxHeightClass?: string;
	showWrapToggle?: boolean;
	defaultWrap?: boolean;
	className?: string;
}

export function CodeBlock({
	code,
	language = 'plaintext',
	maxHeightClass = 'max-h-105',
	showWrapToggle = true,
	defaultWrap = false,
	className,
}: CodeBlockProps) {
	const [copied, setCopied] = useState(false);
	const [wrap, setWrap] = useState(defaultWrap);

	const formattedCode = useMemo(() => {
		if (language === 'json') {
			try {
				return JSON.stringify(JSON.parse(code), null, 2);
			} catch {
				return code;
			}
		}
		return code;
	}, [code, language]);

	const highlightedNodes = useMemo(() => {
		if (language === 'plaintext' || formattedCode.length > 120_000) {
			return null;
		}
		try {
			const lang = hljs.getLanguage(language) ? language : 'plaintext';
			const html = hljs.highlight(formattedCode, { language: lang }).value;
			return renderHighlightedNodes(html);
		} catch {
			return null;
		}
	}, [formattedCode, language]);

	async function handleCopy() {
		try {
			await navigator.clipboard.writeText(formattedCode);
			setCopied(true);
			setTimeout(() => setCopied(false), 1500);
		} catch {
			// clipboard unavailable
		}
	}

	return (
		<div
			className={cn(
				'relative rounded-lg border bg-muted/30 overflow-hidden',
				className,
			)}
		>
			<div className="flex items-center justify-end gap-1.5 px-3 py-1.5 border-b bg-muted/50">
				{language !== 'plaintext' && (
					<Badge
						variant="outline"
						className="mr-auto font-mono text-[11px] uppercase"
					>
						{language}
					</Badge>
				)}
				{showWrapToggle && (
					<Toggle
						size="sm"
						pressed={wrap}
						onPressedChange={setWrap}
						className="h-7 px-2 text-xs"
						aria-label="Toggle line wrap"
					>
						<WrapText className="size-3.5" />
						Wrap
					</Toggle>
				)}
				<Button
					variant="ghost"
					size="xs"
					onClick={handleCopy}
					aria-label="Copy to clipboard"
				>
					{copied ? (
						<>
							<Check className="size-3.5" />
							Copied
						</>
					) : (
						<>
							<Copy className="size-3.5" />
							Copy
						</>
					)}
				</Button>
			</div>
			<pre
				className={cn(
					'p-3.5 text-xs font-mono leading-relaxed text-foreground overflow-auto',
					maxHeightClass,
					wrap ? 'whitespace-pre-wrap wrap-break-word' : 'whitespace-pre',
				)}
			>
				{highlightedNodes !== null ? (
					<code className="hljs">{highlightedNodes}</code>
				) : (
					<code>{formattedCode}</code>
				)}
			</pre>
		</div>
	);
}
