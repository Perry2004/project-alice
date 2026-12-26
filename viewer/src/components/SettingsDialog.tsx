import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, KeyRound, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select';
import { updateConfig } from '../lib/api.ts';
import {
	type AppConfigUpdate,
	type PublicAppConfig,
	THINKING_LEVELS,
	type ThinkingLevel,
	type WorldSummary,
} from '../lib/types.ts';

export function SettingsDialog({
	open,
	onOpenChange,
	config,
	worlds,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	config: PublicAppConfig | undefined;
	worlds: WorldSummary[];
}) {
	const queryClient = useQueryClient();
	const [baseUrl, setBaseUrl] = useState('');
	const [model, setModel] = useState('');
	const [worldModel, setWorldModel] = useState('');
	const [enrichModel, setEnrichModel] = useState('');
	const [decisionModel, setDecisionModel] = useState('');
	const [decisionUrl, setDecisionUrl] = useState('');
	const [thinking, setThinking] = useState<ThinkingLevel>('off');
	const [world, setWorld] = useState('');
	const [apiKey, setApiKey] = useState('');
	const [decisionApiKey, setDecisionApiKey] = useState('');
	const [savedNotice, setSavedNotice] = useState(false);

	useEffect(() => {
		if (!open || !config) return;
		setBaseUrl(config.baseUrl);
		setModel(config.model);
		setWorldModel(config.worldModel);
		setEnrichModel(config.enrichModel);
		setDecisionModel(config.decisionModel);
		setDecisionUrl(config.decisionUrl);
		setThinking(config.thinking);
		setWorld(config.world);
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
			enrichModel: enrichModel.trim(),
			decisionModel: decisionModel.trim(),
			decisionUrl: decisionUrl.trim(),
			thinking,
			world: world.trim(),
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
					<DialogDescription>
						Saved to <code className="font-mono text-xs">.env</code> (mode
						0600). API keys are write-only and never returned to the browser.
					</DialogDescription>
				</DialogHeader>

				<form onSubmit={handleSubmit} className="space-y-4">
					<div className="space-y-1.5">
						<Label htmlFor="alice-base-url">Base URL (ALICE_BASE_URL)</Label>
						<Input
							id="alice-base-url"
							value={baseUrl}
							onChange={(e) => setBaseUrl(e.target.value)}
							placeholder="https://api.openai.com/v1"
							className="font-mono text-xs"
						/>
					</div>

					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div className="space-y-1.5">
							<Label htmlFor="alice-model">Agent Model</Label>
							<Input
								id="alice-model"
								value={model}
								onChange={(e) => setModel(e.target.value)}
								placeholder="ALICE_MODEL"
								className="font-mono text-xs"
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="alice-world-model">World Model</Label>
							<Input
								id="alice-world-model"
								value={worldModel}
								onChange={(e) => setWorldModel(e.target.value)}
								placeholder="ALICE_WORLD_MODEL"
								className="font-mono text-xs"
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="alice-enrich-model">Enrich Model</Label>
							<Input
								id="alice-enrich-model"
								value={enrichModel}
								onChange={(e) => setEnrichModel(e.target.value)}
								placeholder="ALICE_ENRICH_MODEL"
								className="font-mono text-xs"
							/>
						</div>
						<div className="space-y-1.5">
							<Label htmlFor="alice-decision-model">Decision Model</Label>
							<Input
								id="alice-decision-model"
								value={decisionModel}
								onChange={(e) => setDecisionModel(e.target.value)}
								placeholder="ALICE_DECISION_MODEL"
								className="font-mono text-xs"
							/>
						</div>
					</div>

					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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

						<div className="space-y-1.5">
							<Label>Default World</Label>
							{worlds.length > 0 ? (
								<Select
									value={world || '__none__'}
									onValueChange={(v) => {
										setWorld(v && v !== '__none__' ? v : '');
									}}
								>
									<SelectTrigger className="w-full font-mono text-xs">
										<SelectValue placeholder="None" />
									</SelectTrigger>
									<SelectContent>
										<SelectItem
											value="__none__"
											className="text-xs text-muted-foreground"
										>
											(none)
										</SelectItem>
										{worlds.map((w) => (
											<SelectItem
												key={w.name}
												value={w.name}
												className="font-mono text-xs"
											>
												{w.name}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							) : (
								<Input
									value={world}
									onChange={(e) => setWorld(e.target.value)}
									placeholder="world name"
									className="font-mono text-xs"
								/>
							)}
						</div>
					</div>

					<div className="space-y-1.5">
						<Label htmlFor="alice-decision-url">
							Decision Base URL (optional)
						</Label>
						<Input
							id="alice-decision-url"
							value={decisionUrl}
							onChange={(e) => setDecisionUrl(e.target.value)}
							placeholder="Defaults to Base URL"
							className="font-mono text-xs"
						/>
					</div>

					<div className="space-y-3 rounded-lg border bg-muted/20 p-3">
						<div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
							<KeyRound className="size-3.5" />
							API Keys (leave blank to keep current value)
						</div>

						<div className="space-y-1.5">
							<div className="flex items-center justify-between gap-2">
								<Label htmlFor="alice-api-key" className="text-xs">
									ALICE_API_KEY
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
										? '•••••••• (enter new key to replace)'
										: 'Enter API key'
								}
								className="font-mono text-xs"
							/>
						</div>

						<div className="space-y-1.5">
							<div className="flex items-center justify-between gap-2">
								<Label htmlFor="alice-decision-api-key" className="text-xs">
									ALICE_DECISION_API_KEY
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
										? '•••••••• (enter new key to replace)'
										: 'Optional (defaults to ALICE_API_KEY)'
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

					<DialogFooter className="items-center">
						{savedNotice && (
							<span className="mr-auto flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
								<Check className="size-3.5" />
								Saved to .env
							</span>
						)}
						<Button
							type="button"
							variant="outline"
							onClick={() => onOpenChange(false)}
						>
							Close
						</Button>
						<Button type="submit" disabled={mutation.isPending}>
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
