import {
	type ActiveRunState,
	type PublicAppConfig,
	type RunTrace,
	THINKING_LEVELS,
	type ThinkingLevel,
} from '@alice/shared';
import { Alert, AlertDescription } from '@alice/shared/components/ui/alert';
import { Button } from '@alice/shared/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@alice/shared/components/ui/dialog';
import { Label } from '@alice/shared/components/ui/label';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@alice/shared/components/ui/select';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Loader2, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { RunModelFields } from '@/components/run/RunModelFields';
import { resumeRun } from '@/lib/api';

function coerceThinking(value: string | undefined): ThinkingLevel {
	if (value && (THINKING_LEVELS as readonly string[]).includes(value)) {
		return value as ThinkingLevel;
	}
	return 'low';
}

export function ResumeRunDialog({
	open,
	onOpenChange,
	trace,
	config,
	activeRun,
	onResumed,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	trace: RunTrace;
	config?: PublicAppConfig;
	activeRun: ActiveRunState | null;
	onResumed: () => void;
}) {
	const queryClient = useQueryClient();
	const [model, setModel] = useState('');
	const [worldModel, setWorldModel] = useState('');
	const [decisionModel, setDecisionModel] = useState('');
	const [thinking, setThinking] = useState<ThinkingLevel>('low');
	const [worldSource, setWorldSource] = useState<'snapshot' | 'latest'>(
		'snapshot',
	);
	const wasOpenRef = useRef(false);

	useEffect(() => {
		const justOpened = open && !wasOpenRef.current;
		wasOpenRef.current = open;
		if (!justOpened) return;

		setModel(
			trace.meta?.model || trace.model || config?.roles.agent.model || '',
		);
		setWorldModel(trace.meta?.worldModel || config?.roles.world.model || '');
		setDecisionModel(
			trace.meta?.decisionModel || config?.roles.decision.model || '',
		);
		setThinking(
			coerceThinking(
				trace.meta?.thinking ??
					trace.thinkingLevel ??
					config?.roles.agent.thinking ??
					config?.thinking,
			),
		);
		setWorldSource(trace.hasBundleSnapshot === false ? 'latest' : 'snapshot');
	}, [open, trace, config]);

	const hasOtherActiveRun =
		activeRun !== null &&
		activeRun.status !== 'ended' &&
		activeRun.status !== 'error' &&
		activeRun.runId !== trace.id;

	const resumeMutation = useMutation({
		mutationFn: () =>
			resumeRun(trace.id, {
				model: model.trim() || undefined,
				worldModel: worldModel.trim() || undefined,
				decisionModel: decisionModel.trim() || undefined,
				thinking,
				worldSource,
			}),
		onSuccess: async () => {
			await queryClient.refetchQueries({ queryKey: ['runs'] });
			await queryClient.refetchQueries({ queryKey: ['run', trace.id] });
			onOpenChange(false);
			onResumed();
		},
	});

	const canSubmit = !hasOtherActiveRun && !resumeMutation.isPending;

	const handleSubmit = (e?: React.FormEvent) => {
		e?.preventDefault();
		if (!canSubmit) return;
		resumeMutation.mutate();
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>Resume Session</DialogTitle>
					<DialogDescription className="text-xs">
						Re-boots this run&apos;s saved VM disk and world clock seamlessly.
					</DialogDescription>
				</DialogHeader>

				{hasOtherActiveRun && activeRun && (
					<Alert>
						<AlertCircle className="size-4" />
						<AlertDescription className="text-xs">
							Run <code className="font-mono">{activeRun.runId}</code> is{' '}
							{activeRun.status}. End it before resuming another session.
						</AlertDescription>
					</Alert>
				)}

				<form onSubmit={handleSubmit} className="space-y-3.5">
					<div className="space-y-1.5">
						<Label htmlFor="resume-world-source" className="text-xs">
							World Bundle
						</Label>
						<Select
							value={worldSource}
							onValueChange={(v) => {
								if (v === 'snapshot' || v === 'latest') setWorldSource(v);
							}}
						>
							<SelectTrigger
								id="resume-world-source"
								className="w-full text-xs"
							>
								<SelectValue>
									{worldSource === 'snapshot'
										? 'Saved snapshot (original world)'
										: 'Latest world bundle'}
								</SelectValue>
							</SelectTrigger>
							<SelectContent>
								<SelectItem
									value="snapshot"
									disabled={trace.hasBundleSnapshot === false}
									className="text-xs"
								>
									Saved snapshot (original world)
								</SelectItem>
								<SelectItem value="latest" className="text-xs">
									Latest world bundle
								</SelectItem>
							</SelectContent>
						</Select>
					</div>

					<RunModelFields
						mode="resume"
						config={config}
						model={model}
						setModel={setModel}
						worldModel={worldModel}
						setWorldModel={setWorldModel}
						decisionModel={decisionModel}
						setDecisionModel={setDecisionModel}
						thinking={thinking}
						setThinking={setThinking}
					/>

					{resumeMutation.isError && (
						<Alert variant="destructive">
							<AlertCircle className="size-4" />
							<AlertDescription className="text-xs">
								{resumeMutation.error instanceof Error
									? resumeMutation.error.message
									: String(resumeMutation.error)}
							</AlertDescription>
						</Alert>
					)}

					<DialogFooter>
						<Button
							type="button"
							variant="outline"
							onClick={() => onOpenChange(false)}
						>
							Cancel
						</Button>
						<Button variant="gilt" type="submit" disabled={!canSubmit}>
							{resumeMutation.isPending ? (
								<Loader2 className="size-4 animate-spin" />
							) : (
								<Play className="size-4" />
							)}
							Resume Session
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
