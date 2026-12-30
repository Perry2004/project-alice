import { Button } from '@alice/shared/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@alice/shared/components/ui/dialog';

export function EnchantConfirmDialog({
	open,
	onOpenChange,
	worldName,
	hasCheckpoint,
	isPending,
	onStartEnchant,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	worldName: string;
	hasCheckpoint: boolean;
	isPending: boolean;
	onStartEnchant: (force: boolean) => void;
}) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-md">
				{hasCheckpoint ? (
					<>
						<DialogHeader>
							<DialogTitle>Resume enchanting?</DialogTitle>
							<DialogDescription>
								A previous enchant for{' '}
								<code className="font-mono text-xs">{worldName}</code> was
								interrupted. Resume or start clean?
							</DialogDescription>
						</DialogHeader>
						<DialogFooter>
							<Button
								type="button"
								variant="destructive"
								disabled={isPending}
								onClick={() => {
									onOpenChange(false);
									onStartEnchant(true);
								}}
							>
								Start Clean
							</Button>
							<Button
								type="button"
								disabled={isPending}
								onClick={() => {
									onOpenChange(false);
									onStartEnchant(false);
								}}
							>
								Resume
							</Button>
						</DialogFooter>
					</>
				) : (
					<>
						<DialogHeader>
							<DialogTitle>Re-enchant {worldName}?</DialogTitle>
							<DialogDescription>
								Overwrites the existing bundle and enchant trace.
							</DialogDescription>
						</DialogHeader>
						<DialogFooter>
							<Button
								type="button"
								variant="outline"
								onClick={() => onOpenChange(false)}
							>
								Cancel
							</Button>
							<Button
								type="button"
								variant="destructive"
								disabled={isPending}
								onClick={() => {
									onOpenChange(false);
									onStartEnchant(true);
								}}
							>
								Re-enchant
							</Button>
						</DialogFooter>
					</>
				)}
			</DialogContent>
		</Dialog>
	);
}
