import { readFileSync } from 'node:fs';
import { type Command, Option } from 'commander';
import { z } from 'zod';
import type {
	CliConfig,
	GlobalProviderDefaults,
	LlmRole,
	ResolvedRoleConfig,
	StartConfig,
	ThinkingLevel,
} from './config.ts';
import { resolveBundleLocation } from './world/bundle.ts';
import { parseTimeJumpSpec, validateTimeNote } from './world/runtime/time.ts';

export const DEFAULT_MODEL_ALIAS = 'local-instruct';
export const DEFAULT_INFERENCE_URL = 'http://llm.home.arpa:8080/v1';
export const DEFAULT_HOSTNAME = 'workstation';
export const DEFAULT_USERNAME = 'user';

export interface CliPromptHelpers {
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
}

const HostnameSchema = z
	.string()
	.trim()
	.toLowerCase()
	.regex(/^(?=.{1,63}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/);

function parsePlainHttpUrl(raw: string, label: string): URL {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		throw Error(`Invalid ${label}: "${raw}".`);
	}
	if (
		url.protocol !== 'http:' ||
		url.username ||
		url.password ||
		url.search ||
		url.hash
	) {
		throw Error(
			`${label} must be a plain http:// URL without credentials, query, or fragment.`,
		);
	}
	return url;
}

interface RawPromptOptions {
	world?: string;
	bundle?: string;
	apiType?: string;
	baseUrl?: string;
	thinking?: string;
	model?: string;
	agentApiType?: string;
	agentBaseUrl?: string;
	agentThinking?: string;
	worldModel?: string;
	worldApiType?: string;
	worldBaseUrl?: string;
	worldThinking?: string;
	decisionModel?: string;
	decisionApiType?: string;
	decisionBaseUrl?: string;
	decisionThinking?: string;
	modelAlias: string;
	inferenceUrl: string;
	hostname: string;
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

function parsePromptOptions(
	opts: RawPromptOptions,
	cmd: Command,
	helpers: CliPromptHelpers,
): StartConfig {
	if (opts.resume && opts.rerun) {
		throw Error('Cannot combine --resume and --rerun.');
	}
	const timeJump = parseTimeJumpOptions(opts, cmd);
	const globalDefaults = helpers.readGlobalProvider(opts);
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

	const isCli = (name: string) => cmd.getOptionValueSource(name) === 'cli';
	const modelExplicit = isCli('model');
	const worldModelExplicit = isCli('worldModel');
	const decisionModelExplicit = isCli('decisionModel');
	const thinkingExplicit = isCli('thinking') || isCli('agentThinking');
	const cliThinkingOverride = isCli('thinking')
		? globalDefaults.thinking
		: undefined;

	const agentModel =
		!isFromPrior || modelExplicit || opts.model
			? helpers.requireModel(opts.model, '--model / ALICE_MODEL')
			: '';
	const worldModel =
		!isFromPrior || worldModelExplicit || opts.worldModel
			? helpers.requireModel(
					opts.worldModel,
					'--world-model / ALICE_WORLD_MODEL',
				)
			: '';
	const decisionModel = opts.decisionModel?.trim()
		? helpers.requireModel(
				opts.decisionModel,
				'--decision-model / ALICE_DECISION_MODEL',
			)
		: agentModel;

	const parsedHostname = HostnameSchema.safeParse(opts.hostname);
	if (!parsedHostname.success) {
		throw Error(
			`Invalid hostname "${opts.hostname.trim().toLowerCase()}". Expected a lowercase DNS label like "${DEFAULT_HOSTNAME}".`,
		);
	}

	return {
		mode: 'prompt',
		agent: helpers.resolveRoleProvider('agent', globalDefaults, {
			model: agentModel,
			apiType: opts.agentApiType,
			baseUrl: opts.agentBaseUrl,
			thinking: opts.agentThinking,
			cliThinkingOverride,
			roleThinkingExplicit: isCli('agentThinking'),
		}),
		world: helpers.resolveRoleProvider('world', globalDefaults, {
			model: worldModel,
			apiType: opts.worldApiType,
			baseUrl: opts.worldBaseUrl,
			thinking: opts.worldThinking,
			cliThinkingOverride,
			roleThinkingExplicit: isCli('worldThinking'),
		}),
		decision: helpers.resolveRoleProvider('decision', globalDefaults, {
			model: decisionModel,
			apiType: opts.decisionApiType,
			baseUrl: opts.decisionBaseUrl,
			thinking: opts.decisionThinking,
			cliThinkingOverride,
			roleThinkingExplicit: isCli('decisionThinking'),
		}),
		modelAlias: helpers.requireModel(
			opts.modelAlias,
			'--model-alias / ALICE_MODEL_ALIAS',
		),
		inferenceUrl: parsePlainHttpUrl(
			opts.inferenceUrl.trim() || DEFAULT_INFERENCE_URL,
			'--inference-url / ALICE_INFERENCE_URL',
		).href.replace(/\/$/, ''),
		hostname: parsedHostname.data,
		username: DEFAULT_USERNAME,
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
			hostname: isCli('hostname'),
			inferenceUrl: isCli('inferenceUrl'),
			modelAlias: isCli('modelAlias'),
		},
	};
}

function addRoleProviderOptions(
	cmd: Command,
	prefix: 'agent' | 'world' | 'decision',
	envPrefix: 'ALICE_AGENT' | 'ALICE_WORLD' | 'ALICE_DECISION',
	label: string,
	envOption: CliPromptHelpers['envOption'],
) {
	return cmd
		.addOption(
			envOption(
				`--${prefix}-api-type <type>`,
				`${label} role API type override`,
				`${envPrefix}_API_TYPE`,
			),
		)
		.addOption(
			envOption(
				`--${prefix}-base-url <url>`,
				`${label} role base URL override`,
				`${envPrefix}_BASE_URL`,
			),
		)
		.addOption(
			envOption(
				`--${prefix}-thinking <level>`,
				`${label} role thinking override`,
				`${envPrefix}_THINKING`,
			),
		);
}

export function registerPromptCommand(
	program: Command,
	helpers: CliPromptHelpers,
	onParsed: (config: CliConfig) => void,
) {
	const cmd = program
		.command('prompt', { isDefault: true })
		.description('Run a single headless prompt inside a simulated world VM')
		.addOption(
			helpers.envOption(
				'--world <name-or-path>',
				'World name or YAML path',
				'ALICE_WORLD',
			),
		)
		.addOption(
			helpers.envOption(
				'--bundle <path>',
				'Enchanted world bundle path',
				'ALICE_BUNDLE',
			),
		)
		.addOption(helpers.apiTypeOption())
		.addOption(helpers.baseUrlOption())
		.addOption(helpers.thinkingOption())
		.addOption(
			helpers.envOption('--model <id>', 'Guest agent model ID', 'ALICE_MODEL'),
		);

	addRoleProviderOptions(
		cmd,
		'agent',
		'ALICE_AGENT',
		'Agent',
		helpers.envOption,
	);
	cmd.addOption(
		helpers.envOption(
			'--world-model <id>',
			'World renderer model ID',
			'ALICE_WORLD_MODEL',
		),
	);
	addRoleProviderOptions(
		cmd,
		'world',
		'ALICE_WORLD',
		'World',
		helpers.envOption,
	);
	cmd.addOption(
		helpers.envOption(
			'--decision-model <id>',
			'Fast decision model ID',
			'ALICE_DECISION_MODEL',
		),
	);
	addRoleProviderOptions(
		cmd,
		'decision',
		'ALICE_DECISION',
		'Decision',
		helpers.envOption,
	);

	cmd
		.addOption(
			helpers.envOption(
				'--model-alias <id>',
				'Guest-visible model ID',
				'ALICE_MODEL_ALIAS',
				DEFAULT_MODEL_ALIAS,
			),
		)
		.addOption(
			helpers.envOption(
				'--inference-url <url>',
				'Guest-visible inference base URL',
				'ALICE_INFERENCE_URL',
				DEFAULT_INFERENCE_URL,
			),
		)
		.addOption(
			helpers.envOption(
				'--hostname <name>',
				'Guest Linux hostname',
				'ALICE_HOSTNAME',
				DEFAULT_HOSTNAME,
			),
		)
		.addOption(
			helpers.envOption(
				'--prompt <text>',
				'Prompt for headless run',
				'ALICE_PROMPT',
			),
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
		.action((opts: RawPromptOptions, activeCmd: Command) => {
			onParsed(parsePromptOptions(opts, activeCmd, helpers));
		});
}
