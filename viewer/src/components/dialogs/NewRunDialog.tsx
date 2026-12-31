import type {
	ActiveRunState,
	PublicAppConfig,
	ThinkingLevel,
	WorldSummary,
} from '@alice/shared';
import { Alert, AlertDescription } from '@alice/shared/components/ui/alert';
import { Button } from '@alice/shared/components/ui/button';
import {
	Dialog,
	DialogContent,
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
import { Textarea } from '@alice/shared/components/ui/textarea';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
	AlertCircle,
	ChevronDown,
	ChevronRight,
	Loader2,
	Play,
	Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { RunModelFields } from '@/components/run/RunModelFields';
import { startRun } from '@/lib/api';

export interface NewRunInitialValues {
	world?: string | null;
	prompt?: string;
	model?: string;
	worldModel?: string;
	decisionModel?: string;
	thinking?: ThinkingLevel;
	isRerun?: boolean;
}

export function NewRunDialog({
	open,
	onOpenChange,
	worlds,
	config,
	initialValues,
	activeRun,
	onRunStarted,
	onOpenActiveRun,
	onGoToWorlds,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	worlds: WorldSummary[];
	config?: PublicAppConfig;
	initialValues: NewRunInitialValues | null;
	activeRun: ActiveRunState | null;
	onRunStarted: (runId: string) => void;
	onOpenActiveRun: (runId: string) => void;
	onGoToWorlds: () => void;
}) {
	const queryClient = useQueryClient();
	const enchantedWorlds = useMemo(
		() => worlds.filter((w) => w.hasBundle),
		[worlds],
	);

	const [world, setWorld] = useState<string>(
		initialValues?.world ?? enchantedWorlds[0]?.name ?? '',
	);
	const [missingWorldName, setMissingWorldName] = useState<string | null>(null);
	const [prompt, setPrompt] = useState('');
	const [model, setModel] = useState('');
	const [worldModel, setWorldModel] = useState('');
	const [decisionModel, setDecisionModel] = useState('');
	const [thinking, setThinking] = useState<ThinkingLevel | ''>('');
	const [showAdvanced, setShowAdvanced] = useState(false);
	const wasOpenRef = useRef(false);

	useEffect(() => {
		const justOpened = open && !wasOpenRef.current;
		wasOpenRef.current = open;
		if (!open) return;

		if (justOpened) {
			const initWorld = initialValues?.world;
			if (initWorld && enchantedWorlds.some((w) => w.name === initWorld)) {
				setWorld(initWorld);
				setMissingWorldName(null);
			} else if (initWorld && initialValues?.isRerun) {
				setWorld('');
				setMissingWorldName(initWorld);
			} else {
				setMissingWorldName(null);
				if (
					enchantedWorlds.length > 0 &&
					!enchantedWorlds.some((w) => w.name === world)
				) {
					setWorld(enchantedWorlds[0]?.name ?? '');
				}
			}
			setPrompt(initialValues?.prompt ?? '');
			setModel(initialValues?.model ?? '');
			setWorldModel(initialValues?.worldModel ?? '');
			setDecisionModel(initialValues?.decisionModel ?? '');
			setThinking(initialValues?.thinking ?? '');
			setShowAdvanced(Boolean(initialValues?.isRerun));
			return;
		}

		if (
			!missingWorldName &&
			enchantedWorlds.length > 0 &&
			!enchantedWorlds.some((w) => w.name === world)
		) {
			setWorld(enchantedWorlds[0]?.name ?? '');
		}
	}, [open, initialValues, enchantedWorlds, world, missingWorldName]);

	const hasActiveRun =
		activeRun !== null &&
		activeRun.status !== 'ended' &&
		activeRun.status !== 'error';

	const startMutation = useMutation({
		mutationFn: () =>
			startRun({
				world,
				prompt: prompt.trim() || undefined,
				model: model.trim() || undefined,
				worldModel: worldModel.trim() || undefined,
				decisionModel: decisionModel.trim() || undefined,
				thinking: thinking || undefined,
			}),
		onSuccess: async (state) => {
			await queryClient.refetchQueries({ queryKey: ['runs'] });
			onOpenChange(false);
			onRunStarted(state.runId);
		},
	});

	const canSubmit = !hasActiveRun && !startMutation.isPending && Boolean(world);

	const handleSubmit = (e?: React.FormEvent) => {
		e?.preventDefault();
		if (!canSubmit) return;
		startMutation.mutate();
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>
						{initialValues?.isRerun ? 'Re-run From Scratch' : 'New Run'}
					</DialogTitle>
				</DialogHeader>

				{hasActiveRun && activeRun && (
					<Alert>
						<AlertCircle className="size-4" />
						<AlertDescription className="flex flex-wrap items-center justify-between gap-2">
							<span>
								Run <code className="font-mono text-xs">{activeRun.runId}</code>{' '}
								is {activeRun.status}. End it before starting another.
							</span>
							<Button
								size="sm"
								variant="outline"
								onClick={() => {
									onOpenChange(false);
									onOpenActiveRun(activeRun.runId);
								}}
							>
								Open run
							</Button>
						</AlertDescription>
					</Alert>
				)}

				{enchantedWorlds.length === 0 ? (
					<div className="space-y-4">
						<p className="text-sm text-muted-foreground">
							No enchanted worlds yet. Enchant a world before starting a run.
						</p>
						<DialogFooter>
							<Button variant="outline" onClick={() => onOpenChange(false)}>
								Cancel
							</Button>
							<Button
								onClick={() => {
									onOpenChange(false);
									onGoToWorlds();
								}}
							>
								<Sparkles className="size-4" />
								Go to Worlds
							</Button>
						</DialogFooter>
					</div>
				) : (
					<form onSubmit={handleSubmit} className="space-y-4">
						{missingWorldName && !world && (
							<Alert>
								<AlertCircle className="size-4" />
								<AlertDescription className="text-xs">
									Original world{' '}
									<code className="font-mono">{missingWorldName}</code> is not
									available. Select an enchanted world to continue.
								</AlertDescription>
							</Alert>
						)}
						<div className="space-y-1.5">
							<Label htmlFor="new-run-world">World</Label>
							<Select
								value={world}
								onValueChange={(v) => {
									if (v) {
										setWorld(v);
										setMissingWorldName(null);
									}
								}}
							>
								<SelectTrigger id="new-run-world" className="w-full text-xs">
									<SelectValue placeholder="Select a world">
										{enchantedWorlds.find((w) => w.name === world)?.title ??
											world}
									</SelectValue>
								</SelectTrigger>
								<SelectContent>
									{enchantedWorlds.map((w) => (
										<SelectItem key={w.name} value={w.name} className="text-xs">
											{w.title}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>

						<div className="space-y-1.5">
							<Label htmlFor="new-run-prompt" className="text-xs">
								Initial Prompt (optional)
							</Label>
							<Textarea
								id="new-run-prompt"
								value={prompt}
								onChange={(e) => setPrompt(e.target.value)}
								placeholder="Leave empty to boot into interactive chat..."
								rows={3}
								className="text-xs resize-y"
							/>
						</div>

						<div>
							<button
								type="button"
								aria-expanded={showAdvanced}
								onClick={() => setShowAdvanced((v) => !v)}
								className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
							>
								{showAdvanced ? (
									<ChevronDown className="size-3.5" />
								) : (
									<ChevronRight className="size-3.5" />
								)}
								Model overrides
							</button>

							{showAdvanced && (
								<div className="mt-2.5 rounded-lg border bg-muted/25 p-3">
									<RunModelFields
										mode="new-run"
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
								</div>
							)}
						</div>

						{startMutation.isError && (
							<Alert variant="destructive">
								<AlertCircle className="size-4" />
								<AlertDescription>
									{startMutation.error instanceof Error
										? startMutation.error.message
										: String(startMutation.error)}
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
								{startMutation.isPending ? (
									<Loader2 className="size-4 animate-spin" />
								) : (
									<Play className="size-4" />
								)}
								{initialValues?.isRerun ? 'Start Re-run' : 'Start Run'}
							</Button>
						</DialogFooter>
					</form>
				)}
			</DialogContent>
		</Dialog>
	);
}
