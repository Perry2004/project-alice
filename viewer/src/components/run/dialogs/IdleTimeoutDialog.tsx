import type { ActiveRunState } from '@alice/shared';
import { Button } from '@alice/shared/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@alice/shared/components/ui/dialog';
import { Clock, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';

const WARN_BEFORE_TIMEOUT_MS = 2 * 60 * 1000;

function formatCountdown(ms: number): string {
	const totalSec = Math.max(0, Math.ceil(ms / 1000));
	const mins = Math.floor(totalSec / 60);
	const secs = String(totalSec % 60).padStart(2, '0');
	return `${mins}:${secs}`;
}

export function IdleTimeoutDialog({
	liveState,
	onKeepAlive,
	onEndSession,
	isKeepingAlive,
	isEnding,
}: {
	liveState: ActiveRunState | null;
	onKeepAlive: () => void;
	onEndSession: () => void;
	isKeepingAlive: boolean;
	isEnding: boolean;
}) {
	const [remainingMs, setRemainingMs] = useState<number | null>(null);
	const [dismissedAt, setDismissedAt] = useState<number | null>(null);

	const isIdle = liveState?.status === 'idle';
	const lastActivityAt = liveState?.lastActivityAt ?? 0;
	const idleTimeoutMs = liveState?.idleTimeoutMs ?? 0;

	useEffect(() => {
		if (!isIdle || !idleTimeoutMs) {
			setRemainingMs(null);
			setDismissedAt(null);
			return;
		}
		const update = () => {
			const left = lastActivityAt + idleTimeoutMs - Date.now();
			setRemainingMs(Math.max(left, 0));
		};
		update();
		const id = window.setInterval(update, 1000);
		return () => window.clearInterval(id);
	}, [isIdle, lastActivityAt, idleTimeoutMs]);

	const open =
		isIdle &&
		remainingMs !== null &&
		remainingMs > 0 &&
		remainingMs <= WARN_BEFORE_TIMEOUT_MS &&
		dismissedAt !== lastActivityAt;

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (!next) setDismissedAt(lastActivityAt);
			}}
		>
			<DialogContent className="sm:max-w-sm">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2 text-base">
						<Clock className="size-4 text-amber-500" />
						Session timing out soon
					</DialogTitle>
				</DialogHeader>
				<p className="text-sm text-muted-foreground">
					This idle VM session will automatically shut down in{' '}
					<span className="font-mono font-medium text-foreground">
						{formatCountdown(remainingMs ?? 0)}
					</span>
					.
				</p>
				<DialogFooter>
					<Button
						variant="outline"
						disabled={isEnding || isKeepingAlive}
						onClick={onEndSession}
					>
						{isEnding && <Loader2 className="size-3.5 animate-spin" />}
						End Session
					</Button>
					<Button disabled={isKeepingAlive || isEnding} onClick={onKeepAlive}>
						{isKeepingAlive && <Loader2 className="size-3.5 animate-spin" />}
						Keep Alive
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
