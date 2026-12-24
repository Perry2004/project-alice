import { Code2, Eye, Globe } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { CodeBlock } from './CodeBlock.tsx';

interface HtmlPreviewProps {
	html: string;
	url?: string;
	title?: string;
	defaultMode?: 'preview' | 'source';
	heightClass?: string;
	badge?: string;
}

const CSP_META = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">`;

function buildBaseStyle(isDark: boolean): string {
	const scheme = isDark ? 'dark' : 'light';
	const bg = isDark ? 'oklch(0.205 0 0)' : 'oklch(1 0 0)';
	const fg = isDark ? 'oklch(0.985 0 0)' : 'oklch(0.145 0 0)';
	const mutedFg = isDark ? 'oklch(0.708 0 0)' : 'oklch(0.556 0 0)';
	const mutedBg = isDark ? 'oklch(0.269 0 0)' : 'oklch(0.97 0 0)';
	const border = isDark ? 'oklch(1 0 0 / 12%)' : 'oklch(0.922 0 0)';
	const link = isDark ? 'oklch(0.87 0 0)' : 'oklch(0.205 0 0)';
	const linkUnderline = isDark ? 'oklch(0.556 0 0)' : 'oklch(0.708 0 0)';

	return `<style>@layer base {
  :root { color-scheme: ${scheme}; }
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    background: ${bg};
    color: ${fg};
  }
  body {
    font-family: "Inter Variable", -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    line-height: 1.6;
    margin: 0;
    padding: 18px 22px;
    font-size: 14px;
    overflow-wrap: anywhere;
  }
  img, table, pre { max-width: 100%; }
  h1 { font-size: 1.35rem; font-weight: 600; letter-spacing: -0.015em; margin: 0 0 0.5rem; }
  h2 { font-size: 1.1rem; font-weight: 600; letter-spacing: -0.01em; margin: 1rem 0 0.4rem; }
  h3 { font-size: 0.95rem; font-weight: 600; margin: 0.85rem 0 0.3rem; }
  p { margin: 0.5rem 0; }
  a { color: ${link}; text-decoration: underline; text-underline-offset: 3px; text-decoration-color: ${linkUnderline}; }
  time, small { color: ${mutedFg}; }
  header { border-bottom: 1px solid ${border}; padding-bottom: 0.5rem; margin-bottom: 0.75rem; }
  article { margin: 0.75rem 0; }
  ul, ol { padding-left: 1.25rem; margin: 0.5rem 0; }
  li { margin: 0.2rem 0; }
  code, pre { font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.85em; }
  code { background: ${mutedBg}; padding: 0.1em 0.35em; border-radius: 4px; }
  pre { background: ${mutedBg}; border: 1px solid ${border}; padding: 0.75rem 1rem; border-radius: 6px; overflow-x: auto; }
  pre code { background: transparent; padding: 0; }
  hr { border: 0; border-top: 1px solid ${border}; margin: 1rem 0; }
  table { border-collapse: collapse; width: 100%; margin: 0.75rem 0; }
  th, td { border: 1px solid ${border}; padding: 0.45rem 0.65rem; text-align: left; }
  th { background: ${mutedBg}; }
}</style>`;
}

function buildSrcDoc(html: string, isDark: boolean): string {
	const headInjection = `${CSP_META}${buildBaseStyle(isDark)}`;
	if (/<head(\s[^>]*)?>/i.test(html)) {
		return html.replace(
			/<head(\s[^>]*)?>/i,
			(match) => `${match}${headInjection}`,
		);
	}
	if (/<html(\s[^>]*)?>/i.test(html)) {
		return html.replace(
			/<html(\s[^>]*)?>/i,
			(match) => `${match}<head>${headInjection}</head>`,
		);
	}
	return `<!doctype html><html><head>${headInjection}</head><body>${html}</body></html>`;
}

function inferHeightClass(html: string): string {
	const textLength = html
		.replace(/<style[\s\S]*?<\/style>/gi, '')
		.replace(/<script[\s\S]*?<\/script>/gi, '')
		.replace(/<[^>]+>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim().length;
	if (textLength < 350) return 'h-56';
	if (textLength < 1100) return 'h-76';
	return 'h-96';
}

function useIsDarkTheme(): boolean {
	const [isDark, setIsDark] = useState<boolean>(() => {
		if (typeof document === 'undefined') return false;
		return document.documentElement.classList.contains('dark');
	});

	useEffect(() => {
		if (typeof document === 'undefined') return;
		const root = document.documentElement;
		const update = () => setIsDark(root.classList.contains('dark'));
		update();
		const observer = new MutationObserver(update);
		observer.observe(root, { attributes: true, attributeFilter: ['class'] });
		return () => observer.disconnect();
	}, []);

	return isDark;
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
	const srcDoc = useMemo(() => buildSrcDoc(html, isDark), [html, isDark]);
	const resolvedHeightClass = useMemo(
		() => heightClass ?? inferHeightClass(html),
		[heightClass, html],
	);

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
