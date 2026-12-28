import { FolderOpen } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import type { ParsedBundle } from '@/lib/types';
import { formatIsoShort } from '@/lib/utils';
import { CodeBlock } from '../../CodeBlock.tsx';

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
	const ext = name.toLowerCase().split('.').pop() ?? '';
	return EXT_TO_LANG[ext] ?? 'plaintext';
}

export function HomeFilesTab({ files }: { files: ParsedBundle['homeFiles'] }) {
	if (files.length === 0) {
		return (
			<Alert>
				<FolderOpen className="size-4" />
				<AlertDescription>
					No <code className="font-mono">/home/alice</code> files.
				</AlertDescription>
			</Alert>
		);
	}

	return (
		<div className="space-y-4">
			{files.map((file) => (
				<Card key={file.path} className="gap-0 py-0 overflow-hidden">
					<div className="flex items-center justify-between gap-2 px-4 py-3 border-b bg-muted/40 text-xs">
						<span className="font-mono font-medium">{file.path}</span>
						<span className="font-mono text-muted-foreground">
							mtime: {formatIsoShort(file.asOf)}
						</span>
					</div>
					<CodeBlock
						code={file.text}
						language={inferHomeFileLanguage(file.name)}
						defaultWrap={true}
						className="border-0 rounded-none"
					/>
				</Card>
			))}
		</div>
	);
}
