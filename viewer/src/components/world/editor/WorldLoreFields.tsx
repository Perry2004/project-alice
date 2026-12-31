import { Button } from '@alice/shared/components/ui/button';
import { Checkbox } from '@alice/shared/components/ui/checkbox';
import { Input } from '@alice/shared/components/ui/input';
import { Label } from '@alice/shared/components/ui/label';
import { Textarea } from '@alice/shared/components/ui/textarea';
import { Plus, Trash2 } from 'lucide-react';
import type { LoreDraftItem } from './worldFormUtils.ts';

interface WorldLoreFieldsProps {
	lore: LoreDraftItem[];
	onAdd: () => void;
	onUpdate: (key: string, patch: Partial<LoreDraftItem>) => void;
	onRemove: (key: string) => void;
}

export function WorldLoreFields({
	lore,
	onAdd,
	onUpdate,
	onRemove,
}: WorldLoreFieldsProps) {
	return (
		<div className="space-y-3">
			<div className="flex items-center justify-between">
				<Label>Lore Entries</Label>
				<Button type="button" variant="outline" size="sm" onClick={onAdd}>
					<Plus className="size-3.5" />
					Add Lore
				</Button>
			</div>

			{lore.length > 0 && (
				<div className="space-y-3">
					{lore.map((entry, idx) => (
						<div
							key={entry.key}
							className="rounded-lg border p-3 space-y-2.5 bg-muted/20"
						>
							<div className="flex flex-wrap items-center gap-2">
								<Input
									value={entry.id}
									onChange={(e) => onUpdate(entry.key, { id: e.target.value })}
									placeholder="ID"
									className="font-mono text-xs h-8 flex-1 min-w-36"
									aria-label={`Lore ${idx + 1} ID`}
								/>
								<div className="flex items-center gap-1.5">
									<Checkbox
										id={`${entry.key}-private`}
										checked={entry.isPrivate}
										onCheckedChange={(checked) =>
											onUpdate(entry.key, { isPrivate: Boolean(checked) })
										}
									/>
									<Label
										htmlFor={`${entry.key}-private`}
										className="text-xs font-normal text-muted-foreground cursor-pointer"
									>
										private
									</Label>
								</div>
								<div className="flex items-center gap-1.5">
									<Checkbox
										id={`${entry.key}-secret`}
										checked={entry.isSecret}
										onCheckedChange={(checked) =>
											onUpdate(entry.key, { isSecret: Boolean(checked) })
										}
									/>
									<Label
										htmlFor={`${entry.key}-secret`}
										className="text-xs font-normal text-muted-foreground cursor-pointer"
									>
										secret
									</Label>
								</div>
								<Button
									type="button"
									variant="ghost"
									size="icon-xs"
									onClick={() => onRemove(entry.key)}
									aria-label={`Remove lore ${entry.id || idx + 1}`}
									className="text-muted-foreground hover:text-destructive"
								>
									<Trash2 className="size-3.5" />
								</Button>
							</div>
							<Textarea
								value={entry.content}
								onChange={(e) =>
									onUpdate(entry.key, { content: e.target.value })
								}
								rows={3}
								className="text-xs"
							/>
						</div>
					))}
				</div>
			)}
		</div>
	);
}
