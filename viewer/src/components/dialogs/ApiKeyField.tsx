import { Badge } from '@alice/shared/components/ui/badge';
import { Button } from '@alice/shared/components/ui/button';
import { Input } from '@alice/shared/components/ui/input';
import { Label } from '@alice/shared/components/ui/label';
import { KeyRound, RotateCcw } from 'lucide-react';

export function ApiKeyField({
	id,
	value,
	hasSavedKey,
	clearSavedKey,
	configuredLabel,
	unsetLabel,
	clearLabel,
	configuredPlaceholder,
	unsetPlaceholder,
	clearPlaceholder,
	onChange,
	onToggleClear,
}: {
	id: string;
	value: string;
	hasSavedKey: boolean;
	clearSavedKey: boolean;
	configuredLabel: string;
	unsetLabel: string;
	clearLabel: string;
	configuredPlaceholder: string;
	unsetPlaceholder: string;
	clearPlaceholder: string;
	onChange: (next: string) => void;
	onToggleClear: () => void;
}) {
	const isActive = (hasSavedKey && !clearSavedKey) || Boolean(value.trim());

	return (
		<div className="space-y-1.5">
			<div className="flex items-center justify-between gap-2">
				<Label htmlFor={id} className="flex items-center gap-1.5 text-xs">
					<KeyRound className="size-3 text-muted-foreground" />
					API Key
				</Label>
				<div className="flex items-center gap-1.5">
					<Badge
						variant="outline"
						className={
							isActive
								? 'h-5 border-emerald-500/30 bg-emerald-500/10 px-1.5 text-[10px] text-emerald-700 dark:text-emerald-300'
								: 'h-5 px-1.5 text-[10px] text-muted-foreground'
						}
					>
						{clearSavedKey
							? clearLabel
							: isActive
								? configuredLabel
								: unsetLabel}
					</Badge>
					{hasSavedKey && (
						<Button
							type="button"
							variant="ghost"
							size="sm"
							className="h-5 px-1.5 text-[10px] text-muted-foreground hover:text-foreground"
							onClick={onToggleClear}
						>
							{clearSavedKey ? (
								<>
									<RotateCcw className="mr-1 size-2.5" />
									Keep
								</>
							) : (
								'Clear'
							)}
						</Button>
					)}
				</div>
			</div>
			<Input
				id={id}
				type="password"
				autoComplete="off"
				disabled={clearSavedKey}
				value={value}
				onChange={(e) => onChange(e.target.value)}
				placeholder={
					clearSavedKey
						? clearPlaceholder
						: hasSavedKey
							? configuredPlaceholder
							: unsetPlaceholder
				}
				className="h-8 font-mono text-xs"
			/>
		</div>
	);
}
