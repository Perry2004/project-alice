import {
	API_TYPES,
	type ApiType,
	type AppConfigUpdate,
	DEFAULT_API_TYPE,
	LLM_ROLES,
	type LlmRole,
	type PublicAppConfig,
	type PublicRoleConfig,
	THINKING_LEVELS,
	type ThinkingLevel,
} from '@alice/shared';
import { Button } from '@alice/shared/components/ui/button';
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from '@alice/shared/components/ui/card';
import {
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@alice/shared/components/ui/dialog';
import { Input } from '@alice/shared/components/ui/input';
import { Label } from '@alice/shared/components/ui/label';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@alice/shared/components/ui/select';
import { Separator } from '@alice/shared/components/ui/separator';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { updateConfig } from '../../lib/api.ts';
import { ApiKeyField } from './ApiKeyField.tsx';
import {
	API_TYPE_LABELS,
	type RoleDraft,
	RoleProviderCard,
} from './RoleProviderCard.tsx';

const ROLE_META: ReadonlyArray<{
	role: LlmRole;
	label: string;
	description: string;
	modelPlaceholder: string;
}> = [
	{
		role: 'agent',
		label: 'Agent',
		description: 'Guest Pi agent running inside the microVM.',
		modelPlaceholder: 'Model ID (ALICE_MODEL)',
	},
	{
		role: 'world',
		label: 'World',
		description: 'Generates and augments intercepted web pages at runtime.',
		modelPlaceholder: 'Model ID (ALICE_WORLD_MODEL)',
	},
	{
		role: 'enchant',
		label: 'Enchant',
		description: 'Compiles and reviews world YAML definitions into bundles.',
		modelPlaceholder: 'Model ID (ALICE_ENCHANT_MODEL)',
	},
	{
		role: 'decision',
		label: 'Decision',
		description: 'Routes incoming HTTP requests and selects lore/page context.',
		modelPlaceholder: 'Optional — defaults to Agent model',
	},
];

function draftFromRole(role?: PublicRoleConfig): RoleDraft {
	return {
		model: role?.model ?? '',
		apiType: role?.apiType ?? '',
		baseUrl: role?.baseUrl ?? '',
		apiKey: '',
		hasApiKey: role?.hasApiKey ?? false,
		clearApiKey: false,
		thinking: role?.thinking ?? '',
	};
}

function draftsFromConfig(
	config?: PublicAppConfig,
): Record<LlmRole, RoleDraft> {
	return {
		agent: draftFromRole(config?.roles.agent),
		world: draftFromRole(config?.roles.world),
		enchant: draftFromRole(config?.roles.enchant),
		decision: draftFromRole(config?.roles.decision),
	};
}

export function SettingsDialog({
	open,
	onOpenChange,
	config,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	config: PublicAppConfig | undefined;
}) {
	const queryClient = useQueryClient();
	const [apiType, setApiType] = useState<ApiType>(DEFAULT_API_TYPE);
	const [baseUrl, setBaseUrl] = useState('');
	const [thinking, setThinking] = useState<ThinkingLevel>('low');
	const [apiKey, setApiKey] = useState('');
	const [clearApiKey, setClearApiKey] = useState(false);
	const [roles, setRoles] = useState<Record<LlmRole, RoleDraft>>(() =>
		draftsFromConfig(),
	);
	const [savedNotice, setSavedNotice] = useState(false);

	useEffect(() => {
		if (!open || !config) return;
		setApiType(config.apiType);
		setBaseUrl(config.baseUrl);
		setThinking(config.thinking);
		setApiKey('');
		setClearApiKey(false);
		setRoles(draftsFromConfig(config));
		setSavedNotice(false);
	}, [open, config]);

	const mutation = useMutation({
		mutationFn: (patch: AppConfigUpdate) => updateConfig(patch),
		onSuccess: (next) => {
			queryClient.setQueryData(['config'], next);
			setApiType(next.apiType);
			setBaseUrl(next.baseUrl);
			setThinking(next.thinking);
			setApiKey('');
			setClearApiKey(false);
			setRoles(draftsFromConfig(next));
			setSavedNotice(true);
		},
	});

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		setSavedNotice(false);
		const roleUpdates: NonNullable<AppConfigUpdate['roles']> = {};
		for (const role of LLM_ROLES) {
			const draft = roles[role];
			roleUpdates[role] = {
				model: draft.model.trim(),
				apiType: draft.apiType,
				baseUrl: draft.baseUrl.trim(),
				thinking: draft.thinking,
				...(draft.clearApiKey
					? { clearApiKey: true }
					: draft.apiKey.trim()
						? { apiKey: draft.apiKey.trim() }
						: {}),
			};
		}
		const patch: AppConfigUpdate = {
			apiType,
			baseUrl: baseUrl.trim(),
			thinking,
			...(clearApiKey
				? { clearApiKey: true }
				: apiKey.trim()
					? { apiKey: apiKey.trim() }
					: {}),
			roles: roleUpdates,
		};
		mutation.mutate(patch);
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
				<DialogHeader className="shrink-0 border-b border-border/60 px-5 pt-5 pb-3.5">
					<DialogTitle>Settings</DialogTitle>
				</DialogHeader>

				<form
					onSubmit={handleSubmit}
					className="flex min-h-0 flex-1 flex-col overflow-hidden"
				>
					<div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
						<Card size="sm" className="bg-muted/15">
							<CardHeader>
								<CardTitle className="text-sm">Default Provider</CardTitle>
								<CardDescription className="text-xs">
									Shared upstream API defaults inherited by all roles unless
									overridden below.
								</CardDescription>
							</CardHeader>
							<CardContent className="space-y-3">
								<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
									<div className="min-w-0 space-y-1.5">
										<Label htmlFor="alice-api-type" className="text-xs">
											API Type
										</Label>
										<Select
											value={apiType}
											onValueChange={(value) => {
												const next = API_TYPES.find((t) => t === value);
												if (next) setApiType(next);
											}}
										>
											<SelectTrigger
												id="alice-api-type"
												size="sm"
												className="w-full text-xs"
											>
												<SelectValue>{API_TYPE_LABELS[apiType]}</SelectValue>
											</SelectTrigger>
											<SelectContent>
												{API_TYPES.map((type) => (
													<SelectItem
														key={type}
														value={type}
														className="text-xs"
													>
														{API_TYPE_LABELS[type]}
													</SelectItem>
												))}
											</SelectContent>
										</Select>
									</div>

									<div className="min-w-0 space-y-1.5">
										<Label htmlFor="alice-thinking" className="text-xs">
											Thinking
										</Label>
										<Select
											value={thinking}
											onValueChange={(value) => {
												const next = THINKING_LEVELS.find(
													(lvl) => lvl === value,
												);
												if (next) setThinking(next);
											}}
										>
											<SelectTrigger
												id="alice-thinking"
												size="sm"
												className="w-full font-mono text-xs"
											>
												<SelectValue>{thinking}</SelectValue>
											</SelectTrigger>
											<SelectContent>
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
									<Label htmlFor="alice-base-url" className="text-xs">
										Base URL
									</Label>
									<Input
										id="alice-base-url"
										value={baseUrl}
										onChange={(e) => setBaseUrl(e.target.value)}
										placeholder="https://api.openai.com/v1 or http://localhost:11434/v1"
										className="h-8 font-mono text-xs"
									/>
								</div>

								<ApiKeyField
									id="alice-api-key"
									value={apiKey}
									hasSavedKey={Boolean(config?.hasApiKey)}
									clearSavedKey={clearApiKey}
									configuredLabel="Configured"
									unsetLabel="Not set"
									clearLabel="Will clear"
									configuredPlaceholder="Leave blank to keep current"
									unsetPlaceholder="Enter API key"
									clearPlaceholder="API key will be cleared on save"
									onChange={(next) => {
										setApiKey(next);
										setClearApiKey(false);
									}}
									onToggleClear={() => {
										setApiKey('');
										setClearApiKey((prev) => !prev);
									}}
								/>
							</CardContent>
						</Card>

						<Separator />

						<div className="space-y-2.5">
							<div>
								<h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
									Per-Role Models &amp; Overrides
								</h3>
							</div>

							<div className="space-y-2.5">
								{ROLE_META.map((meta) => (
									<RoleProviderCard
										key={meta.role}
										role={meta.role}
										label={meta.label}
										description={meta.description}
										modelPlaceholder={meta.modelPlaceholder}
										draft={roles[meta.role]}
										defaults={{
											apiType,
											baseUrl: baseUrl.trim(),
											thinking,
										}}
										onChange={(next) =>
											setRoles((prev) => ({ ...prev, [meta.role]: next }))
										}
									/>
								))}
							</div>
						</div>

						{mutation.isError && (
							<div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
								{mutation.error instanceof Error
									? mutation.error.message
									: String(mutation.error)}
							</div>
						)}
					</div>

					<DialogFooter className="shrink-0 border-t border-border/60 px-5 py-3.5 sm:items-center">
						{savedNotice && (
							<span className="mr-auto flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
								<Check className="size-3.5" />
								Saved
							</span>
						)}
						<Button
							type="button"
							variant="outline"
							onClick={() => onOpenChange(false)}
						>
							Close
						</Button>
						<Button variant="gilt" type="submit" disabled={mutation.isPending}>
							{mutation.isPending && (
								<Loader2 className="mr-1.5 size-3.5 animate-spin" />
							)}
							Save
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
