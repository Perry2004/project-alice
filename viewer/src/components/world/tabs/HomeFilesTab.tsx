import type { ParsedBundle } from '@alice/shared';
import { CodeBlock, formatIsoShort } from '@alice/shared';
import { Alert, AlertDescription } from '@alice/shared/components/ui/alert';
import { Badge } from '@alice/shared/components/ui/badge';
import { Card } from '@alice/shared/components/ui/card';
import { Folder, FolderOpen } from 'lucide-react';

const EXT_TO_LANG: Record<string, string> = {
	json: 'json',
	yaml: 'yaml',
	yml: 'yaml',
	md: 'markdown',
	sh: 'bash',
	ts: 'typescript',
	tsx: 'typescript',
	js: 'javascript',
	html: 'html',
};

function inferHomeFileLanguage(name: string): string {
	const base = name.split('/').pop() ?? name;
	const dot = base.lastIndexOf('.');
	const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
	return EXT_TO_LANG[ext] ?? 'plaintext';
}

export function HomeFilesTab({ files }: { files: ParsedBundle['homeFiles'] }) {
	if (files.length === 0) {
		return (
			<Alert>
				<FolderOpen className="size-4" />
				<AlertDescription>No guest home files.</AlertDescription>
			</Alert>
		);
	}

	return (
		<div className="space-y-4">
			{files.map((file) => {
				const isDir = file.name.endsWith('/');
				return (
					<Card key={file.path} className="gap-0 py-0 overflow-hidden">
						<div
							className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-muted/40 text-xs ${isDir ? '' : 'border-b'}`}
						>
							<span className="flex min-w-0 items-center gap-2 font-mono font-medium">
								{isDir && (
									<Folder className="size-3.5 shrink-0 text-muted-foreground" />
								)}
								<span className="break-all">{file.path}</span>
								{isDir && (
									<Badge variant="outline" className="text-[10px] font-sans">
										{files.some(
											(other) =>
												other !== file && other.name.startsWith(file.name),
										)
											? 'dir'
											: 'empty dir'}
									</Badge>
								)}
							</span>
							<span className="font-mono text-muted-foreground">
								mtime: {formatIsoShort(file.asOf)}
							</span>
						</div>
						{!isDir && (
							<CodeBlock
								code={file.text}
								language={inferHomeFileLanguage(file.name)}
								defaultWrap={true}
								className="border-0 rounded-none"
							/>
						)}
					</Card>
				);
			})}
		</div>
	);
}
