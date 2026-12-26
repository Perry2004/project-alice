import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
	AlertCircle,
	ChevronDown,
	ChevronRight,
	Loader2,
	Play,
	SlidersHorizontal,
	Sparkles,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { startRun } from '@/lib/api';
import {
	type ActiveRunState,
	type PublicAppConfig,
	THINKING_LEVELS,
	type ThinkingLevel,
	type WorldSummary,
} from '@/lib/types';

export function NewRunView({
	worlds,
	config,
	initialWorld,
	activeRun,
	onRunStarted,
	onOpenActiveRun,
	onGoToWorlds,
}: {
	worlds: WorldSummary[];
	config: PublicAppConfig | undefined;
	initialWorld: string | null;
	activeRun: ActiveRunState | null;
	onRunStarted: (runId: string) => void;
	onOpenActiveRun: (runId: string) => void;
	onGoToWorlds: () => void;
}) {
	const queryClient = useQueryClient();
	const enrichedWorlds = worlds.filter((w) => w.hasBundle);

	const [world, setWorld] = useState<string>(
		initialWorld ?? config?.world ?? enrichedWorlds[0]?.name ?? '',
	);
	const [prompt, setPrompt] = useState('');
	const [showOverrides, setShowOverrides] = useState(false);
	const [model, setModel] = useState('');
	const [worldModel, setWorldModel] = useState('');
	const [decisionModel, setDecisionModel] = useState('');
	const [thinking, setThinking] = useState<ThinkingLevel | '__default__'>(
		'__default__',
	);

	useEffect(() => {
		if (initialWorld && enrichedWorlds.some((w) => w.name === initialWorld)) {
			setWorld(initialWorld);
			return;
		}
		if (!world && enrichedWorlds.length > 0) {
			const preferred =
				config?.world && enrichedWorlds.some((w) => w.name === config.world)
					? config.world
					: (enrichedWorlds[0]?.name ?? '');
			setWorld(preferred);
		}
	}, [initialWorld, enrichedWorlds, config?.world, world]);

	const hasActiveRun =
		activeRun !== null &&
		activeRun.status !== 'ended' &&
		activeRun.status !== 'error';

	const startMutation = useMutation({
		mutationFn: () =>
			startRun({
				world,
				prompt: prompt.trim(),
				model: model.trim() || undefined,
				worldModel: worldModel.trim() || undefined,
				decisionModel: decisionModel.trim() || undefined,
				thinking: thinking === '__default__' ? undefined : thinking,
			}),
		onSuccess: (state) => {
			void queryClient.invalidateQueries({ queryKey: ['runs'] });
			onRunStarted(state.runId);
		},
	});

	const canSubmit =
		!hasActiveRun &&
		!startMutation.isPending &&
		Boolean(world) &&
		prompt.trim().length > 0;

	const handleSubmit = (e?: React.FormEvent) => {
		e?.preventDefault();
		if (!canSubmit) return;
		startMutation.mutate();
	};

	return (
		<ScrollArea className="h-full">
			<div className="max-w-2xl mx-auto px-6 py-10 space-y-6">
				<div className="space-y-1">
					<h1 className="text-xl font-semibold tracking-tight">New Run</h1>
					<p className="text-sm text-muted-foreground">
						Boots a Gondolin VM in the selected world and starts a multi-turn
						agent session.
					</p>
				</div>

				{hasActiveRun && activeRun && (
					<Alert>
						<AlertCircle className="size-4" />
						<AlertDescription className="flex flex-wrap items-center justify-between gap-2">
							<span>
								Session{' '}
								<code className="font-mono text-xs">{activeRun.runId}</code> is
								currently {activeRun.status}. End it before starting a new VM.
							</span>
							<Button
								size="sm"
								variant="outline"
								onClick={() => onOpenActiveRun(activeRun.runId)}
							>
								Open active session
							</Button>
						</AlertDescription>
					</Alert>
				)}

				{enrichedWorlds.length === 0 ? (
					<Card>
						<CardHeader>
							<CardTitle className="text-base">
								No enriched worlds yet
							</CardTitle>
							<CardDescription>
								A world needs a compiled bundle before you can boot a VM in it.
							</CardDescription>
						</CardHeader>
						<CardContent>
							<Button onClick={onGoToWorlds}>
								<Sparkles className="size-4" />
								Go to Worlds to enrich one
							</Button>
						</CardContent>
					</Card>
				) : (
					<Card>
						<CardContent className="pt-6">
							<form onSubmit={handleSubmit} className="space-y-5">
								<div className="space-y-1.5">
									<Label>World</Label>
									<Select
										value={world}
										onValueChange={(v) => {
											if (v) setWorld(v);
										}}
									>
										<SelectTrigger className="w-full font-mono text-xs">
											<SelectValue placeholder="Select an enriched world" />
										</SelectTrigger>
										<SelectContent>
											{enrichedWorlds.map((w) => (
												<SelectItem
													key={w.name}
													value={w.name}
													className="font-mono text-xs"
												>
													{w.title} ({w.name})
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>

								<div className="space-y-1.5">
									<Label htmlFor="new-run-prompt">Initial Prompt</Label>
									<Textarea
										id="new-run-prompt"
										value={prompt}
										onChange={(e) => setPrompt(e.target.value)}
										onKeyDown={(e) => {
											if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
												e.preventDefault();
												handleSubmit();
											}
										}}
										placeholder="Ask the agent to explore, check local files, browse the world..."
										rows={5}
										className="resize-y"
									/>
									<div className="text-[11px] text-muted-foreground">
										Press Cmd/Ctrl + Enter to boot VM and send.
									</div>
								</div>

								<div className="rounded-lg border">
									<button
										type="button"
										onClick={() => setShowOverrides((v) => !v)}
										className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
									>
										<span className="inline-flex items-center gap-1.5">
											<SlidersHorizontal className="size-3.5" />
											Model & Thinking Overrides
										</span>
										{showOverrides ? (
											<ChevronDown className="size-3.5" />
										) : (
											<ChevronRight className="size-3.5" />
										)}
									</button>
									{showOverrides && (
										<div className="grid grid-cols-1 gap-3 border-t p-3 sm:grid-cols-2">
											<div className="space-y-1">
												<Label className="text-xs">Agent Model</Label>
												<Input
													value={model}
													onChange={(e) => setModel(e.target.value)}
													placeholder={config?.model || 'Default from .env'}
													className="font-mono text-xs"
												/>
											</div>
											<div className="space-y-1">
												<Label className="text-xs">World Model</Label>
												<Input
													value={worldModel}
													onChange={(e) => setWorldModel(e.target.value)}
													placeholder={
														config?.worldModel || 'Default from .env'
													}
													className="font-mono text-xs"
												/>
											</div>
											<div className="space-y-1">
												<Label className="text-xs">Decision Model</Label>
												<Input
													value={decisionModel}
													onChange={(e) => setDecisionModel(e.target.value)}
													placeholder={
														config?.decisionModel || 'Default from .env'
													}
													className="font-mono text-xs"
												/>
											</div>
											<div className="space-y-1">
												<Label className="text-xs">Thinking</Label>
												<Select
													value={thinking}
													onValueChange={(v) => {
														if (v)
															setThinking(v as ThinkingLevel | '__default__');
													}}
												>
													<SelectTrigger className="w-full font-mono text-xs">
														<SelectValue />
													</SelectTrigger>
													<SelectContent>
														<SelectItem value="__default__" className="text-xs">
															Default ({config?.thinking ?? 'off'})
														</SelectItem>
														{THINKING_LEVELS.map((lvl) => (
															<SelectItem
																key={lvl}
																value={lvl}
																className="font-mono text-xs"
															>
																{lvl}
															</SelectItem>
														))}
													</SelectContent>
												</Select>
											</div>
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

								<div className="flex justify-end">
									<Button type="submit" disabled={!canSubmit}>
										{startMutation.isPending ? (
											<Loader2 className="size-4 animate-spin" />
										) : (
											<Play className="size-4" />
										)}
										Boot VM & Start Run
									</Button>
								</div>
							</form>
						</CardContent>
					</Card>
				)}
			</div>
		</ScrollArea>
	);
}
