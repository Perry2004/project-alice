import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from '@alice/shared/components/ui/collapsible';
import { Label } from '@alice/shared/components/ui/label';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@alice/shared/components/ui/select';
import { Switch } from '@alice/shared/components/ui/switch';
import { Textarea } from '@alice/shared/components/ui/textarea';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ExternalPolicyChoice, WorldFormState } from './worldFormUtils.ts';

interface WorldRoutingFieldsProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	form: WorldFormState;
	onPatch: (patch: Partial<WorldFormState>) => void;
}

const EXTERNAL_LABELS: Record<ExternalPolicyChoice, string> = {
	auto: 'auto — let enchant builder decide from premise',
	decide: 'decide — hybrid real web (passthrough / augment)',
	unreachable: 'unreachable — isolated / severed internet',
};

export function WorldRoutingFields({
	open,
	onOpenChange,
	form,
	onPatch,
}: WorldRoutingFieldsProps) {
	return (
		<Collapsible
			open={open}
			onOpenChange={onOpenChange}
			className="rounded-lg border"
		>
			<CollapsibleTrigger className="flex w-full flex-wrap items-center justify-between gap-1 px-3.5 py-2.5 text-sm font-medium hover:bg-muted/50 transition-colors cursor-pointer">
				<span className="flex items-center gap-1.5">
					{open ? (
						<ChevronDown className="size-4 text-muted-foreground" />
					) : (
						<ChevronRight className="size-4 text-muted-foreground" />
					)}
					Routing Rules
				</span>
				<span className="text-xs font-mono text-muted-foreground">
					external: {form.external} · search: {form.search ? 'on' : 'off'}
				</span>
			</CollapsibleTrigger>

			<CollapsibleContent className="px-3.5 pb-3.5 pt-2 border-t space-y-3">
				<div className="space-y-1.5">
					<Label htmlFor="world-external-policy">
						External Internet Policy
					</Label>
					<Select
						value={form.external}
						onValueChange={(v) => {
							if (v === 'auto' || v === 'decide' || v === 'unreachable') {
								onPatch({ external: v });
							}
						}}
					>
						<SelectTrigger
							id="world-external-policy"
							className="w-full whitespace-normal font-mono text-xs data-[size=default]:h-auto"
						>
							<SelectValue>{EXTERNAL_LABELS[form.external]}</SelectValue>
						</SelectTrigger>
						<SelectContent>
							{(['auto', 'decide', 'unreachable'] as const).map((choice) => (
								<SelectItem
									key={choice}
									value={choice}
									className="font-mono text-xs"
								>
									{EXTERNAL_LABELS[choice]}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>

				<div className="flex items-center justify-between gap-3 rounded-md border bg-muted/20 px-3 py-2.5">
					<div className="space-y-0.5">
						<Label
							htmlFor="world-routing-search"
							className="text-xs font-medium"
						>
							Web Search Tool
						</Label>
						<p className="text-xs text-muted-foreground">
							Expose a built-in <code className="font-mono">web_search</code>{' '}
							tool to the guest agent.
						</p>
					</div>
					<Switch
						id="world-routing-search"
						checked={form.search}
						onCheckedChange={(checked) =>
							onPatch({
								search: checked,
								...(checked ? {} : { explicitSearchTrue: false }),
							})
						}
					/>
				</div>

				<div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
					<div className="space-y-1">
						<Label htmlFor="routing-passthrough" className="text-xs">
							Passthrough
						</Label>
						<Textarea
							id="routing-passthrough"
							value={form.passthroughText}
							onChange={(e) => onPatch({ passthroughText: e.target.value })}
							rows={3}
							className="font-mono text-xs"
						/>
					</div>
					<div className="space-y-1">
						<Label htmlFor="routing-augment" className="text-xs">
							Augment
						</Label>
						<Textarea
							id="routing-augment"
							value={form.augmentText}
							onChange={(e) => onPatch({ augmentText: e.target.value })}
							rows={3}
							className="font-mono text-xs"
						/>
					</div>
					<div className="space-y-1">
						<Label htmlFor="routing-block" className="text-xs">
							Block
						</Label>
						<Textarea
							id="routing-block"
							value={form.blockText}
							onChange={(e) => onPatch({ blockText: e.target.value })}
							rows={3}
							className="font-mono text-xs"
						/>
					</div>
				</div>
			</CollapsibleContent>
		</Collapsible>
	);
}
