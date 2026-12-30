import type { ImageAttachment } from '../../../lib/types.ts';
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from '../../ui/dialog.tsx';

export function ZoomImageDialog({
	image,
	onClose,
}: {
	image: ImageAttachment | null;
	onClose: () => void;
}) {
	return (
		<Dialog
			open={image !== null}
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
		>
			<DialogContent className="sm:max-w-[90vw] max-h-[90vh] flex flex-col">
				<DialogHeader>
					<DialogTitle className="font-mono text-xs font-normal text-muted-foreground">
						{image?.mimeType}
					</DialogTitle>
				</DialogHeader>
				{image && (
					<div className="overflow-auto flex-1 flex items-center justify-center">
						<img
							src={image.src}
							alt={image.alt ?? 'Full-size capture'}
							className="max-w-full max-h-[78vh] object-contain rounded"
						/>
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}
