import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Loader2, Play, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select';
import { startRun } from '@/lib/api';
import type { ActiveRunState, WorldSummary } from '@/lib/types';

export function NewRunDialog({
	open,
	onOpenChange,
	worlds,
	initialWorld,
	activeRun,
	onRunStarted,
	onOpenActiveRun,
	onGoToWorlds,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	worlds: WorldSummary[];
	initialWorld: string | null;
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
		initialWorld ?? enchantedWorlds[0]?.name ?? '',
	);
	const wasOpenRef = useRef(false);

	useEffect(() => {
		const justOpened = open && !wasOpenRef.current;
		wasOpenRef.current = open;
		if (!open) return;

		if (justOpened) {
			if (
				initialWorld &&
				enchantedWorlds.some((w) => w.name === initialWorld)
			) {
				setWorld(initialWorld);
			} else if (
				enchantedWorlds.length > 0 &&
				!enchantedWorlds.some((w) => w.name === world)
			) {
				setWorld(enchantedWorlds[0]?.name ?? '');
			}
			return;
		}

		if (
			enchantedWorlds.length > 0 &&
			!enchantedWorlds.some((w) => w.name === world)
		) {
			setWorld(enchantedWorlds[0]?.name ?? '');
		}
	}, [open, initialWorld, enchantedWorlds, world]);

	const hasActiveRun =
		activeRun !== null &&
		activeRun.status !== 'ended' &&
		activeRun.status !== 'error';

	const startMutation = useMutation({
		mutationFn: () => startRun({ world }),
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
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>New Run</DialogTitle>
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
						<div className="space-y-1.5">
							<Label>World</Label>
							<Select
								value={world}
								onValueChange={(v) => {
									if (v) setWorld(v);
								}}
							>
								<SelectTrigger className="w-full text-xs">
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
							<Button type="submit" disabled={!canSubmit}>
								{startMutation.isPending ? (
									<Loader2 className="size-4 animate-spin" />
								) : (
									<Play className="size-4" />
								)}
								Start Run
							</Button>
						</DialogFooter>
					</form>
				)}
			</DialogContent>
		</Dialog>
	);
}
