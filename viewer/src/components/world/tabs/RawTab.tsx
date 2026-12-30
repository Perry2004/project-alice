import type { ParsedBundle } from '@alice/shared';
import { CodeBlock } from '@alice/shared';
import { Tabs, TabsList, TabsTrigger } from '@alice/shared/components/ui/tabs';
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from '@alice/shared/components/ui/tooltip';
import type { RawSource } from '@/lib/store';

function resolveRawSource(
	preferred: RawSource,
	bundle: ParsedBundle,
): RawSource {
	const available: Record<RawSource, boolean> = {
		bundle: Boolean(bundle.rawBundleYaml),
		world: Boolean(bundle.rawWorldYaml),
		enchant: Boolean(bundle.enchantTrace),
	};
	if (available[preferred]) return preferred;
	if (available.bundle) return 'bundle';
	if (available.world) return 'world';
	return 'enchant';
}

export function RawTab({
	bundle,
	rawSource,
	onRawSourceChange,
}: {
	bundle: ParsedBundle;
	rawSource: RawSource;
	onRawSourceChange: (source: RawSource) => void;
}) {
	const effective = resolveRawSource(rawSource, bundle);
	const codeBySource: Record<RawSource, string> = {
		bundle: bundle.rawBundleYaml,
		world: bundle.rawWorldYaml ?? '',
		enchant: bundle.enchantTrace?.rawJsonl ?? '',
	};

	const rawTabs: Array<{
		value: RawSource;
		label: string;
		disabledReason: string | null;
	}> = [
		{
			value: 'bundle',
			label: 'Bundle YAML',
			disabledReason: bundle.rawBundleYaml
				? null
				: 'Enchant this world to generate the bundle YAML',
		},
		{
			value: 'world',
			label: 'World YAML',
			disabledReason: bundle.rawWorldYaml
				? null
				: 'No world.yaml source file found for this world',
		},
		{
			value: 'enchant',
			label: 'Enchant Trace',
			disabledReason: bundle.enchantTrace
				? null
				: 'Enchant this world to generate the raw trace',
		},
	];

	return (
		<div className="space-y-4">
			<Tabs
				value={effective}
				onValueChange={(v) => onRawSourceChange(v as RawSource)}
			>
				<TabsList className="flex-wrap justify-start rounded-2xl gap-1 **:data-[slot=tabs-trigger]:flex-none">
					{rawTabs.map((tab) =>
						tab.disabledReason ? (
							<Tooltip key={tab.value}>
								<TooltipTrigger render={<span className="inline-flex" />}>
									<TabsTrigger value={tab.value} disabled className="text-xs">
										{tab.label}
									</TabsTrigger>
								</TooltipTrigger>
								<TooltipContent>{tab.disabledReason}</TooltipContent>
							</Tooltip>
						) : (
							<TabsTrigger
								key={tab.value}
								value={tab.value}
								className="text-xs"
							>
								{tab.label}
							</TabsTrigger>
						),
					)}
				</TabsList>
			</Tabs>

			<CodeBlock
				code={codeBySource[effective]}
				language={effective === 'enchant' ? 'json' : 'yaml'}
				defaultWrap={effective === 'enchant'}
				maxHeightClass="max-h-150"
			/>
		</div>
	);
}
