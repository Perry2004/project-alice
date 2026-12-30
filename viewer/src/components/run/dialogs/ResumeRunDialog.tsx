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
import { Input } from '@alice/shared/components/ui/input';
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

		setModel(trace.meta?.model || trace.model || config?.model || '');
		setWorldModel(trace.meta?.worldModel || config?.worldModel || '');
		setDecisionModel(trace.meta?.decisionModel || config?.decisionModel || '');
		setThinking(
			coerceThinking(
				trace.meta?.thinking ?? trace.thinkingLevel ?? config?.thinking,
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
			<DialogContent className="sm:max-w-md">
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

					<div className="grid grid-cols-2 gap-3">
						<div className="space-y-1.5">
							<Label htmlFor="resume-model" className="text-xs">
								Agent Model
							</Label>
							<Input
								id="resume-model"
								value={model}
								onChange={(e) => setModel(e.target.value)}
								placeholder={config?.model || 'default'}
								className="h-8 text-xs font-mono"
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="resume-thinking" className="text-xs">
								Thinking
							</Label>
							<Select
								value={thinking}
								onValueChange={(v) => {
									if (v) setThinking(v as ThinkingLevel);
								}}
							>
								<SelectTrigger
									id="resume-thinking"
									className="w-full h-8 text-xs"
								>
									<SelectValue>{thinking}</SelectValue>
								</SelectTrigger>
								<SelectContent>
									{THINKING_LEVELS.map((lvl) => (
										<SelectItem key={lvl} value={lvl} className="text-xs">
											{lvl}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					</div>

					<div className="grid grid-cols-2 gap-3">
						<div className="space-y-1.5">
							<Label htmlFor="resume-world-model" className="text-xs">
								World Model
							</Label>
							<Input
								id="resume-world-model"
								value={worldModel}
								onChange={(e) => setWorldModel(e.target.value)}
								placeholder={config?.worldModel || 'default'}
								className="h-8 text-xs font-mono"
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="resume-decision-model" className="text-xs">
								Decision Model
							</Label>
							<Input
								id="resume-decision-model"
								value={decisionModel}
								onChange={(e) => setDecisionModel(e.target.value)}
								placeholder={config?.decisionModel || 'same as agent'}
								className="h-8 text-xs font-mono"
							/>
						</div>
					</div>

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
						<Button type="submit" disabled={!canSubmit}>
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
