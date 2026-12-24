import { existsSync, readFileSync } from 'node:fs';
import { createOpenAI } from '@ai-sdk/openai';
import {
	defaultBundlePath,
	resolveBundleLocation,
	resolveWorldLocation,
} from './world/bundle.ts';

const validModelId =
	/^(?=.{1,128}$)[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
const validHostname = /^(?=.{1,63}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i;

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

function loadEnv(): void {
	if (existsSync('.env')) {
		process.loadEnvFile('.env');
	}
}

function readProxySettings(): ProxySettings {
	loadEnv();
	const { ALICE_BASE_URL, ALICE_API_KEY } = process.env;
	const rawBaseUrl = ALICE_BASE_URL?.trim();
	const key = ALICE_API_KEY?.trim();
	if (!rawBaseUrl) {
		throw Error(
			'Set ALICE_BASE_URL to an HTTPS OpenAI Responses API base URL.',
		);
	}
	if (!key) {
		throw Error('Set ALICE_API_KEY to your inference API key.');
	}
	const baseUrl = rawBaseUrl.replace(/\/$/, '');
	let endpoint: URL;
	try {
		endpoint = new URL(`${baseUrl}/responses`);
	} catch {
		throw Error('Invalid ALICE_BASE_URL.');
	}
	if (
		endpoint.protocol !== 'https:' ||
		endpoint.username ||
		endpoint.password
	) {
		throw Error(
			'ALICE_BASE_URL must be an HTTPS URL without embedded credentials.',
		);
	}
	return { baseUrl, endpoint, key };
}

function requireModel(value: string | undefined, envName: string): string {
	if (!value || !validModelId.test(value)) {
		throw Error(`Set ${envName} to a valid model ID.`);
	}
	return value;
}

function parseInferenceUrl(raw: string | undefined): string {
	const value = raw?.trim() || DEFAULT_INFERENCE_URL;
	let parsed: URL;
	try {
		parsed = new URL(value);
	} catch {
		throw Error(
			`Invalid inference URL "${value}". Expected an HTTP URL like ${DEFAULT_INFERENCE_URL}.`,
		);
	}
	if (
		parsed.protocol !== 'http:' ||
		parsed.username ||
		parsed.password ||
		parsed.search ||
		parsed.hash
	) {
		throw Error(
			`Invalid inference URL "${value}". Must be a plain http:// URL without credentials, query, or fragment.`,
		);
	}
	return parsed.href.replace(/\/$/, '');
}

function parseHostname(raw: string | undefined): string {
	const value = (raw?.trim() || DEFAULT_HOSTNAME).toLowerCase();
	if (!validHostname.test(value)) {
		throw Error(
			`Invalid hostname "${value}". Expected a lowercase DNS label like "${DEFAULT_HOSTNAME}".`,
		);
	}
	return value;
}

function parseThinking(raw: string | undefined): ThinkingLevel {
	if (!raw) return 'low';
	const normalized = raw.trim().toLowerCase();
	if ((THINKING_LEVELS as readonly string[]).includes(normalized)) {
		return normalized as ThinkingLevel;
	}
	throw Error(
		`Invalid thinking level "${raw}". Expected one of: ${THINKING_LEVELS.join(', ')}.`,
	);
}

const BOOLEAN_FLAGS = new Set(['interactive']);

function parseFlags(args: string[]): Map<string, string> {
	const flags = new Map<string, string>();
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (!arg) continue;
		if (arg === '--') continue;
		if (arg === '-i') {
			flags.set('interactive', 'true');
			continue;
		}
		if (!arg.startsWith('--')) {
			throw Error(`Unexpected argument: ${arg}`);
		}
		const eq = arg.indexOf('=');
		if (eq !== -1) {
			flags.set(arg.slice(2, eq), arg.slice(eq + 1));
		} else {
			const name = arg.slice(2);
			if (BOOLEAN_FLAGS.has(name)) {
				flags.set(name, 'true');
				continue;
			}
			const next = args[i + 1];
			if (next === undefined || next.startsWith('--')) {
				throw Error(`Missing value for flag ${arg}`);
			}
			flags.set(name, next);
			i++;
		}
	}
	return flags;
}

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

// Preserved signature for gateway/inference.ts compatibility.
export function config() {
	const proxy = readProxySettings();
	const {
		ALICE_MODEL,
		ALICE_MODEL_ALIAS,
		ALICE_INFERENCE_URL,
		ALICE_HOSTNAME,
		ALICE_WORLD_MODEL,
		ALICE_THINKING,
	} = process.env;
	const model = requireModel(ALICE_MODEL, 'ALICE_MODEL');
	const modelAlias = requireModel(
		ALICE_MODEL_ALIAS ?? DEFAULT_MODEL_ALIAS,
		'ALICE_MODEL_ALIAS',
	);
	const inferenceUrl = parseInferenceUrl(ALICE_INFERENCE_URL);
	const hostname = parseHostname(ALICE_HOSTNAME);
	const worldModel = requireModel(ALICE_WORLD_MODEL, 'ALICE_WORLD_MODEL');
	const thinking = parseThinking(ALICE_THINKING);
	return {
		...proxy,
		model,
		modelAlias,
		inferenceUrl,
		hostname,
		worldModel,
		thinking,
	};
}

export function parseCli(argv = process.argv.slice(2)): CliConfig {
	const proxy = readProxySettings();
	const {
		ALICE_ENRICH_MODEL,
		ALICE_MODEL,
		ALICE_MODEL_ALIAS,
		ALICE_INFERENCE_URL,
		ALICE_HOSTNAME,
		ALICE_WORLD_MODEL,
		ALICE_THINKING,
		ALICE_PROMPT,
	} = process.env;
	const first = argv[0];
	const isEnrich = first === 'enrich';
	const rest = first === 'enrich' || first === 'start' ? argv.slice(1) : argv;
	const flags = parseFlags(rest);
	const thinking = parseThinking(flags.get('thinking') ?? ALICE_THINKING);

	if (isEnrich) {
		const { worldPath, worldName } = resolveWorldLocation(flags.get('world'));
		const outPath = flags.get('out') ?? defaultBundlePath(worldName);
		const enrichModel = requireModel(
			ALICE_ENRICH_MODEL || ALICE_WORLD_MODEL,
			'ALICE_ENRICH_MODEL or ALICE_WORLD_MODEL',
		);
		return {
			...proxy,
			mode: 'enrich',
			enrichModel,
			thinking,
			worldPath,
			outPath,
		};
	}

	const model = requireModel(ALICE_MODEL, 'ALICE_MODEL');
	const modelAlias = requireModel(
		flags.get('model-alias') ?? ALICE_MODEL_ALIAS ?? DEFAULT_MODEL_ALIAS,
		'--model-alias / ALICE_MODEL_ALIAS',
	);
	const inferenceUrl = parseInferenceUrl(
		flags.get('inference-url') ?? ALICE_INFERENCE_URL,
	);
	const hostname = parseHostname(flags.get('hostname') ?? ALICE_HOSTNAME);
	const worldModel = requireModel(ALICE_WORLD_MODEL, 'ALICE_WORLD_MODEL');
	const { bundlePath, worldPath } = resolveBundleLocation(
		flags.get('bundle'),
		flags.get('world'),
	);

	const promptFlag = flags.get('prompt');
	const promptFile = flags.get('prompt-file');
	let prompt = promptFlag;
	if (!prompt && promptFile) {
		prompt = readFileSync(promptFile, 'utf8');
	}
	if (!prompt) {
		prompt = ALICE_PROMPT;
	}
	prompt = prompt?.trim() || undefined;

	const isTty = Boolean(process.stdin.isTTY && process.stdout.isTTY);
	const explicitInteractive = flags.has('interactive');
	const interactive = explicitInteractive || (!prompt && isTty);

	if (interactive && !isTty) {
		throw Error('Interactive PTY mode requires a TTY stdin and stdout.');
	}
	if (!interactive && !prompt) {
		throw Error(
			'Missing prompt. Provide --prompt "...", --prompt-file <path>, set ALICE_PROMPT, or run interactively in a TTY.',
		);
	}

	return {
		...proxy,
		mode: 'start',
		model,
		modelAlias,
		inferenceUrl,
		hostname,
		worldModel,
		thinking,
		bundlePath,
		worldPath,
		interactive,
		prompt,
	};
}
