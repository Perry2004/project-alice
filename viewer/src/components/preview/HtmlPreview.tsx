import { Code2, Eye, Globe } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useUiStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import { CodeBlock } from '../CodeBlock.tsx';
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

	for (const script of doc.querySelectorAll('script')) {
		script.remove();
	}

	const meta = doc.createElement('meta');
	meta.setAttribute('http-equiv', 'Content-Security-Policy');
	meta.setAttribute('content', CSP_CONTENT);

	const style = doc.createElement('style');
	style.textContent = `:root { color-scheme: ${isDark ? 'dark' : 'light'}; }\n${previewBaseCss}`;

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
	const isDark = useUiStore((s) => s.resolvedTheme === 'dark');
	const { srcDoc, textLength } = useMemo(
		() => preparePreviewDocument(html, isDark),
		[html, isDark],
	);
	const resolvedHeightClass = heightClass ?? inferHeightClass(textLength);

	return (
		<Card className="gap-0 py-0 overflow-hidden">
			<div className="flex items-center justify-between gap-2 px-4 py-2 border-b bg-muted/40">
				<div className="flex items-center gap-2 min-w-0">
					<Globe className="size-3.5 text-muted-foreground shrink-0" />
					<span className="font-mono text-xs truncate">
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
