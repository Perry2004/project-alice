import { existsSync } from 'node:fs';
import { Command, CommanderError, Option } from 'commander';
import { z } from 'zod';
import { ROLE_ENV_KEYS } from './envFile.ts';
import {
	API_TYPES,
	type ApiType,
	DEFAULT_API_TYPE,
	DEFAULT_THINKING,
	LLM_ROLES,
	type LlmRole,
	type ResolvedRoleConfig,
	THINKING_LEVELS,
	type ThinkingLevel,
} from './llm/types.ts';
import { normalizeProviderBaseUrl } from './llm/url.ts';
import { registerLogSecret } from './logger.ts';
import {
	DEFAULT_HOSTNAME,
	DEFAULT_INFERENCE_URL,
	DEFAULT_MODEL_ALIAS,
	DEFAULT_USERNAME,
	registerPromptCommand,
} from './promptCli.ts';
import { registerEnchantCommand } from './world/enchant/cli.ts';
import type { TimeJumpSpec } from './world/runtime/time.ts';

export {
	API_TYPES,
	type ApiType,
	DEFAULT_API_TYPE,
	DEFAULT_HOSTNAME,
	DEFAULT_INFERENCE_URL,
	DEFAULT_MODEL_ALIAS,
	DEFAULT_THINKING,
	DEFAULT_USERNAME,
	LLM_ROLES,
	type LlmRole,
	type ResolvedRoleConfig,
	THINKING_LEVELS,
	type ThinkingLevel,
};

export interface GlobalProviderDefaults {
	apiType: ApiType;
	baseUrl: string;
	apiKey: string;
	thinking: ThinkingLevel;
}

export interface StartConfig {
	mode: 'prompt';
	agent: ResolvedRoleConfig;
	world: ResolvedRoleConfig;
	decision: ResolvedRoleConfig;
	modelAlias: string;
	inferenceUrl: string;
	hostname: string;
	username: string;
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

export interface EnchantConfig {
	mode: 'enchant';
	enchant: ResolvedRoleConfig;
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

function check<T>(schema: z.ZodType<T>, value: unknown, message: string): T {
	const result = schema.safeParse(value);
	if (!result.success) throw Error(message);
	return result.data;
}

function parseApiTypeValue(
	raw: string | undefined,
	label: string,
	fallback: ApiType,
): ApiType {
	const trimmed = raw?.trim();
	if (!trimmed) return fallback;
	if ((API_TYPES as readonly string[]).includes(trimmed)) {
		return trimmed as ApiType;
	}
	throw Error(
		`Invalid ${label}: "${trimmed}". Expected one of: ${API_TYPES.join(', ')}.`,
	);
}

function parseThinkingValue(
	raw: string | undefined,
	label: string,
	fallback: ThinkingLevel,
): ThinkingLevel {
	const trimmed = raw?.trim();
	if (!trimmed) return fallback;
	if ((THINKING_LEVELS as readonly string[]).includes(trimmed)) {
		return trimmed as ThinkingLevel;
	}
	throw Error(
		`Invalid ${label}: "${trimmed}". Expected one of: ${THINKING_LEVELS.join(', ')}.`,
	);
}

function readGlobalProvider(opts: {
	apiType?: string;
	baseUrl?: string;
	thinking?: string;
}): GlobalProviderDefaults {
	const rawBaseUrl = opts.baseUrl?.trim();
	if (!rawBaseUrl) {
		throw Error(
			'Set --base-url or ALICE_BASE_URL to a provider API base URL (https:// or http://localhost).',
		);
	}
	const { ALICE_API_KEY } = process.env;
	const apiKey = ALICE_API_KEY?.trim();
	if (!apiKey) {
		throw Error('Set ALICE_API_KEY to your inference API key.');
	}
	registerLogSecret(apiKey);
	return {
		apiType: parseApiTypeValue(
			opts.apiType,
			'--api-type / ALICE_API_TYPE',
			DEFAULT_API_TYPE,
		),
		baseUrl: normalizeProviderBaseUrl(
			rawBaseUrl,
			'--base-url / ALICE_BASE_URL',
		),
		apiKey,
		thinking: parseThinkingValue(
			opts.thinking,
			'--thinking / ALICE_THINKING',
			DEFAULT_THINKING,
		),
	};
}

function resolveRoleProvider(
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
): ResolvedRoleConfig {
	const envKeys = ROLE_ENV_KEYS[role];
	const rawRoleKey = process.env[envKeys.apiKey]?.trim();
	if (rawRoleKey) registerLogSecret(rawRoleKey);
	const rawBaseUrl = overrides.baseUrl?.trim();
	const thinking = overrides.roleThinkingExplicit
		? parseThinkingValue(
				overrides.thinking,
				envKeys.thinking,
				globalDefaults.thinking,
			)
		: overrides.cliThinkingOverride !== undefined
			? overrides.cliThinkingOverride
			: parseThinkingValue(
					overrides.thinking,
					envKeys.thinking,
					globalDefaults.thinking,
				);

	return {
		apiType: parseApiTypeValue(
			overrides.apiType,
			envKeys.apiType,
			globalDefaults.apiType,
		),
		baseUrl: rawBaseUrl
			? normalizeProviderBaseUrl(rawBaseUrl, envKeys.baseUrl)
			: globalDefaults.baseUrl,
		apiKey: rawRoleKey || globalDefaults.apiKey,
		model: overrides.model,
		thinking,
	};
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

const apiTypeOption = () =>
	envOption(
		'--api-type <type>',
		`Default upstream API type (${API_TYPES.join(' | ')})`,
		'ALICE_API_TYPE',
		DEFAULT_API_TYPE,
	);

const baseUrlOption = () =>
	envOption(
		'--base-url <url>',
		'Default provider API base URL (https:// or http://localhost)',
		'ALICE_BASE_URL',
	);

const thinkingOption = () =>
	envOption(
		'--thinking <level>',
		`Default reasoning effort (${THINKING_LEVELS.join(' | ')})`,
		'ALICE_THINKING',
		DEFAULT_THINKING,
	);

export function parseCli(argv = process.argv.slice(2)): CliConfig {
	if (existsSync('.env')) process.loadEnvFile('.env');
	let parsed: CliConfig | undefined;

	const helpers = {
		envOption,
		apiTypeOption,
		baseUrlOption,
		thinkingOption,
		readGlobalProvider,
		resolveRoleProvider,
		requireModel,
	};
	const program = new Command('alice').exitOverride();
	registerEnchantCommand(program, helpers, (config) => {
		parsed = config;
	});
	registerPromptCommand(program, helpers, (config) => {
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
