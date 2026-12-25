import { existsSync, readFileSync } from 'node:fs';
import { createOpenAI } from '@ai-sdk/openai';
import { Command, CommanderError, Option } from 'commander';
import { z } from 'zod';
import {
	defaultBundlePath,
	resolveBundleLocation,
	resolveWorldLocation,
} from './world/bundle.ts';

export const DEFAULT_MODEL_ALIAS = 'local-instruct';
export const DEFAULT_INFERENCE_URL = 'http://llm.home.arpa:8080/v1';
export const DEFAULT_HOSTNAME = 'workstation';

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
	mode: 'start';
	model: string;
	modelAlias: string;
	inferenceUrl: string;
	hostname: string;
	worldModel: string;
	thinking: ThinkingLevel;
	bundlePath: string;
	worldPath: string;
	interactive: boolean;
	prompt?: string;
}

export interface EnrichConfig extends ProxySettings {
	mode: 'enrich';
	enrichModel: string;
	thinking: ThinkingLevel;
	worldPath: string;
	outPath: string;
}

export type CliConfig = StartConfig | EnrichConfig;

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

function readProxySettings(): ProxySettings {
	const { ALICE_BASE_URL, ALICE_API_KEY } = process.env;
	const baseUrl = ALICE_BASE_URL?.trim().replace(/\/$/, '');
	const key = ALICE_API_KEY?.trim();
	if (!baseUrl) {
		throw Error(
			'Set ALICE_BASE_URL to an HTTPS OpenAI Responses API base URL.',
		);
	}
	if (!key) throw Error('Set ALICE_API_KEY to your inference API key.');
	const endpoint = parsePlainUrl(
		`${baseUrl}/responses`,
		'https:',
		'ALICE_BASE_URL',
	);
	return { baseUrl, endpoint, key };
}

const requireModel = (value: string | undefined, label: string) =>
	check(ModelIdSchema, value, `Set ${label} to a valid model ID.`);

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
			...(thinking === 'off' ? {} : { reasoningEffort: thinking }),
		},
	};
}

export function parseCli(argv = process.argv.slice(2)): CliConfig {
	if (existsSync('.env')) process.loadEnvFile('.env');
	let parsed: CliConfig | undefined;

	const program = new Command('alice').exitOverride();

	program
		.command('enrich')
		.description('Enrich a world definition into a bundle')
		.option('--world <name-or-path>', 'World name or YAML path')
		.option('--out <path>', 'Output bundle path')
		.addOption(thinkingOption())
		.action(
			(opts: { world?: string; out?: string; thinking: ThinkingLevel }) => {
				const proxy = readProxySettings();
				const { ALICE_ENRICH_MODEL, ALICE_WORLD_MODEL } = process.env;
				const { worldPath, worldName } = resolveWorldLocation(opts.world);
				parsed = {
					...proxy,
					mode: 'enrich',
					enrichModel: requireModel(
						ALICE_ENRICH_MODEL || ALICE_WORLD_MODEL,
						'ALICE_ENRICH_MODEL or ALICE_WORLD_MODEL',
					),
					thinking: opts.thinking,
					worldPath,
					outPath: opts.out ?? defaultBundlePath(worldName),
				};
			},
		);

	program
		.command('start', { isDefault: true })
		.description('Run Alice inside a simulated world VM')
		.option('--world <name-or-path>', 'World name or YAML path')
		.option('--bundle <path>', 'Enriched world bundle path')
		.addOption(thinkingOption())
		.addOption(
			new Option('--model-alias <id>', 'Guest-visible model ID')
				.env('ALICE_MODEL_ALIAS')
				.default(DEFAULT_MODEL_ALIAS),
		)
		.addOption(
			new Option('--inference-url <url>', 'Guest-visible inference base URL')
				.env('ALICE_INFERENCE_URL')
				.default(DEFAULT_INFERENCE_URL),
		)
		.addOption(
			new Option('--hostname <name>', 'Guest Linux hostname')
				.env('ALICE_HOSTNAME')
				.default(DEFAULT_HOSTNAME),
		)
		.addOption(
			new Option('--prompt <text>', 'Prompt for headless run').env(
				'ALICE_PROMPT',
			),
		)
		.option('--prompt-file <path>', 'Read prompt from a file')
		.option('-i, --interactive', 'Run Pi in interactive TUI mode', false)
		.action(
			(
				opts: {
					world?: string;
					bundle?: string;
					thinking: ThinkingLevel;
					modelAlias: string;
					inferenceUrl: string;
					hostname: string;
					prompt?: string;
					promptFile?: string;
					interactive: boolean;
				},
				cmd: Command,
			) => {
				const proxy = readProxySettings();
				const { ALICE_MODEL, ALICE_WORLD_MODEL } = process.env;
				const { bundlePath, worldPath } = resolveBundleLocation(
					opts.bundle,
					opts.world,
				);
				const rawPrompt =
					cmd.getOptionValueSource('prompt') === 'cli'
						? opts.prompt
						: opts.promptFile
							? readFileSync(opts.promptFile, 'utf8')
							: opts.prompt;
				const prompt = rawPrompt?.trim() || undefined;
				const isTty = Boolean(process.stdin.isTTY && process.stdout.isTTY);
				const interactive = opts.interactive || (!prompt && isTty);
				if (interactive && !isTty) {
					throw Error('Interactive PTY mode requires a TTY stdin and stdout.');
				}
				if (!interactive && !prompt) {
					throw Error(
						'Missing prompt. Provide --prompt "...", --prompt-file <path>, set ALICE_PROMPT, or run interactively in a TTY.',
					);
				}

				parsed = {
					...proxy,
					mode: 'start',
					model: requireModel(ALICE_MODEL, 'ALICE_MODEL'),
					modelAlias: requireModel(
						opts.modelAlias,
						'--model-alias / ALICE_MODEL_ALIAS',
					),
					inferenceUrl: parsePlainUrl(
						opts.inferenceUrl.trim() || DEFAULT_INFERENCE_URL,
						'http:',
						'inference URL',
					).href.replace(/\/$/, ''),
					hostname: check(
						HostnameSchema,
						opts.hostname,
						`Invalid hostname "${opts.hostname.trim().toLowerCase()}". Expected a lowercase DNS label like "${DEFAULT_HOSTNAME}".`,
					),
					worldModel: requireModel(ALICE_WORLD_MODEL, 'ALICE_WORLD_MODEL'),
					thinking: opts.thinking,
					bundlePath,
					worldPath,
					interactive,
					prompt,
				};
			},
		);

	const normalizedArgv =
		argv[0] === '--'
			? argv.slice(1)
			: (argv[0] === 'start' || argv[0] === 'enrich') && argv[1] === '--'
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
