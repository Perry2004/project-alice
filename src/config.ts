import { existsSync, readFileSync } from 'node:fs';
import { createOpenAI } from '@ai-sdk/openai';
import { Command, CommanderError, Option } from 'commander';
import { z } from 'zod';
import { resolveBundleLocation } from './world/bundle.ts';
import { registerEnchantCommand } from './world/enchant/cli.ts';
import {
	parseTimeJumpSpec,
	type TimeJumpSpec,
	validateTimeNote,
} from './world/runtime/time.ts';

export const DEFAULT_MODEL_ALIAS = 'local-instruct';
export const DEFAULT_INFERENCE_URL = 'http://llm.home.arpa:8080/v1';
export const DEFAULT_HOSTNAME = 'workstation';
export const DEFAULT_USERNAME = 'user';

export const THINKING_LEVELS = [
	'off',
	'minimal',
	'low',
	'medium',
	'high',
	'xhigh',
	'max',
] as const;

export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

export interface ProxySettings {
	baseUrl: string;
	endpoint: URL;
	key: string;
}

export interface StartConfig extends ProxySettings {
	mode: 'prompt';
	model: string;
	modelAlias: string;
	inferenceUrl: string;
	hostname: string;
	username: string;
	worldModel: string;
	decisionModel: string;
	decisionUrl?: string;
	decisionApiKey?: string;
	thinking: ThinkingLevel;
	bundlePath: string;
	worldPath: string;
	prompt: string;
	resumeRunId?: string;
	rerunRunId?: string;
	worldSource?: 'snapshot' | 'latest';
	timeJump?: { spec: TimeJumpSpec; note?: string };
	cliExplicit?: {
		model?: boolean;
		worldModel?: boolean;
		decisionModel?: boolean;
		thinking?: boolean;
		worldOrBundle?: boolean;
		prompt?: boolean;
		hostname?: boolean;
		inferenceUrl?: boolean;
		modelAlias?: boolean;
	};
}

export interface EnchantConfig extends ProxySettings {
	mode: 'enchant';
	enchantModel: string;
	thinking: ThinkingLevel;
	worldPath: string;
	outPath: string;
	force: boolean;
}

export type CliConfig = StartConfig | EnchantConfig;

const ModelIdSchema = z
	.string()
	.regex(
		/^(?=.{1,128}$)[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/,
	);
const HostnameSchema = z
	.string()
	.trim()
	.toLowerCase()
	.regex(/^(?=.{1,63}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/);

function check<T>(schema: z.ZodType<T>, value: unknown, message: string): T {
	const result = schema.safeParse(value);
	if (!result.success) throw Error(message);
	return result.data;
}

function parsePlainUrl(
	raw: string,
	protocol: 'http:' | 'https:',
	label: string,
): URL {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		throw Error(`Invalid ${label}: "${raw}".`);
	}
	if (
		url.protocol !== protocol ||
		url.username ||
		url.password ||
		(protocol === 'http:' && (url.search || url.hash))
	) {
		throw Error(
			`${label} must be a plain ${protocol}// URL without credentials${protocol === 'http:' ? ', query, or fragment' : ''}.`,
		);
	}
	return url;
}

function readProxySettings(rawBaseUrl: string | undefined): ProxySettings {
	const baseUrl = rawBaseUrl?.trim().replace(/\/$/, '');
	const { ALICE_API_KEY } = process.env;
	const key = ALICE_API_KEY?.trim();
	if (!baseUrl) {
		throw Error(
			'Set --base-url or ALICE_BASE_URL to an HTTPS OpenAI Responses API base URL.',
		);
	}
	if (!key) throw Error('Set ALICE_API_KEY to your inference API key.');
	const endpoint = parsePlainUrl(
		`${baseUrl}/responses`,
		'https:',
		'--base-url / ALICE_BASE_URL',
	);
	return { baseUrl, endpoint, key };
}

const requireModel = (value: string | undefined, label: string) =>
	check(ModelIdSchema, value, `Set ${label} to a valid model ID.`);

const envOption = (
	flags: string,
	description: string,
	envName: string,
	defaultValue?: string,
) => {
	const opt = new Option(flags, description).env(envName);
	return defaultValue === undefined ? opt : opt.default(defaultValue);
};

const baseUrlOption = () =>
	envOption(
		'--base-url <url>',
		'HTTPS OpenAI Responses API base URL',
		'ALICE_BASE_URL',
	);

const worldModelOption = () =>
	envOption(
		'--world-model <id>',
		'World renderer model ID',
		'ALICE_WORLD_MODEL',
	);

const thinkingOption = () =>
	new Option('--thinking <level>', 'Reasoning effort level')
		.choices(THINKING_LEVELS)
		.env('ALICE_THINKING')
		.default('low');

export function responsesModel(settings: ProxySettings, modelId: string) {
	return createOpenAI({
		baseURL: settings.baseUrl,
		apiKey: settings.key,
	}).responses(modelId);
}

export function openaiProviderOptions(thinking: ThinkingLevel) {
	return {
		openai: {
			store: false,
			...(thinking === 'off'
				? {}
				: {
						forceReasoning: true,
						reasoningEffort: thinking,
						systemMessageMode: 'system' as const,
					}),
		},
	};
}

interface RawPromptOptions {
	world?: string;
	bundle?: string;
	baseUrl?: string;
	model?: string;
	worldModel?: string;
	thinking: ThinkingLevel;
	modelAlias: string;
	inferenceUrl: string;
	hostname: string;
	decisionModel?: string;
	decisionUrl?: string;
	prompt?: string;
	promptFile?: string;
	resume?: string;
	rerun?: string;
	worldSource: 'snapshot' | 'latest';
	time?: string;
	timeNote?: string;
}

function parseTimeJumpOptions(opts: RawPromptOptions, cmd: Command) {
	const hasTime =
		cmd.getOptionValueSource('time') === 'cli' || opts.time !== undefined;
	const hasTimeNote =
		cmd.getOptionValueSource('timeNote') === 'cli' ||
		opts.timeNote !== undefined;
	if (hasTimeNote && !hasTime) {
		throw Error('--time-note requires --time.');
	}
	if (hasTime && !opts.resume) {
		throw Error('--time can only be used with --resume.');
	}
	if (!hasTime) return undefined;
	const spec = parseTimeJumpSpec(opts.time ?? '');
	const note = validateTimeNote(opts.timeNote);
	return { spec, ...(note ? { note } : {}) };
}

function parsePromptOptions(opts: RawPromptOptions, cmd: Command): StartConfig {
	if (opts.resume && opts.rerun) {
		throw Error('Cannot combine --resume and --rerun.');
	}
	const timeJump = parseTimeJumpOptions(opts, cmd);
	const { ALICE_DECISION_API_KEY } = process.env;
	const proxy = readProxySettings(opts.baseUrl);
	const isFromPrior = Boolean(opts.resume || opts.rerun);
	const worldOrBundleExplicit =
		cmd.getOptionValueSource('world') === 'cli' ||
		cmd.getOptionValueSource('bundle') === 'cli';
	const { bundlePath, worldPath } =
		!isFromPrior || worldOrBundleExplicit
			? resolveBundleLocation(opts.bundle, opts.world)
			: { bundlePath: '', worldPath: '' };
	const promptExplicit =
		cmd.getOptionValueSource('prompt') === 'cli' || Boolean(opts.promptFile);
	const rawPrompt =
		cmd.getOptionValueSource('prompt') === 'cli'
			? opts.prompt
			: opts.promptFile
				? readFileSync(opts.promptFile, 'utf8')
				: opts.prompt;
	const prompt = rawPrompt?.trim() ?? '';
	if (!prompt && !opts.rerun) {
		throw Error(
			'Missing prompt. Provide --prompt "...", --prompt-file <path>, set ALICE_PROMPT, or use "pnpm start" for the web UI.',
		);
	}

	const modelExplicit = cmd.getOptionValueSource('model') === 'cli';
	const worldModelExplicit = cmd.getOptionValueSource('worldModel') === 'cli';
	const decisionModelExplicit =
		cmd.getOptionValueSource('decisionModel') === 'cli';
	const thinkingExplicit = cmd.getOptionValueSource('thinking') === 'cli';
	const hostnameExplicit = cmd.getOptionValueSource('hostname') === 'cli';
	const inferenceUrlExplicit =
		cmd.getOptionValueSource('inferenceUrl') === 'cli';
	const modelAliasExplicit = cmd.getOptionValueSource('modelAlias') === 'cli';

	const model =
		!isFromPrior || modelExplicit || opts.model
			? requireModel(opts.model, '--model / ALICE_MODEL')
			: '';
	const worldModel =
		!isFromPrior || worldModelExplicit || opts.worldModel
			? requireModel(opts.worldModel, '--world-model / ALICE_WORLD_MODEL')
			: '';

	return {
		...proxy,
		mode: 'prompt',
		model,
		modelAlias: requireModel(
			opts.modelAlias,
			'--model-alias / ALICE_MODEL_ALIAS',
		),
		inferenceUrl: parsePlainUrl(
			opts.inferenceUrl.trim() || DEFAULT_INFERENCE_URL,
			'http:',
			'--inference-url / ALICE_INFERENCE_URL',
		).href.replace(/\/$/, ''),
		hostname: check(
			HostnameSchema,
			opts.hostname,
			`Invalid hostname "${opts.hostname.trim().toLowerCase()}". Expected a lowercase DNS label like "${DEFAULT_HOSTNAME}".`,
		),
		username: DEFAULT_USERNAME,
		worldModel,
		decisionModel: opts.decisionModel?.trim()
			? requireModel(
					opts.decisionModel,
					'--decision-model / ALICE_DECISION_MODEL',
				)
			: model,
		decisionUrl: opts.decisionUrl?.trim()
			? parsePlainUrl(
					opts.decisionUrl.trim(),
					'https:',
					'--decision-url / ALICE_DECISION_URL',
				).href
			: undefined,
		decisionApiKey: ALICE_DECISION_API_KEY?.trim() || undefined,
		thinking: opts.thinking,
		bundlePath,
		worldPath,
		prompt,
		...(opts.resume ? { resumeRunId: opts.resume.trim() } : {}),
		...(opts.rerun ? { rerunRunId: opts.rerun.trim() } : {}),
		worldSource: opts.worldSource,
		...(timeJump ? { timeJump } : {}),
		cliExplicit: {
			model: modelExplicit,
			worldModel: worldModelExplicit,
			decisionModel: decisionModelExplicit,
			thinking: thinkingExplicit,
			worldOrBundle: worldOrBundleExplicit,
			prompt: promptExplicit,
			hostname: hostnameExplicit,
			inferenceUrl: inferenceUrlExplicit,
			modelAlias: modelAliasExplicit,
		},
	};
}

function registerPromptCommand(
	program: Command,
	onParsed: (config: CliConfig) => void,
) {
	program
		.command('prompt', { isDefault: true })
		.description('Run a single headless prompt inside a simulated world VM')
		.addOption(
			envOption(
				'--world <name-or-path>',
				'World name or YAML path',
				'ALICE_WORLD',
			),
		)
		.addOption(
			envOption(
				'--bundle <path>',
				'Enchanted world bundle path',
				'ALICE_BUNDLE',
			),
		)
		.addOption(baseUrlOption())
		.addOption(envOption('--model <id>', 'Guest agent model ID', 'ALICE_MODEL'))
		.addOption(worldModelOption())
		.addOption(
			envOption(
				'--decision-model <id>',
				'Fast decision model ID',
				'ALICE_DECISION_MODEL',
			),
		)
		.addOption(
			envOption(
				'--decision-url <url>',
				'Direct OpenAI Decisions API endpoint (e.g. https://opencode.ai/inference/go/openai/v1/decisions)',
				'ALICE_DECISION_URL',
			),
		)
		.addOption(thinkingOption())
		.addOption(
			envOption(
				'--model-alias <id>',
				'Guest-visible model ID',
				'ALICE_MODEL_ALIAS',
				DEFAULT_MODEL_ALIAS,
			),
		)
		.addOption(
			envOption(
				'--inference-url <url>',
				'Guest-visible inference base URL',
				'ALICE_INFERENCE_URL',
				DEFAULT_INFERENCE_URL,
			),
		)
		.addOption(
			envOption(
				'--hostname <name>',
				'Guest Linux hostname',
				'ALICE_HOSTNAME',
				DEFAULT_HOSTNAME,
			),
		)
		.addOption(
			envOption('--prompt <text>', 'Prompt for headless run', 'ALICE_PROMPT'),
		)
		.option('--prompt-file <path>', 'Read prompt from a file')
		.option('--resume <runId>', 'Resume a cleanly ended run in-place')
		.option(
			'--rerun <runId>',
			'Start a fresh run using a prior run configuration',
		)
		.addOption(
			new Option(
				'--world-source <source>',
				'Bundle source when resuming (snapshot or latest)',
			)
				.choices(['snapshot', 'latest'])
				.default('snapshot'),
		)
		.option(
			'--time <offset-or-iso>',
			'Advance simulation clock on --resume (e.g. +30m, 2h, 1d, 2h30m, or ISO-8601 UTC)',
		)
		.option(
			'--time-note <text>',
			'World-only narrative note for a --time jump (hidden from the guest agent)',
		)
		.action((opts: RawPromptOptions, cmd: Command) => {
			onParsed(parsePromptOptions(opts, cmd));
		});
}

export function parseCli(argv = process.argv.slice(2)): CliConfig {
	if (existsSync('.env')) process.loadEnvFile('.env');
	let parsed: CliConfig | undefined;

	const program = new Command('alice').exitOverride();
	registerEnchantCommand(
		program,
		{
			envOption,
			baseUrlOption,
			thinkingOption,
			readProxySettings,
			requireModel,
		},
		(config) => {
			parsed = config;
		},
	);
	registerPromptCommand(program, (config) => {
		parsed = config;
	});

	const normalizedArgv =
		argv[0] === '--'
			? argv.slice(1)
			: (argv[0] === 'prompt' || argv[0] === 'enchant') && argv[1] === '--'
				? [argv[0], ...argv.slice(2)]
				: argv;
	try {
		program.parse(normalizedArgv, { from: 'user' });
	} catch (error) {
		if (
			error instanceof CommanderError &&
			error.code === 'commander.helpDisplayed'
		) {
			process.exit(0);
		}
		throw error;
	}
	if (!parsed) throw Error('Failed to parse CLI arguments.');
	return parsed;
}
