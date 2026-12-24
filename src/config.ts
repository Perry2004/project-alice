import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { createOpenAI } from '@ai-sdk/openai';
import {
	defaultBundlePath,
	resolveBundleLocation,
	resolveWorldLocation,
} from './world/bundle.ts';

const read = (path: string) => readFileSync(path, 'utf8');
const validModelId = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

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
	worldModel: string;
	thinking: ThinkingLevel;
	bundlePath: string;
	worldPath: string;
	prompt: string;
}

export interface EnrichConfig extends ProxySettings {
	mode: 'enrich';
	enrichModel: string;
	thinking: ThinkingLevel;
	worldPath: string;
	outPath: string;
}

export type CliConfig = StartConfig | EnrichConfig;

function readProxySettings(): ProxySettings {
	try {
		const dir = `${homedir()}/.pi/agent/`;
		const provider = JSON.parse(read(`${dir}models.json`)).providers[
			'llm-proxy'
		];
		const baseUrl = String(provider.baseUrl).replace(/\/$/, '');
		const endpoint = new URL(`${baseUrl}/responses`);
		const key = JSON.parse(read(`${dir}auth.json`))['llm-proxy'].key;
		if (
			endpoint.protocol !== 'https:' ||
			endpoint.username ||
			endpoint.password ||
			provider.api !== 'openai-responses' ||
			typeof key !== 'string' ||
			!key ||
			key.startsWith('!')
		) {
			throw Error('Expected llm-proxy with HTTPS Responses and API key');
		}
		return { baseUrl, endpoint, key };
	} catch {
		throw Error(
			'Configure llm-proxy with an HTTPS openai-responses baseUrl in ~/.pi/agent/models.json and an API key in ~/.pi/agent/auth.json.',
		);
	}
}

function requireModel(value: string | undefined, envName: string): string {
	if (!value || !validModelId.test(value)) {
		throw Error(
			`Set ${envName} to a valid model ID without provider prefixes.`,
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

function parseFlags(args: string[]): Map<string, string> {
	const flags = new Map<string, string>();
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (!arg) continue;
		if (arg === '--') continue;
		if (!arg.startsWith('--')) {
			throw Error(`Unexpected argument: ${arg}`);
		}
		const eq = arg.indexOf('=');
		if (eq !== -1) {
			flags.set(arg.slice(2, eq), arg.slice(eq + 1));
		} else {
			const next = args[i + 1];
			if (next === undefined || next.startsWith('--')) {
				throw Error(`Missing value for flag ${arg}`);
			}
			flags.set(arg.slice(2), next);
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
	const { ALICE_MODEL, ALICE_WORLD_MODEL, ALICE_THINKING } = process.env;
	const proxy = readProxySettings();
	const model = requireModel(ALICE_MODEL, 'ALICE_MODEL');
	const worldModel = requireModel(ALICE_WORLD_MODEL, 'ALICE_WORLD_MODEL');
	const thinking = parseThinking(ALICE_THINKING);
	return { ...proxy, model, worldModel, thinking };
}

export function parseCli(argv = process.argv.slice(2)): CliConfig {
	const {
		ALICE_ENRICH_MODEL,
		ALICE_MODEL,
		ALICE_WORLD_MODEL,
		ALICE_THINKING,
		ALICE_PROMPT,
	} = process.env;
	const first = argv[0];
	const isEnrich = first === 'enrich';
	const rest = first === 'enrich' || first === 'start' ? argv.slice(1) : argv;
	const flags = parseFlags(rest);
	const proxy = readProxySettings();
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
	prompt = prompt?.trim();
	if (!prompt) {
		throw Error(
			'Missing prompt. Provide --prompt "...", --prompt-file <path>, or set ALICE_PROMPT.',
		);
	}

	return {
		...proxy,
		mode: 'start',
		model,
		worldModel,
		thinking,
		bundlePath,
		worldPath,
		prompt,
	};
}
