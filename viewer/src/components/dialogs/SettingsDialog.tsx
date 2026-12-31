import {
	type AppConfigUpdate,
	type PublicAppConfig,
	THINKING_LEVELS,
	type ThinkingLevel,
} from '@alice/shared';
import { Badge } from '@alice/shared/components/ui/badge';
import { Button } from '@alice/shared/components/ui/button';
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
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, KeyRound, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { updateConfig } from '../../lib/api.ts';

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
	const [baseUrl, setBaseUrl] = useState('');
	const [model, setModel] = useState('');
	const [worldModel, setWorldModel] = useState('');
	const [enchantModel, setEnchantModel] = useState('');
	const [decisionModel, setDecisionModel] = useState('');
	const [decisionUrl, setDecisionUrl] = useState('');
	const [thinking, setThinking] = useState<ThinkingLevel>('off');
	const [apiKey, setApiKey] = useState('');
	const [decisionApiKey, setDecisionApiKey] = useState('');
	const [savedNotice, setSavedNotice] = useState(false);

	useEffect(() => {
		if (!open || !config) return;
		setBaseUrl(config.baseUrl);
		setModel(config.model);
		setWorldModel(config.worldModel);
		setEnchantModel(config.enchantModel);
		setDecisionModel(config.decisionModel);
		setDecisionUrl(config.decisionUrl);
		setThinking(config.thinking);
		setApiKey('');
		setDecisionApiKey('');
		setSavedNotice(false);
	}, [open, config]);

	const mutation = useMutation({
		mutationFn: (patch: AppConfigUpdate) => updateConfig(patch),
		onSuccess: (next) => {
			queryClient.setQueryData(['config'], next);
			setApiKey('');
			setDecisionApiKey('');
			setSavedNotice(true);
		},
	});

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		setSavedNotice(false);
		const patch: AppConfigUpdate = {
			baseUrl: baseUrl.trim(),
			model: model.trim(),
			worldModel: worldModel.trim(),
			enchantModel: enchantModel.trim(),
			decisionModel: decisionModel.trim(),
			decisionUrl: decisionUrl.trim(),
			thinking,
		};
		if (apiKey.trim()) patch.apiKey = apiKey.trim();
		if (decisionApiKey.trim()) patch.decisionApiKey = decisionApiKey.trim();
		mutation.mutate(patch);
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>Settings</DialogTitle>
				</DialogHeader>

				<form onSubmit={handleSubmit} className="space-y-4">
					<div className="space-y-3">
						<div className="space-y-1.5">
							<Label htmlFor="alice-base-url">Base URL</Label>
							<Input
								id="alice-base-url"
								value={baseUrl}
								onChange={(e) => setBaseUrl(e.target.value)}
								className="font-mono text-xs"
							/>
						</div>

						<div className="space-y-1.5">
							<Label htmlFor="alice-decision-url">
								Decision Endpoint URL{' '}
								<span className="font-normal text-muted-foreground">
									(optional)
								</span>
							</Label>
							<Input
								id="alice-decision-url"
								value={decisionUrl}
								onChange={(e) => setDecisionUrl(e.target.value)}
								placeholder="Blank uses Base URL /responses"
								className="font-mono text-xs"
							/>
						</div>
					</div>

					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div className="space-y-1.5">
							<Label htmlFor="alice-model">Agent Model</Label>
							<Input
								id="alice-model"
								value={model}
								onChange={(e) => setModel(e.target.value)}
								placeholder="Model ID"
								className="font-mono text-xs"
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="alice-world-model">World Model</Label>
							<Input
								id="alice-world-model"
								value={worldModel}
								onChange={(e) => setWorldModel(e.target.value)}
								placeholder="Model ID"
								className="font-mono text-xs"
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="alice-enchant-model">Enchant Model</Label>
							<Input
								id="alice-enchant-model"
								value={enchantModel}
								onChange={(e) => setEnchantModel(e.target.value)}
								placeholder="Model ID"
								className="font-mono text-xs"
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="alice-decision-model">
								Decision Model{' '}
								<span className="font-normal text-muted-foreground">
									(optional)
								</span>
							</Label>
							<Input
								id="alice-decision-model"
								value={decisionModel}
								onChange={(e) => setDecisionModel(e.target.value)}
								placeholder="Defaults to Agent Model (thinking off)"
								className="font-mono text-xs"
							/>
						</div>
					</div>

					<div className="space-y-1.5">
						<Label>Default Thinking</Label>
						<Select
							value={thinking}
							onValueChange={(v) => {
								if (v) setThinking(v as ThinkingLevel);
							}}
						>
							<SelectTrigger className="w-full font-mono text-xs">
								<SelectValue />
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

					<div className="space-y-3 rounded-lg border bg-muted/20 p-3">
						<div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
							<KeyRound className="size-3.5" />
							API Keys
						</div>

						<div className="space-y-1.5">
							<div className="flex items-center justify-between gap-2">
								<Label htmlFor="alice-api-key" className="text-xs">
									API Key
								</Label>
								<Badge
									variant="outline"
									className={
										config?.hasApiKey
											? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
											: 'text-muted-foreground'
									}
								>
									{config?.hasApiKey ? 'Configured' : 'Not set'}
								</Badge>
							</div>
							<Input
								id="alice-api-key"
								type="password"
								autoComplete="off"
								value={apiKey}
								onChange={(e) => setApiKey(e.target.value)}
								placeholder={
									config?.hasApiKey
										? 'Leave blank to keep current'
										: 'Enter API key'
								}
								className="font-mono text-xs"
							/>
						</div>

						<div className="space-y-1.5">
							<div className="flex items-center justify-between gap-2">
								<Label htmlFor="alice-decision-api-key" className="text-xs">
									Decision API Key
								</Label>
								<Badge
									variant="outline"
									className={
										config?.hasDecisionApiKey
											? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
											: 'text-muted-foreground'
									}
								>
									{config?.hasDecisionApiKey ? 'Configured' : 'Not set'}
								</Badge>
							</div>
							<Input
								id="alice-decision-api-key"
								type="password"
								autoComplete="off"
								value={decisionApiKey}
								onChange={(e) => setDecisionApiKey(e.target.value)}
								placeholder={
									config?.hasDecisionApiKey
										? 'Leave blank to keep current'
										: 'Defaults to API Key'
								}
								className="font-mono text-xs"
							/>
						</div>
					</div>

					{mutation.isError && (
						<div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
							{mutation.error instanceof Error
								? mutation.error.message
								: String(mutation.error)}
						</div>
					)}

					<DialogFooter className="sm:items-center">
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
