import type { ParsedBundle, WorldSummary } from '@alice/shared';
import { Alert, AlertDescription } from '@alice/shared/components/ui/alert';
import { Button } from '@alice/shared/components/ui/button';
import { Calendar } from '@alice/shared/components/ui/calendar';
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
	Popover,
	PopoverContent,
	PopoverTrigger,
} from '@alice/shared/components/ui/popover';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@alice/shared/components/ui/select';
import { Textarea } from '@alice/shared/components/ui/textarea';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CalendarIcon, Clock, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createWorld, fetchWorldDetail, updateWorld } from '@/lib/api';
import { WorldLoreFields } from './WorldLoreFields.tsx';
import { WorldRoutingFields } from './WorldRoutingFields.tsx';
import {
	buildWorldSourceFromForm,
	currentUtcInputValue,
	emptyWorldFormState,
	hasCustomRouting,
	isValidWorldSlug,
	slugifyWorldName,
	utcInputTime,
	utcInputToDate,
	type WorldFormState,
	withUtcDate,
	withUtcTime,
	worldSourceToFormState,
} from './worldFormUtils.ts';

interface WorldEditorDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	mode: 'create' | 'edit';
	existingWorlds: WorldSummary[];
	editingBundle?: ParsedBundle | null;
	onSaved: (worldName: string) => void;
}

const BLANK_TEMPLATE = '__blank__';

function initialFormForMode(
	mode: 'create' | 'edit',
	editingBundle?: ParsedBundle | null,
): WorldFormState {
	if (mode === 'edit' && editingBundle) {
		const source = editingBundle.worldSource ?? {
			title: editingBundle.title,
			now: editingBundle.clock,
			premise: editingBundle.premise,
			...(editingBundle.vm ? { vm: editingBundle.vm } : {}),
			...(editingBundle.setup ? { setup: editingBundle.setup } : {}),
			routing: editingBundle.routing,
			lore: [],
		};
		return worldSourceToFormState(source, {
			fallbackTitle: editingBundle.title,
		});
	}
	return emptyWorldFormState();
}

function WorldEditorForm({
	mode,
	existingWorlds,
	editingBundle,
	onClose,
	onSaved,
	onPendingChange,
}: Omit<WorldEditorDialogProps, 'open' | 'onOpenChange'> & {
	onClose: () => void;
	onPendingChange: (pending: boolean) => void;
}) {
	const queryClient = useQueryClient();
	const [form, setForm] = useState<WorldFormState>(() =>
		initialFormForMode(mode, editingBundle),
	);
	const [templateWorld, setTemplateWorld] = useState<string>(BLANK_TEMPLATE);
	const [appliedTemplate, setAppliedTemplate] =
		useState<string>(BLANK_TEMPLATE);
	const [calendarOpen, setCalendarOpen] = useState(false);
	const [routingOpen, setRoutingOpen] = useState(() =>
		hasCustomRouting(initialFormForMode(mode, editingBundle)),
	);
	const [validationError, setValidationError] = useState<string | null>(null);
	const nextLoreKey = useRef(1);

	const templateCandidates = useMemo(
		() => existingWorlds.filter((w) => w.hasWorldYaml),
		[existingWorlds],
	);
	const existingSlugSet = useMemo(
		() => new Set(existingWorlds.map((w) => w.name.toLowerCase())),
		[existingWorlds],
	);

	const templateQuery = useQuery({
		queryKey: ['world', templateWorld],
		queryFn: ({ signal }) => fetchWorldDetail(templateWorld, signal),
		enabled: mode === 'create' && templateWorld !== BLANK_TEMPLATE,
	});

	useEffect(() => {
		if (
			mode !== 'create' ||
			templateWorld === BLANK_TEMPLATE ||
			appliedTemplate === templateWorld ||
			!templateQuery.data
		) {
			return;
		}
		const detail = templateQuery.data;
		const source = detail.worldSource ?? {
			title: detail.title,
			now: detail.clock,
			premise: detail.premise,
			...(detail.vm ? { vm: detail.vm } : {}),
			...(detail.setup ? { setup: detail.setup } : {}),
			routing: detail.routing,
			lore: [],
		};
		const next = worldSourceToFormState(source, {
			asCopy: true,
			fallbackTitle: detail.title,
		});
		setForm(next);
		setRoutingOpen(hasCustomRouting(next));
		setAppliedTemplate(templateWorld);
	}, [mode, templateWorld, appliedTemplate, templateQuery.data]);

	const derivedSlug =
		mode === 'edit'
			? (editingBundle?.name ?? '')
			: slugifyWorldName(form.title);

	const slugError = useMemo(() => {
		if (mode === 'edit') return null;
		if (!form.title.trim()) return null;
		if (!derivedSlug || !isValidWorldSlug(derivedSlug)) {
			return 'World name must contain at least one letter or digit to form a valid folder slug.';
		}
		if (existingSlugSet.has(derivedSlug)) {
			return `A world named "${derivedSlug}" already exists.`;
		}
		return null;
	}, [mode, form.title, derivedSlug, existingSlugSet]);

	const saveMutation = useMutation({
		mutationFn: async () => {
			if (mode === 'create') {
				if (!form.title.trim()) throw new Error('World name is required.');
				if (slugError) throw new Error(slugError);
			}
			const { source, error } = buildWorldSourceFromForm(form);
			if (error || !source) {
				throw new Error(error ?? 'Invalid world configuration.');
			}
			if (mode === 'create') {
				const created = await createWorld(derivedSlug, source);
				return created.name;
			}
			const targetName = editingBundle?.name;
			if (!targetName) throw new Error('Missing world name');
			await updateWorld(targetName, source);
			return targetName;
		},
		onSuccess: async (savedName) => {
			await Promise.all([
				queryClient.refetchQueries({ queryKey: ['worlds'] }),
				queryClient.refetchQueries({ queryKey: ['world', savedName] }),
			]);
			onClose();
			onSaved(savedName);
		},
	});

	useEffect(() => {
		onPendingChange(saveMutation.isPending);
		return () => onPendingChange(false);
	}, [saveMutation.isPending, onPendingChange]);

	const handleTemplateChange = (value: string) => {
		setTemplateWorld(value);
		setValidationError(null);
		if (value === BLANK_TEMPLATE) {
			setAppliedTemplate(BLANK_TEMPLATE);
			setForm(emptyWorldFormState());
			setRoutingOpen(false);
		}
	};

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		setValidationError(null);
		saveMutation.reset();
		if (slugError) {
			setValidationError(slugError);
			return;
		}
		saveMutation.mutate();
	};

	const errorMessage =
		validationError ??
		(templateQuery.isError
			? templateQuery.error instanceof Error
				? templateQuery.error.message
				: 'Failed to load template world'
			: null) ??
		(saveMutation.isError
			? saveMutation.error instanceof Error
				? saveMutation.error.message
				: String(saveMutation.error)
			: null);

	return (
		<form
			id="world-editor-form"
			onSubmit={handleSubmit}
			className="flex flex-col min-h-0 flex-1 overflow-hidden"
		>
			<div className="flex-1 min-h-0 overflow-y-auto">
				<div className="px-6 py-5 space-y-5">
					{mode === 'create' && templateCandidates.length > 0 && (
						<div className="space-y-1.5">
							<Label>Start from</Label>
							<div className="flex items-center gap-2">
								<Select
									value={templateWorld}
									onValueChange={(v) => {
										if (v) handleTemplateChange(v);
									}}
									disabled={templateQuery.isFetching}
								>
									<SelectTrigger className="w-full text-xs">
										<SelectValue>
											{templateWorld === BLANK_TEMPLATE
												? 'Blank world'
												: (templateCandidates.find(
														(w) => w.name === templateWorld,
													)?.title ?? templateWorld)}
										</SelectValue>
									</SelectTrigger>
									<SelectContent>
										<SelectItem value={BLANK_TEMPLATE}>Blank world</SelectItem>
										{templateCandidates.map((w) => (
											<SelectItem key={w.name} value={w.name}>
												{w.title}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
								{templateQuery.isFetching && (
									<Loader2 className="size-4 animate-spin text-muted-foreground shrink-0" />
								)}
							</div>
						</div>
					)}

					<div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_20rem]">
						<div className="space-y-1.5">
							<Label htmlFor="world-title">World Name</Label>
							<Input
								id="world-title"
								value={form.title}
								onChange={(e) =>
									setForm((prev) => ({ ...prev, title: e.target.value }))
								}
								required={mode === 'create'}
							/>
							{slugError && (
								<p className="text-xs text-destructive">{slugError}</p>
							)}
						</div>

						<div className="space-y-1.5">
							<Label htmlFor="world-clock-time">World Clock (UTC)</Label>
							<div className="flex flex-wrap items-center gap-1.5">
								<Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
									<PopoverTrigger
										render={
											<Button
												type="button"
												variant="outline"
												className="flex-1 justify-start font-mono text-xs font-normal"
											/>
										}
									>
										<CalendarIcon className="size-3.5 text-muted-foreground" />
										{form.nowUtc.split('T')[0] || 'Pick date'}
									</PopoverTrigger>
									<PopoverContent align="start" className="w-auto p-0">
										<Calendar
											mode="single"
											captionLayout="dropdown"
											startMonth={new Date(1970, 0)}
											endMonth={new Date(2099, 11)}
											selected={utcInputToDate(form.nowUtc)}
											defaultMonth={utcInputToDate(form.nowUtc)}
											onSelect={(date) => {
												if (!date) return;
												setForm((prev) => ({
													...prev,
													nowUtc: withUtcDate(prev.nowUtc, date),
												}));
												setCalendarOpen(false);
											}}
										/>
									</PopoverContent>
								</Popover>
								<Input
									id="world-clock-time"
									type="time"
									value={utcInputTime(form.nowUtc)}
									onChange={(e) =>
										setForm((prev) => ({
											...prev,
											nowUtc: withUtcTime(prev.nowUtc, e.target.value),
										}))
									}
									aria-label="UTC time (HH:mm)"
									className="w-26 font-mono text-xs"
									required
								/>
								<Button
									type="button"
									variant="outline"
									size="sm"
									onClick={() =>
										setForm((prev) => ({
											...prev,
											nowUtc: currentUtcInputValue(),
										}))
									}
									title="Set to current UTC time"
								>
									<Clock className="size-3.5" />
									Now
								</Button>
							</div>
						</div>
					</div>

					<div className="space-y-1.5">
						<Label htmlFor="world-premise">Premise</Label>
						<Textarea
							id="world-premise"
							className="max-h-52"
							value={form.premise}
							onChange={(e) =>
								setForm((prev) => ({ ...prev, premise: e.target.value }))
							}
							rows={5}
							required
						/>
					</div>

					<WorldRoutingFields
						open={routingOpen}
						onOpenChange={setRoutingOpen}
						form={form}
						onPatch={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
					/>

					<WorldLoreFields
						lore={form.lore}
						onAdd={() => {
							const idx = form.lore.length + 1;
							const key = `new-lore-${nextLoreKey.current++}`;
							setForm((prev) => ({
								...prev,
								lore: [
									...prev.lore,
									{
										key,
										id: `lore-${idx}`,
										content: '',
										isPrivate: false,
										isSecret: false,
									},
								],
							}));
						}}
						onUpdate={(key, patch) =>
							setForm((prev) => ({
								...prev,
								lore: prev.lore.map((item) =>
									item.key === key ? { ...item, ...patch } : item,
								),
							}))
						}
						onRemove={(key) =>
							setForm((prev) => ({
								...prev,
								lore: prev.lore.filter((item) => item.key !== key),
							}))
						}
					/>

					{errorMessage && (
						<Alert variant="destructive">
							<AlertCircle className="size-4" />
							<AlertDescription>{errorMessage}</AlertDescription>
						</Alert>
					)}
				</div>
			</div>

			<DialogFooter className="px-6 py-4 border-t bg-popover shrink-0">
				<Button
					type="button"
					variant="outline"
					disabled={saveMutation.isPending}
					onClick={onClose}
				>
					Cancel
				</Button>
				<Button
					variant="gilt"
					type="submit"
					disabled={
						saveMutation.isPending ||
						templateQuery.isFetching ||
						Boolean(slugError)
					}
				>
					{saveMutation.isPending && (
						<Loader2 className="mr-1.5 size-3.5 animate-spin" />
					)}
					{mode === 'create' ? 'Create World' : 'Save Changes'}
				</Button>
			</DialogFooter>
		</form>
	);
}

export function WorldEditorDialog({
	open,
	onOpenChange,
	mode,
	existingWorlds,
	editingBundle,
	onSaved,
}: WorldEditorDialogProps) {
	const [isSaving, setIsSaving] = useState(false);
	const formKey = `${mode}:${mode === 'edit' ? (editingBundle?.name ?? '') : 'new'}`;

	return (
		<Dialog
			open={open}
			onOpenChange={(nextOpen) => {
				if (!nextOpen && isSaving) return;
				onOpenChange(nextOpen);
			}}
		>
			<DialogContent className="sm:max-w-2xl max-h-[88vh] flex flex-col gap-0 p-0 overflow-hidden">
				<DialogHeader className="px-6 pt-6 pb-4 border-b shrink-0">
					<DialogTitle>
						{mode === 'create'
							? 'New World'
							: `Edit ${editingBundle?.title ?? ''}`}
					</DialogTitle>
				</DialogHeader>

				{open && (
					<WorldEditorForm
						key={formKey}
						mode={mode}
						existingWorlds={existingWorlds}
						editingBundle={editingBundle}
						onClose={() => onOpenChange(false)}
						onSaved={onSaved}
						onPendingChange={setIsSaving}
					/>
				)}
			</DialogContent>
		</Dialog>
	);
}
