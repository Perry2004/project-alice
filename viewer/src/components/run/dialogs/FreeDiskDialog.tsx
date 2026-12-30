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
import { AlertCircle, HardDrive, Loader2 } from 'lucide-react';

export function formatBytes(bytes: number): string {
	if (bytes <= 0) return '0 B';
	if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
	if (bytes < 1024 * 1024 * 1024) {
		return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	}
	return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function FreeDiskDialog({
	open,
	onOpenChange,
	diskSizeBytes,
	isPending,
	error,
	onConfirm,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	diskSizeBytes: number;
	isPending: boolean;
	error: string | null;
	onConfirm: () => void;
}) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Free VM Disk?</DialogTitle>
					<DialogDescription className="text-xs">
						This deletes the saved VM disk ({formatBytes(diskSizeBytes)}) for
						this run. The transcript and world pages remain viewable and
						re-runnable, but the session can no longer be resumed in-place.
					</DialogDescription>
				</DialogHeader>

				{error && (
					<Alert variant="destructive">
						<AlertCircle className="size-4" />
						<AlertDescription className="text-xs">{error}</AlertDescription>
					</Alert>
				)}

				<DialogFooter>
					<Button
						type="button"
						variant="outline"
						disabled={isPending}
						onClick={() => onOpenChange(false)}
					>
						Cancel
					</Button>
					<Button
						type="button"
						variant="destructive"
						disabled={isPending}
						onClick={onConfirm}
					>
						{isPending ? (
							<Loader2 className="size-4 animate-spin" />
						) : (
							<HardDrive className="size-4" />
						)}
						Free VM Disk
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
