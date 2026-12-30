import type { EnchantTrace, LiveEnchantSnapshot } from '@alice/shared';
import {
	cn,
	formatDuration,
	formatIsoShort,
	formatNumber,
	MarkdownView,
} from '@alice/shared';
import { Badge } from '@alice/shared/components/ui/badge';
import { Button } from '@alice/shared/components/ui/button';
import { Card, CardContent } from '@alice/shared/components/ui/card';
import { Label } from '@alice/shared/components/ui/label';
import { Separator } from '@alice/shared/components/ui/separator';
import { Switch } from '@alice/shared/components/ui/switch';
import { Trace } from '@alice/shared/components/ui/trace';
import { Brain, Clock, Cpu, FileText, Loader2 } from 'lucide-react';
import { useUiStore } from '@/lib/store';
import { CollapsibleTextRow } from './CollapsibleTextRow.tsx';
import { EnchantEventItem } from './EnchantEventItem.tsx';

function resolveStatusBadge(trace: EnchantTrace | null): {
	label: string;
	variant: 'secondary' | 'destructive' | 'outline';
} {
	if (!trace) return { label: 'Running', variant: 'secondary' };
	if (trace.status === 'error') {
		return { label: 'Error', variant: 'destructive' };
	}
	if (trace.status === 'incomplete') {
		return { label: 'Incomplete', variant: 'outline' };
	}
	if (trace.auditPassed === false) {
		return { label: 'Review warnings', variant: 'outline' };
	}
	return { label: 'Passed', variant: 'secondary' };
}

export function EnchantView({
	trace,
	live,
}: {
	trace: EnchantTrace | null;
	live?: LiveEnchantSnapshot | null;
}) {
	const showThinking = useUiStore((s) => s.enchantShowThinking);
	const setShowThinking = useUiStore((s) => s.setEnchantShowThinking);
	const showTools = useUiStore((s) => s.enchantShowTools);
	const setShowTools = useUiStore((s) => s.setEnchantShowTools);
	const expandAll = useUiStore((s) => s.enchantExpandAll);
	const toggleExpandAll = useUiStore((s) => s.toggleEnchantExpandAll);

	const statusBadge = resolveStatusBadge(trace);

	return (
		<div className="space-y-6">
			{trace && (
				<div className="space-y-3">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex flex-wrap items-center gap-2 text-xs font-mono text-muted-foreground">
							<Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
							<span className="inline-flex items-center gap-1.5 text-foreground">
								<Cpu className="size-3.5 text-muted-foreground" />
								{trace.model}
							</span>
							<span className="inline-flex items-center gap-1">
								<Brain className="size-3.5" />
								{trace.thinkingLevel}
							</span>
							{trace.timestamp && (
								<span className="inline-flex items-center gap-1">
									<Clock className="size-3.5" />
									{formatIsoShort(trace.timestamp)}
								</span>
							)}
						</div>

						<div className="flex flex-wrap items-center gap-2">
							<div className="inline-flex flex-wrap items-center gap-x-3 gap-y-1.5 min-h-8 rounded-md border border-input bg-background px-2.5 py-1 shadow-xs">
								<Label
									className={cn(
										'flex items-center gap-1.5 text-xs font-medium cursor-pointer select-none transition-colors',
										showThinking ? 'text-foreground' : 'text-muted-foreground',
									)}
								>
									<Switch
										size="sm"
										checked={showThinking}
										onCheckedChange={setShowThinking}
									/>
									Thinking
								</Label>
								<Label
									className={cn(
										'flex items-center gap-1.5 text-xs font-medium cursor-pointer select-none transition-colors',
										showTools ? 'text-foreground' : 'text-muted-foreground',
									)}
								>
									<Switch
										size="sm"
										checked={showTools}
										onCheckedChange={setShowTools}
									/>
									Tools
								</Label>
							</div>
							<Button
								variant={expandAll === true ? 'secondary' : 'outline'}
								size="sm"
								onClick={toggleExpandAll}
							>
								{expandAll === true ? 'Collapse All' : 'Expand All'}
							</Button>
						</div>
					</div>

					<Card size="sm">
						<CardContent className="flex-row flex-wrap items-center gap-x-5 gap-y-1.5 text-xs font-mono text-muted-foreground">
							{trace.elapsedMs !== null && (
								<div>
									Duration:{' '}
									<span className="text-foreground">
										{formatDuration(trace.elapsedMs)}
									</span>
								</div>
							)}
							<div>
								Steps:{' '}
								<span className="text-foreground">{trace.stepCount}</span>
							</div>
							<div>
								Tools:{' '}
								<span className="text-foreground">{trace.toolCallCount}</span>
							</div>
							<div>
								Reviews:{' '}
								<span className="text-foreground">{trace.auditCount}</span>
							</div>
							<div>
								Tokens:{' '}
								<span className="text-foreground">
									{formatNumber(trace.totalTokens)}
								</span>
							</div>
						</CardContent>
					</Card>
				</div>
			)}

			{trace && (trace.systemPrompt || trace.userPrompt) && (
				<Trace>
					{trace.systemPrompt && (
						<CollapsibleTextRow
							icon={<FileText />}
							title="System prompt"
							description={`${formatNumber(trace.systemPrompt.length)} chars`}
							content={trace.systemPrompt}
							markdown={false}
							forceExpanded={expandAll}
						/>
					)}
					{trace.userPrompt && (
						<CollapsibleTextRow
							icon={<FileText />}
							title="Source prompt"
							description={`${formatNumber(trace.userPrompt.length)} chars`}
							content={trace.userPrompt}
							markdown={false}
							forceExpanded={expandAll}
						/>
					)}
				</Trace>
			)}

			{trace?.events.map((ev, idx) => (
				<EnchantEventItem
					key={ev.id}
					event={ev}
					index={idx}
					showThinking={showThinking}
					showTools={showTools}
					expandAll={expandAll}
				/>
			))}

			{live && (
				<section className="space-y-3">
					{(trace?.events.length ?? 0) > 0 && <Separator className="mb-5" />}
					{((showThinking && live.thinking) || live.text) && (
						<Trace className="gap-2">
							{showThinking && live.thinking && (
								<Card className="bg-muted/30">
									<CardContent className="space-y-1.5 py-3">
										<div className="flex items-center gap-1.5 text-xs font-mono text-muted-foreground">
											<Brain className="size-3.5" />
											Thinking...
										</div>
										<div className="text-xs text-muted-foreground whitespace-pre-wrap font-mono max-h-60 overflow-y-auto">
											{live.thinking}
										</div>
									</CardContent>
								</Card>
							)}
							{live.text && (
								<Card className="mt-1">
									<CardContent>
										<MarkdownView content={live.text} />
									</CardContent>
								</Card>
							)}
						</Trace>
					)}

					<div className="flex items-center gap-2 text-xs font-mono text-muted-foreground">
						<Loader2 className="size-3.5 animate-spin text-foreground" />
						<span className="font-semibold text-foreground">
							{showTools && live.pendingTool
								? live.pendingTool
								: 'Enchanting...'}
						</span>
					</div>
				</section>
			)}
		</div>
	);
}
