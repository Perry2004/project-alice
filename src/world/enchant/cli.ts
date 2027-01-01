import type { Command, Option } from 'commander';
import type {
	CliConfig,
	GlobalProviderDefaults,
	LlmRole,
	ResolvedRoleConfig,
	ThinkingLevel,
} from '../../config.ts';
import { defaultBundlePath, resolveWorldLocation } from '../bundle.ts';

export function registerEnchantCommand(
	program: Command,
	helpers: {
		envOption: (
			flags: string,
			description: string,
			envName: string,
			defaultValue?: string,
		) => Option;
		apiTypeOption: () => Option;
		baseUrlOption: () => Option;
		thinkingOption: () => Option;
		readGlobalProvider: (opts: {
			apiType?: string;
			baseUrl?: string;
			thinking?: string;
		}) => GlobalProviderDefaults;
		resolveRoleProvider: (
			role: LlmRole,
			globalDefaults: GlobalProviderDefaults,
			overrides: {
				model: string;
				apiType?: string;
				baseUrl?: string;
				thinking?: string;
				cliThinkingOverride?: ThinkingLevel;
				roleThinkingExplicit?: boolean;
			},
		) => ResolvedRoleConfig;
		requireModel: (value: string | undefined, label: string) => string;
	},
	onParsed: (config: CliConfig) => void,
) {
	program
		.command('enchant')
		.description('Enchant a world definition into a bundle')
		.addOption(
			helpers.envOption(
				'--world <name-or-path>',
				'World name or YAML path',
				'ALICE_WORLD',
			),
		)
		.option('--out <path>', 'Output bundle path')
		.addOption(helpers.apiTypeOption())
		.addOption(helpers.baseUrlOption())
		.addOption(helpers.thinkingOption())
		.addOption(
			helpers.envOption(
				'--enchant-model <id>',
				'World enchantment model ID',
				'ALICE_ENCHANT_MODEL',
			),
		)
		.addOption(
			helpers.envOption(
				'--enchant-api-type <type>',
				'Enchant role API type override',
				'ALICE_ENCHANT_API_TYPE',
			),
		)
		.addOption(
			helpers.envOption(
				'--enchant-base-url <url>',
				'Enchant role base URL override',
				'ALICE_ENCHANT_BASE_URL',
			),
		)
		.addOption(
			helpers.envOption(
				'--enchant-thinking <level>',
				'Enchant role thinking override',
				'ALICE_ENCHANT_THINKING',
			),
		)
		.option(
			'-f, --force',
			'Ignore any saved checkpoint and enchant from scratch',
			false,
		)
		.action(
			(
				opts: {
					world?: string;
					out?: string;
					apiType?: string;
					baseUrl?: string;
					thinking?: string;
					enchantModel?: string;
					enchantApiType?: string;
					enchantBaseUrl?: string;
					enchantThinking?: string;
					force: boolean;
				},
				cmd: Command,
			) => {
				const globalDefaults = helpers.readGlobalProvider(opts);
				const enchantModel = helpers.requireModel(
					opts.enchantModel,
					'--enchant-model / ALICE_ENCHANT_MODEL',
				);
				const cliThinkingOverride =
					cmd.getOptionValueSource('thinking') === 'cli'
						? globalDefaults.thinking
						: undefined;
				const enchant = helpers.resolveRoleProvider('enchant', globalDefaults, {
					model: enchantModel,
					apiType: opts.enchantApiType,
					baseUrl: opts.enchantBaseUrl,
					thinking: opts.enchantThinking,
					cliThinkingOverride,
					roleThinkingExplicit:
						cmd.getOptionValueSource('enchantThinking') === 'cli',
				});
				const { worldPath, worldName } = resolveWorldLocation(opts.world);
				onParsed({
					mode: 'enchant',
					enchant,
					worldPath,
					outPath: opts.out ?? defaultBundlePath(worldName),
					force: opts.force,
				});
			},
		);
}
