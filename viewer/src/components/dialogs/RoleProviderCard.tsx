import {
	API_TYPES,
	type ApiType,
	type LlmRole,
	THINKING_LEVELS,
	type ThinkingLevel,
} from '@alice/shared';
import { Badge } from '@alice/shared/components/ui/badge';
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from '@alice/shared/components/ui/collapsible';
import { Input } from '@alice/shared/components/ui/input';
import { Label } from '@alice/shared/components/ui/label';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@alice/shared/components/ui/select';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { ApiKeyField } from './ApiKeyField.tsx';

export const API_TYPE_LABELS: Record<ApiType, string> = {
	'openai-completions': 'OpenAI Completions',
	'openai-responses': 'OpenAI Responses',
	anthropic: 'Anthropic',
	google: 'Google Gemini',
};

export interface RoleDraft {
	model: string;
	apiType: ApiType | '';
	baseUrl: string;
	apiKey: string;
	hasApiKey: boolean;
	clearApiKey: boolean;
	thinking: ThinkingLevel | '';
}

const INHERIT_VALUE = '__inherit__';

function countActiveOverrides(draft: RoleDraft): string[] {
	const parts: string[] = [];
	if (draft.apiType) parts.push(API_TYPE_LABELS[draft.apiType]);
	if (draft.baseUrl.trim()) parts.push('custom URL');
	if ((draft.hasApiKey && !draft.clearApiKey) || draft.apiKey.trim()) {
		parts.push('custom key');
	}
	if (draft.thinking) parts.push(`thinking: ${draft.thinking}`);
	return parts;
}

export function RoleProviderCard({
	role,
	label,
	description,
	modelPlaceholder,
	draft,
	defaults,
	onChange,
}: {
	role: LlmRole;
	label: string;
	description: string;
	modelPlaceholder: string;
	draft: RoleDraft;
	defaults: {
		apiType: ApiType;
		baseUrl: string;
		thinking: ThinkingLevel;
	};
	onChange: (next: RoleDraft) => void;
}) {
	const [open, setOpen] = useState(false);
	const overrides = countActiveOverrides(draft);
	const inheritApiLabel = `Inherit (${API_TYPE_LABELS[defaults.apiType]})`;
	const inheritThinkingLabel = `Inherit (${defaults.thinking})`;

	return (
		<div className="rounded-lg border bg-card/50 p-3 space-y-2.5">
			<div className="flex items-start justify-between gap-2">
				<div className="min-w-0">
					<div className="flex items-center gap-2">
						<Label
							htmlFor={`alice-role-${role}-model`}
							className="text-xs font-semibold"
						>
							{label}
						</Label>
						{overrides.length > 0 && (
							<Badge
								variant="outline"
								className="h-5 border-amber-500/35 bg-amber-500/10 px-1.5 text-[10px] font-medium text-amber-700 dark:text-amber-300"
							>
								{overrides.length === 1
									? '1 override'
									: `${overrides.length} overrides`}
							</Badge>
						)}
					</div>
					<p className="text-[11px] text-muted-foreground">{description}</p>
				</div>
			</div>

			<Input
				id={`alice-role-${role}-model`}
				value={draft.model}
				onChange={(e) => onChange({ ...draft, model: e.target.value })}
				placeholder={modelPlaceholder}
				className="h-8 font-mono text-xs"
			/>

			<Collapsible open={open} onOpenChange={setOpen}>
				<CollapsibleTrigger
					type="button"
					className="flex w-full items-center gap-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
				>
					{open ? (
						<ChevronDown className="size-3.5 shrink-0" />
					) : (
						<ChevronRight className="size-3.5 shrink-0" />
					)}
					<span>Override provider</span>
					{!open && overrides.length > 0 && (
						<span className="truncate font-normal text-muted-foreground/80">
							· {overrides.join(' · ')}
						</span>
					)}
				</CollapsibleTrigger>

				<CollapsibleContent className="pt-2.5">
					<div className="space-y-3 rounded-md border bg-muted/25 p-3">
						<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
							<div className="min-w-0 space-y-1.5">
								<Label
									htmlFor={`alice-role-${role}-api-type`}
									className="text-xs"
								>
									API Type
								</Label>
								<Select
									value={draft.apiType || INHERIT_VALUE}
									onValueChange={(value) => {
										const nextType =
											value === INHERIT_VALUE
												? ''
												: API_TYPES.find((t) => t === value);
										if (nextType !== undefined) {
											onChange({ ...draft, apiType: nextType });
										}
									}}
								>
									<SelectTrigger
										id={`alice-role-${role}-api-type`}
										size="sm"
										className="w-full text-xs"
									>
										<SelectValue>
											{draft.apiType
												? API_TYPE_LABELS[draft.apiType]
												: inheritApiLabel}
										</SelectValue>
									</SelectTrigger>
									<SelectContent>
										<SelectItem value={INHERIT_VALUE} className="text-xs">
											{inheritApiLabel}
										</SelectItem>
										{API_TYPES.map((type) => (
											<SelectItem key={type} value={type} className="text-xs">
												{API_TYPE_LABELS[type]}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>

							<div className="min-w-0 space-y-1.5">
								<Label
									htmlFor={`alice-role-${role}-thinking`}
									className="text-xs"
								>
									Thinking
								</Label>
								<Select
									value={draft.thinking || INHERIT_VALUE}
									onValueChange={(value) => {
										const nextThinking =
											value === INHERIT_VALUE
												? ''
												: THINKING_LEVELS.find((lvl) => lvl === value);
										if (nextThinking !== undefined) {
											onChange({ ...draft, thinking: nextThinking });
										}
									}}
								>
									<SelectTrigger
										id={`alice-role-${role}-thinking`}
										size="sm"
										className="w-full font-mono text-xs"
									>
										<SelectValue>
											{draft.thinking || inheritThinkingLabel}
										</SelectValue>
									</SelectTrigger>
									<SelectContent>
										<SelectItem value={INHERIT_VALUE} className="text-xs">
											{inheritThinkingLabel}
										</SelectItem>
										{THINKING_LEVELS.map((lvl) => (
											<SelectItem
												key={lvl}
												value={lvl}
												className="font-mono text-xs"
											>
												{lvl}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						</div>

						<div className="space-y-1.5">
							<Label
								htmlFor={`alice-role-${role}-base-url`}
								className="text-xs"
							>
								Base URL
							</Label>
							<Input
								id={`alice-role-${role}-base-url`}
								value={draft.baseUrl}
								onChange={(e) =>
									onChange({ ...draft, baseUrl: e.target.value })
								}
								placeholder={
									defaults.baseUrl
										? `Inherit (${defaults.baseUrl})`
										: 'Inherit default Base URL'
								}
								className="h-8 font-mono text-xs"
							/>
						</div>

						<ApiKeyField
							id={`alice-role-${role}-api-key`}
							value={draft.apiKey}
							hasSavedKey={draft.hasApiKey}
							clearSavedKey={draft.clearApiKey}
							configuredLabel="Custom key set"
							unsetLabel="Inherited"
							clearLabel="Will inherit"
							configuredPlaceholder="Leave blank to keep custom key"
							unsetPlaceholder="Leave blank to inherit default API key"
							clearPlaceholder="Custom key will be removed on save"
							onChange={(apiKey) =>
								onChange({ ...draft, apiKey, clearApiKey: false })
							}
							onToggleClear={() =>
								onChange({
									...draft,
									apiKey: '',
									clearApiKey: !draft.clearApiKey,
								})
							}
						/>
					</div>
				</CollapsibleContent>
			</Collapsible>
		</div>
	);
}
