import type { Command, Option } from 'commander';
import type { CliConfig, ProxySettings, ThinkingLevel } from '../../config.ts';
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
		baseUrlOption: () => Option;
		thinkingOption: () => Option;
		readProxySettings: (rawBaseUrl: string | undefined) => ProxySettings;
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
		.addOption(helpers.baseUrlOption())
		.addOption(
			helpers.envOption(
				'--enchant-model <id>',
				'World enchantment model ID',
				'ALICE_ENCHANT_MODEL',
			),
		)
		.addOption(helpers.thinkingOption())
		.option(
			'-f, --force',
			'Ignore any saved checkpoint and enchant from scratch',
			false,
		)
		.action(
			(opts: {
				world?: string;
				out?: string;
				baseUrl?: string;
				enchantModel?: string;
				thinking: ThinkingLevel;
				force: boolean;
			}) => {
				const proxy = helpers.readProxySettings(opts.baseUrl);
				const { worldPath, worldName } = resolveWorldLocation(opts.world);
				onParsed({
					...proxy,
					mode: 'enchant',
					enchantModel: helpers.requireModel(
						opts.enchantModel,
						'--enchant-model / ALICE_ENCHANT_MODEL',
					),
					thinking: opts.thinking,
					worldPath,
					outPath: opts.out ?? defaultBundlePath(worldName),
					force: opts.force,
				});
			},
		);
}
