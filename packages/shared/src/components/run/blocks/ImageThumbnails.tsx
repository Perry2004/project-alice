import { ZoomIn } from 'lucide-react';
import type { ImageAttachment } from '../../../lib/types.ts';
import { Badge } from '../../ui/badge.tsx';
import { Button } from '../../ui/button.tsx';

export function ImageThumbnails({
	images,
	onZoom,
}: {
	images: ImageAttachment[];
	onZoom: (img: ImageAttachment) => void;
}) {
	if (images.length === 0) return null;
	return (
		<div className="flex flex-wrap gap-3">
			{images.map((img, idx) => (
				<Button
					key={`${img.mimeType}-${img.src.slice(0, 64)}`}
					variant="outline"
					onClick={() => onZoom(img)}
					className="group relative h-auto p-0 overflow-hidden cursor-zoom-in"
				>
					<img
						src={img.src}
						alt={img.alt ?? `Attachment ${idx + 1}`}
						className="max-h-48 max-w-xs object-contain block"
					/>
					<Badge
						variant="default"
						className="absolute bottom-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity"
					>
						<ZoomIn className="size-3" />
						Zoom
					</Badge>
				</Button>
			))}
		</div>
	);
}
