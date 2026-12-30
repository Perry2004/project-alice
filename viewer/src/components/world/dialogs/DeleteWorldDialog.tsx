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

interface DeleteWorldDialogProps {
	worldName: string | null;
	runCount: number;
	isPending: boolean;
	error: string | null;
	onClose: () => void;
	onConfirm: (worldName: string) => void;
}

export function DeleteWorldDialog({
	worldName,
	runCount,
	isPending,
	error,
	onClose,
	onConfirm,
}: DeleteWorldDialogProps) {
	return (
		<Dialog
			open={worldName !== null}
			onOpenChange={(open) => {
				if (!open && !isPending) onClose();
			}}
		>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Delete world?</DialogTitle>
					<DialogDescription>
						This permanently deletes{' '}
						<code className="font-mono text-xs">{worldName}/world.yaml</code>,
						its compiled bundle and enchant trace
						{runCount > 0 ? (
							<>
								, and{' '}
								<strong>
									{runCount} past {runCount === 1 ? 'run' : 'runs'}
								</strong>
							</>
						) : null}
						. This cannot be undone.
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
						disabled={isPending || !worldName}
						onClick={() => {
							if (worldName) onConfirm(worldName);
						}}
					>
						{isPending && <Loader2 className="size-3.5 animate-spin" />}
						Delete
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
