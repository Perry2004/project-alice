import { Code2, Eye, Globe } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useIsDarkTheme } from '../../hooks/use-dark-theme.ts';
import { cn } from '../../lib/utils.ts';
import { CodeBlock } from '../CodeBlock.tsx';
import { Badge } from '../ui/badge.tsx';
import { Card } from '../ui/card.tsx';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs.tsx';
import previewBaseCss from './preview-base.css?raw';

interface HtmlPreviewProps {
	html: string;
	url?: string;
	title?: string;
	defaultMode?: 'preview' | 'source';
	heightClass?: string;
	badge?: string;
}

const CSP_CONTENT =
	"default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";

function preparePreviewDocument(
	html: string,
	isDark: boolean,
): { srcDoc: string; textLength: number } {
	const doc = new DOMParser().parseFromString(html, 'text/html');

	// The preview is offline. Remove references the sandbox would block, keeping
	// inline artwork, local SVG fragments and the unmodified HTML in Source.
	for (const node of doc.querySelectorAll(
		'script, link, base, iframe, frame, embed, object, source, meta[http-equiv="refresh" i]',
	)) {
		node.remove();
	}
	for (const image of doc.querySelectorAll('img')) {
		image.removeAttribute('srcset');
		if (!image.getAttribute('src')?.trim().startsWith('data:')) {
			image.replaceWith(doc.createTextNode(image.alt));
		}
	}
	for (const el of doc.querySelectorAll('svg use, svg image')) {
		const ref = el.getAttribute('href') ?? el.getAttribute('xlink:href');
		if (ref && !ref.startsWith('#') && !ref.startsWith('data:')) el.remove();
	}
	for (const media of doc.querySelectorAll('audio, video, track')) {
		media.removeAttribute('src');
		media.removeAttribute('poster');
	}

	const meta = doc.createElement('meta');
	meta.setAttribute('http-equiv', 'Content-Security-Policy');
	meta.setAttribute('content', CSP_CONTENT);

	// A captured page may specify dark ink and rely on the browser's default
	// white canvas. Only apply the viewer's dark palette to unstyled documents.
	const styled = doc.querySelector('style, html[style], body[style]');
	const scheme = isDark && !styled ? 'dark' : 'light';
	const style = doc.createElement('style');
	style.textContent = `@layer base { :root { color-scheme: ${scheme}; } }\n${previewBaseCss}`;

	doc.head.prepend(meta, style);

	const clone = doc.body.cloneNode(true) as HTMLElement;
	for (const el of clone.querySelectorAll('style, script, noscript, svg')) {
		el.remove();
	}
	const textLength = (clone.textContent ?? '')
		.replace(/\s+/g, ' ')
		.trim().length;

	return {
		srcDoc: `<!doctype html>${doc.documentElement.outerHTML}`,
		textLength,
	};
}

function inferHeightClass(textLength: number): string {
	if (textLength < 350) return 'h-56';
	if (textLength < 1100) return 'h-76';
	return 'h-96';
}

export function HtmlPreview({
	html,
	url,
	title,
	defaultMode = 'preview',
	heightClass,
	badge,
}: HtmlPreviewProps) {
	const [mode, setMode] = useState<'preview' | 'source'>(defaultMode);
	const isDark = useIsDarkTheme();
	const { srcDoc, textLength } = useMemo(
		() => preparePreviewDocument(html, isDark),
		[html, isDark],
	);
	const resolvedHeightClass = heightClass ?? inferHeightClass(textLength);

	return (
		<Card className="@container gap-0 py-0 overflow-hidden">
			<div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-4 py-2">
				<div className="flex min-w-0 items-center gap-2 @max-[28rem]:w-full @[28rem]:flex-1">
					<Globe className="size-3.5 text-muted-foreground shrink-0" />
					<span title={url ?? title} className="font-mono text-xs truncate">
						{url ?? title ?? 'HTML Document'}
					</span>
					{title && url && (
						<span className="text-xs text-muted-foreground truncate hidden sm:inline">
							· {title}
						</span>
					)}
					{badge && (
						<Badge variant="outline" className="font-mono text-[11px] shrink-0">
							{badge}
						</Badge>
					)}
				</div>
				<Tabs
					value={mode}
					onValueChange={(v) => setMode(v as 'preview' | 'source')}
					className="shrink-0"
				>
					<TabsList>
						<TabsTrigger value="preview">
							<Eye className="size-3.5" />
							Preview
						</TabsTrigger>
						<TabsTrigger value="source">
							<Code2 className="size-3.5" />
							Source
						</TabsTrigger>
					</TabsList>
				</Tabs>
			</div>
			{mode === 'preview' ? (
				<iframe
					title={title ?? url ?? 'Sandboxed HTML preview'}
					srcDoc={srcDoc}
					sandbox=""
					className={cn('w-full bg-card block border-0', resolvedHeightClass)}
				/>
			) : (
				<CodeBlock
					code={html}
					language="html"
					defaultWrap={true}
					maxHeightClass="max-h-90"
					className="border-0 rounded-none"
				/>
			)}
		</Card>
	);
}
