import type { ParsedBundle } from '@alice/shared';
import { formatIsoShort, WorldPremise } from '@alice/shared';
import { Badge } from '@alice/shared/components/ui/badge';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from '@alice/shared/components/ui/dialog';
import { Separator } from '@alice/shared/components/ui/separator';
import {
	CircleDashed,
	Clock,
	Cpu,
	Globe,
	Lock,
	ShieldAlert,
	ShieldCheck,
} from 'lucide-react';

export function WorldStatusBadge({
	hasBundle,
	auditStatus,
	sourceStatus,
}: Pick<ParsedBundle, 'hasBundle' | 'auditStatus' | 'sourceStatus'>) {
	const Icon = !hasBundle
		? CircleDashed
		: auditStatus === 'approved' ||
				auditStatus === 'passed' ||
				auditStatus === 'fresh'
			? ShieldCheck
			: ShieldAlert;

	const isStale = sourceStatus === 'stale';

	return (
		<Badge
			variant={sourceStatus === 'fresh' ? 'secondary' : 'outline'}
			className={
				isStale
					? 'capitalize border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400'
					: 'capitalize'
			}
		>
			<Icon className="size-3" />
			{auditStatus}
		</Badge>
	);
}

export function WorldDetailsDialog({
	open,
	onOpenChange,
	bundle,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	bundle: ParsedBundle;
}) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
				<DialogHeader>
					<div className="flex flex-wrap items-center gap-2">
						<DialogTitle>{bundle.title}</DialogTitle>
						<WorldStatusBadge
							hasBundle={bundle.hasBundle}
							auditStatus={bundle.auditStatus}
							sourceStatus={bundle.sourceStatus}
						/>
					</div>
					<DialogDescription className="font-mono text-xs wrap-anywhere">
						{bundle.name}
					</DialogDescription>
				</DialogHeader>

				<div className="min-w-0 space-y-4 text-sm wrap-anywhere">
					{bundle.premise && (
						<div className="min-w-0 space-y-1.5">
							<div className="font-serif text-base font-semibold">Premise</div>
							<WorldPremise key={bundle.name} premise={bundle.premise} />
						</div>
					)}

					{(bundle.allowedHosts.length > 0 ||
						bundle.privateHosts.length > 0) && (
						<div className="space-y-1.5">
							<div className="font-serif text-base font-semibold">Hosts</div>
							<div className="flex flex-wrap gap-1.5">
								{bundle.allowedHosts.map((host) => (
									<Badge
										key={host}
										variant="outline"
										className="h-auto max-w-full whitespace-normal font-mono"
									>
										<Globe className="size-3 text-muted-foreground" />
										{host}
									</Badge>
								))}
								{bundle.privateHosts.map((host) => (
									<Badge
										key={host}
										variant="secondary"
										className="h-auto max-w-full whitespace-normal font-mono"
									>
										<Lock className="size-3" />
										{host}
									</Badge>
								))}
							</div>
						</div>
					)}

					<Separator />

					<dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
						<div>
							<dt className="text-muted-foreground">World Clock</dt>
							<dd className="font-mono mt-0.5 inline-flex items-center gap-1.5">
								<Clock className="size-3 text-muted-foreground" />
								{formatIsoShort(bundle.clock)}
							</dd>
						</div>
						<div>
							<dt className="text-muted-foreground">Builder Model</dt>
							<dd className="font-mono mt-0.5 inline-flex items-center gap-1.5 break-all">
								<Cpu className="size-3 text-muted-foreground shrink-0" />
								{bundle.builderModel}
							</dd>
						</div>
						<div>
							<dt className="text-muted-foreground">External Routing</dt>
							<dd className="font-mono mt-0.5">{bundle.routing.external}</dd>
						</div>
						<div>
							<dt className="text-muted-foreground">Web Search</dt>
							<dd className="font-mono mt-0.5">
								{bundle.routing.search !== false ? 'enabled' : 'disabled'}
							</dd>
						</div>
						<div className="col-span-2">
							<dt className="text-muted-foreground">Bundle Contents</dt>
							<dd className="font-mono mt-0.5">
								{bundle.sites.length} sites · {bundle.seedPages.length} pages ·{' '}
								{bundle.homeFiles.length} files · {bundle.lore.length} lore
							</dd>
						</div>
					</dl>
				</div>
			</DialogContent>
		</Dialog>
	);
}
