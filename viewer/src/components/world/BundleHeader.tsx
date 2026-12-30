import type { ParsedBundle } from '@alice/shared';
import { Badge } from '@alice/shared/components/ui/badge';
import { Button } from '@alice/shared/components/ui/button';
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from '@alice/shared/components/ui/tooltip';
import {
	ArrowRight,
	Info,
	Loader2,
	Pencil,
	Play,
	Sparkles,
	Square,
	Trash2,
} from 'lucide-react';
import { WorldStatusBadge } from './dialogs/WorldDetailsDialog.tsx';

interface BundleHeaderProps {
	bundle: ParsedBundle;
	isEnchantingThis: boolean;
	isExternalEnchanting: boolean;
	isOtherEnchanting: boolean;
	hasActiveRunForWorld: boolean;
	isStartingEnchant: boolean;
	isCancellingEnchant: boolean;
	onOpenDetails: () => void;
	onEditWorld: () => void;
	onDeleteWorld: () => void;
	onStartRun: () => void;
	onCancelEnchant: () => void;
	onClickEnchant: () => void;
	onViewRuns: () => void;
}

export function BundleHeader({
	bundle,
	isEnchantingThis,
	isExternalEnchanting,
	isOtherEnchanting,
	hasActiveRunForWorld,
	isStartingEnchant,
	isCancellingEnchant,
	onOpenDetails,
	onEditWorld,
	onDeleteWorld,
	onStartRun,
	onCancelEnchant,
	onClickEnchant,
	onViewRuns,
}: BundleHeaderProps) {
	const isAnyEnchanting = isEnchantingThis || isExternalEnchanting;

	return (
		<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
			<div className="flex flex-wrap items-center gap-2 min-w-0">
				<h1 className="font-serif text-[1.75rem] font-semibold leading-tight tracking-tight wrap-anywhere sm:text-[2rem]">
					{bundle.title}
				</h1>
				<WorldStatusBadge
					hasBundle={bundle.hasBundle}
					auditStatus={bundle.auditStatus}
					sourceStatus={bundle.sourceStatus}
				/>
				{isExternalEnchanting && (
					<Badge variant="secondary" className="gap-1.5 font-normal">
						<span className="size-2 rounded-full bg-amber-500 animate-pulse" />
						Enchanting (CLI)
					</Badge>
				)}
			</div>

			<div className="alice-world-actions flex flex-wrap items-center gap-1.5 sm:gap-2">
				<div className="flex items-center gap-[inherit]">
					<Tooltip>
						<TooltipTrigger
							render={
								<Button
									size="icon-sm"
									variant="outline"
									onClick={onOpenDetails}
									aria-label="World details"
								/>
							}
						>
							<Info className="size-3.5" strokeWidth={1.75} />
						</TooltipTrigger>
						<TooltipContent>World details & premise</TooltipContent>
					</Tooltip>
					<Tooltip>
						<TooltipTrigger render={<span className="inline-flex" />}>
							<Button
								size="icon-sm"
								variant="outline"
								disabled={isAnyEnchanting}
								onClick={onEditWorld}
								aria-label="Edit world"
							>
								<Pencil className="size-3.5" strokeWidth={1.75} />
							</Button>
						</TooltipTrigger>
						<TooltipContent>
							{isExternalEnchanting
								? 'Cannot edit while enchanting in CLI'
								: isEnchantingThis
									? 'Cannot edit while enchanting'
									: 'Edit world.yaml'}
						</TooltipContent>
					</Tooltip>
					<Tooltip>
						<TooltipTrigger render={<span className="inline-flex" />}>
							<Button
								size="icon-sm"
								variant="outline"
								disabled={isAnyEnchanting || hasActiveRunForWorld}
								onClick={onDeleteWorld}
								aria-label="Delete world"
								className="text-muted-foreground hover:text-destructive"
							>
								<Trash2 className="size-3.5" strokeWidth={1.75} />
							</Button>
						</TooltipTrigger>
						<TooltipContent>
							{isExternalEnchanting
								? 'Cannot delete while enchanting in CLI'
								: isEnchantingThis
									? 'Cancel enchant before deleting'
									: hasActiveRunForWorld
										? 'End active run before deleting'
										: 'Delete world'}
						</TooltipContent>
					</Tooltip>
				</div>
				<div className="flex flex-wrap items-center gap-[inherit]">
					{bundle.hasBundle && (
						<Button size="sm" variant="gilt" onClick={onStartRun}>
							<Play className="size-3.5" strokeWidth={1.75} />
							Start Run
						</Button>
					)}
					{isEnchantingThis ? (
						<Button
							size="sm"
							variant="destructive"
							disabled={isCancellingEnchant}
							onClick={onCancelEnchant}
						>
							<Square className="size-3.5" strokeWidth={1.75} />
							Cancel Enchant
						</Button>
					) : (
						bundle.hasWorldYaml && (
							<Tooltip>
								<TooltipTrigger render={<span className="inline-flex" />}>
									<Button
										size="sm"
										variant={bundle.hasBundle ? 'outline' : 'gilt'}
										disabled={
											isStartingEnchant ||
											isOtherEnchanting ||
											isExternalEnchanting
										}
										onClick={onClickEnchant}
									>
										{isStartingEnchant ? (
											<Loader2
												className="size-3.5 animate-spin"
												strokeWidth={1.75}
											/>
										) : (
											<Sparkles
												className={
													bundle.hasBundle
														? 'size-3.5 text-wonderland-gold'
														: 'size-3.5'
												}
												strokeWidth={1.75}
											/>
										)}
										{bundle.hasBundle ? 'Re-enchant' : 'Enchant'}
									</Button>
								</TooltipTrigger>
								<TooltipContent>
									{isExternalEnchanting
										? 'Enchantment is currently running in CLI'
										: bundle.hasBundle
											? "Rebuild this world's sites, lore, files, and seed pages"
											: 'Generate sites, lore, files, and seed pages for this world'}
								</TooltipContent>
							</Tooltip>
						)
					)}
					{bundle.hasBundle && (
						<Button size="sm" variant="outline" onClick={onViewRuns}>
							Runs
							<ArrowRight className="size-3.5" strokeWidth={1.75} />
						</Button>
					)}
				</div>
			</div>
		</div>
	);
}
