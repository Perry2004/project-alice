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
import { AlertCircle, Loader2 } from 'lucide-react';

interface DeleteRunDialogProps {
	runId: string | null;
	isPending: boolean;
	error: string | null;
	onClose: () => void;
	onConfirm: (runId: string) => void;
}

export function DeleteRunDialog({
	runId,
	isPending,
	error,
	onClose,
	onConfirm,
}: DeleteRunDialogProps) {
	return (
		<Dialog
			open={runId !== null}
			onOpenChange={(open) => {
				if (!open && !isPending) onClose();
			}}
		>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Delete run?</DialogTitle>
					<DialogDescription>
						This permanently deletes this run and cannot be undone.
					</DialogDescription>
				</DialogHeader>
				{error && (
					<Alert variant="destructive">
						<AlertCircle className="size-4" />
						<AlertDescription>{error}</AlertDescription>
					</Alert>
				)}
				<DialogFooter>
					<Button variant="outline" disabled={isPending} onClick={onClose}>
						Cancel
					</Button>
					<Button
						variant="destructive"
						disabled={isPending || !runId}
						onClick={() => {
							if (runId) onConfirm(runId);
						}}
					>
						{isPending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
						Delete
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
