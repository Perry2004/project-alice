import type { ActiveRunState } from '@alice/shared';
import { formatUtcTimestamp } from '@alice/shared';
import { Alert, AlertDescription } from '@alice/shared/components/ui/alert';
import { Badge } from '@alice/shared/components/ui/badge';
import { Button } from '@alice/shared/components/ui/button';
import { Input } from '@alice/shared/components/ui/input';
import { Label } from '@alice/shared/components/ui/label';
import {
	Popover,
	PopoverContent,
	PopoverDescription,
	PopoverHeader,
	PopoverTitle,
	PopoverTrigger,
} from '@alice/shared/components/ui/popover';
import { Textarea } from '@alice/shared/components/ui/textarea';
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from '@alice/shared/components/ui/tooltip';
import { useMutation } from '@tanstack/react-query';
import { AlertCircle, Clock, FastForward, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { advanceRunTime } from '@/lib/api';

const QUICK_PRESETS = ['+30m', '+2h', '+1d', '+7d'] as const;

export function TimeJumpPopover({
	liveState,
	onTimeAdvanced,
}: {
	liveState: ActiveRunState;
	onTimeAdvanced: (next: ActiveRunState) => void;
}) {
	const [open, setOpen] = useState(false);
	const [timeInput, setTimeInput] = useState('+2h');
	const [note, setNote] = useState('');
	const [hostNowMs, setHostNowMs] = useState(() => Date.now());

	const isIdle = liveState.status === 'idle';
	const shouldTick =
		liveState.worldClockMs !== undefined &&
		liveState.worldClockSyncedAt !== undefined &&
		!liveState.vmPaused &&
		(liveState.status === 'idle' || liveState.status === 'running');

	useEffect(() => {
		if (!shouldTick) return;
		setHostNowMs(Date.now());
		const id = window.setInterval(() => setHostNowMs(Date.now()), 1000);
		return () => window.clearInterval(id);
	}, [shouldTick, liveState.worldClockMs, liveState.worldClockSyncedAt]);

	const liveClockMs =
		liveState.worldClockMs !== undefined
			? liveState.worldClockMs +
				(shouldTick && liveState.worldClockSyncedAt !== undefined
					? Math.max(0, hostNowMs - liveState.worldClockSyncedAt)
					: 0)
			: undefined;

	const mutation = useMutation({
		mutationFn: (payload: { time: string; note?: string }) =>
			advanceRunTime(liveState.runId, payload),
		onSuccess: ({ run }) => {
			setNote('');
			setOpen(false);
			onTimeAdvanced(run);
		},
	});

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		const trimmed = timeInput.trim();
		if (!trimmed || !isIdle || mutation.isPending) return;
		mutation.mutate({
			time: trimmed,
			note: note.trim() || undefined,
		});
	};

	const clockLabel =
		liveClockMs !== undefined ? formatUtcTimestamp(liveClockMs) : 'Sim clock';

	return (
		<Popover
			open={open}
			onOpenChange={(nextOpen) => {
				if (nextOpen && !isIdle) return;
				if (!nextOpen && mutation.isPending) return;
				if (!nextOpen) mutation.reset();
				setOpen(nextOpen);
			}}
		>
			<Tooltip>
				<TooltipTrigger render={<span className="inline-flex" />}>
					<PopoverTrigger
						render={
							<Button
								type="button"
								size="sm"
								variant="outline"
								disabled={!isIdle}
								aria-label={clockLabel}
								className="font-mono text-xs gap-1.5 max-[360px]:px-1.5"
							/>
						}
					>
						<Clock className="size-3.5 text-muted-foreground" />
						<span className="hidden min-[440px]:inline">{clockLabel}</span>
						<span className="min-[440px]:hidden">
							{liveClockMs !== undefined ? clockLabel.slice(11) : clockLabel}
						</span>
					</PopoverTrigger>
				</TooltipTrigger>
				<TooltipContent>
					{isIdle
						? 'Advance simulation clock between turns'
						: 'Wait until the current turn finishes to advance time'}
				</TooltipContent>
			</Tooltip>

			<PopoverContent
				align="end"
				className="w-80 max-w-[calc(100vw-1.5rem)] max-h-(--available-height) overflow-y-auto"
			>
				<PopoverHeader>
					<div className="flex items-center justify-between gap-2">
						<PopoverTitle className="flex items-center gap-1.5 text-sm">
							<FastForward className="size-3.5" />
							Advance Simulation Time
						</PopoverTitle>
					</div>
					<PopoverDescription className="text-xs">
						Advance the clock forward.
					</PopoverDescription>
				</PopoverHeader>

				{liveClockMs !== undefined && (
					<div className="flex items-center justify-between gap-2 text-xs">
						<span className="text-muted-foreground">Current</span>
						<Badge variant="secondary" className="font-mono text-[11px]">
							{formatUtcTimestamp(liveClockMs)}
						</Badge>
					</div>
				)}

				<form onSubmit={handleSubmit} className="space-y-3">
					<div className="space-y-1.5">
						<Label className="text-xs">Quick presets</Label>
						<div className="grid grid-cols-4 gap-1.5">
							{QUICK_PRESETS.map((preset) => (
								<Button
									key={preset}
									type="button"
									size="sm"
									variant={
										timeInput.trim() === preset ? 'secondary' : 'outline'
									}
									disabled={!isIdle || mutation.isPending}
									onClick={() => {
										mutation.reset();
										setTimeInput(preset);
									}}
									className="h-7 px-2 font-mono text-xs"
								>
									{preset}
								</Button>
							))}
						</div>
					</div>

					<div className="space-y-1.5">
						<Label htmlFor="time-jump-input" className="text-xs">
							Offset or UTC timestamp
						</Label>
						<Input
							id="time-jump-input"
							value={timeInput}
							onChange={(e) => {
								if (mutation.isError) mutation.reset();
								setTimeInput(e.target.value);
							}}
							disabled={!isIdle || mutation.isPending}
							placeholder="+2h, 1d, 2h30m, or 2036-09-14T17:05:00Z"
							className="h-8 font-mono text-xs"
						/>
					</div>

					<div className="space-y-1.5">
						<Label htmlFor="time-jump-note" className="text-xs">
							World note{' '}
							<span className="font-normal text-muted-foreground">
								(optional, hidden from agent)
							</span>
						</Label>
						<Textarea
							id="time-jump-note"
							value={note}
							onChange={(e) => setNote(e.target.value)}
							disabled={!isIdle || mutation.isPending}
							placeholder="World-only context for the renderer (hidden from guest)"
							rows={2}
							className="min-h-14 resize-none text-xs"
						/>
					</div>

					{mutation.isError && (
						<Alert variant="destructive">
							<AlertCircle className="size-4" />
							<AlertDescription className="text-xs">
								{mutation.error instanceof Error
									? mutation.error.message
									: String(mutation.error)}
							</AlertDescription>
						</Alert>
					)}

					<div className="flex justify-end gap-2">
						<Button
							type="button"
							size="sm"
							variant="outline"
							disabled={mutation.isPending}
							onClick={() => setOpen(false)}
						>
							Cancel
						</Button>
						<Button
							type="submit"
							variant="gilt"
							size="sm"
							disabled={!isIdle || !timeInput.trim() || mutation.isPending}
						>
							{mutation.isPending ? (
								<Loader2 className="size-3.5 animate-spin" />
							) : (
								<FastForward className="size-3.5" />
							)}
							Advance
						</Button>
					</div>
				</form>
			</PopoverContent>
		</Popover>
	);
}
