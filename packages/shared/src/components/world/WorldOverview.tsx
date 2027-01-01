import { Lock, Search, Shield } from 'lucide-react';
import type { WorldSnapshot } from '../../lib/parsers/parseWorld.ts';
import { formatPremise } from '../../lib/utils.ts';
import { MarkdownView } from '../MarkdownView.tsx';
import { Badge } from '../ui/badge.tsx';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card.tsx';

export function WorldOverview({ world }: { world: WorldSnapshot }) {
	const { premise, vm, sites } = world;
	const fields = [
		['Guest', [vm?.username, vm?.hostname].filter(Boolean).join('@')],
		['Model alias', vm?.modelAlias],
		['Inference endpoint', vm?.inferenceUrl],
	].filter(([, value]) => value);
	return (
		<div className="space-y-5">
			<section className="space-y-2">
				<h3 className="font-serif text-xl font-semibold">World background</h3>
				{premise ? (
					<MarkdownView content={formatPremise(premise)} />
				) : (
					<p className="text-muted-foreground">
						This recording has no saved premise.
					</p>
				)}
			</section>
			{fields.length > 0 && (
				<Card size="sm" className="gap-2 bg-muted/30">
					<CardHeader>
						<CardTitle className="font-serif font-semibold">Guest VM</CardTitle>
					</CardHeader>
					<CardContent>
						<dl className="flex flex-wrap gap-x-7 gap-y-3 text-xs">
							{fields.map(([label, value]) => (
								<div key={label} className="min-w-0 space-y-1">
									<dt className="text-muted-foreground">{label}</dt>
									<dd className="font-mono">{value}</dd>
								</div>
							))}
						</dl>
					</CardContent>
				</Card>
			)}
			{sites.length > 0 && (
				<section className="space-y-3">
					<h3 className="font-serif text-xl font-semibold">
						Composed sites ({sites.length})
					</h3>
					{sites.map((site) => (
						<Card key={site.host} size="sm" className="gap-2">
							<CardContent className="gap-2">
								<div className="flex flex-wrap items-center gap-2">
									<span className="font-mono text-sm font-semibold text-wonderland-teal">
										{site.host}
									</span>
									{site.private && (
										<Badge variant="secondary">
											<Lock />
											Private
										</Badge>
									)}
									{site.title !== site.host && (
										<span className="text-muted-foreground">{site.title}</span>
									)}
								</div>
								{site.description && (
									<p className="leading-relaxed">{site.description}</p>
								)}
								{Boolean(site.urlPatterns?.length) && (
									<div className="flex flex-wrap gap-1.5">
										{site.urlPatterns?.map((pattern) => (
											<Badge
												key={pattern}
												variant="outline"
												className="h-auto max-w-full whitespace-normal font-mono"
											>
												{pattern}
											</Badge>
										))}
									</div>
								)}
							</CardContent>
						</Card>
					))}
				</section>
			)}
		</div>
	);
}

export function WorldRoutingPanel({ routing }: Pick<WorldSnapshot, 'routing'>) {
	const policies = [
		['Passthrough', routing.passthrough, 'text-wonderland-teal'],
		['Augment', routing.augment, 'text-wonderland-gold'],
		['Blocked', routing.block, 'text-wonderland-ruby'],
	] as const;
	return (
		<div className="divide-y">
			<div className="flex flex-wrap items-center justify-between gap-2 pb-4">
				<div className="inline-flex items-center gap-2 font-medium">
					<Shield className="size-4 text-wonderland-gold" />
					External traffic policy
				</div>
				<Badge variant="secondary" className="font-mono">
					{routing.external}
				</Badge>
			</div>
			<div className="flex flex-wrap items-center justify-between gap-2 py-4">
				<div className="inline-flex items-center gap-2 font-medium">
					<Search className="size-4 text-wonderland-indigo" />
					Web search tool
				</div>
				<Badge
					variant={routing.search !== false ? 'secondary' : 'outline'}
					className="font-mono"
				>
					{routing.search !== false ? 'enabled' : 'disabled'}
				</Badge>
			</div>
			{policies.map(([title, hosts, ink]) => (
				<section key={title} className="space-y-2 py-4">
					<h3 className="font-serif text-base font-semibold">
						{title} ({hosts.length})
					</h3>
					{hosts.length === 0 ? (
						<p className="text-muted-foreground">None configured.</p>
					) : (
						<div className="flex flex-wrap gap-1.5">
							{hosts.map((host) => (
								<Badge
									key={host}
									variant="outline"
									className={`h-auto max-w-full whitespace-normal font-mono ${ink}`}
								>
									{host}
								</Badge>
							))}
						</div>
					)}
				</section>
			))}
		</div>
	);
}
