import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { THINKING_LEVELS, type ThinkingLevel } from './config.ts';
import { registerLogSecret } from './logger.ts';

export interface PublicAppConfig {
	baseUrl: string;
	model: string;
	worldModel: string;
	enchantModel: string;
	decisionModel: string;
	decisionUrl: string;
	thinking: ThinkingLevel;
	hasApiKey: boolean;
	hasDecisionApiKey: boolean;
}

export interface AppConfigUpdate {
	baseUrl?: string;
	model?: string;
	worldModel?: string;
	enchantModel?: string;
	decisionModel?: string;
	decisionUrl?: string;
	thinking?: ThinkingLevel;
	apiKey?: string;
	decisionApiKey?: string;
}

const ENV_KEY_MAP: Record<keyof AppConfigUpdate, string> = {
	baseUrl: 'ALICE_BASE_URL',
	model: 'ALICE_MODEL',
	worldModel: 'ALICE_WORLD_MODEL',
	enchantModel: 'ALICE_ENCHANT_MODEL',
	decisionModel: 'ALICE_DECISION_MODEL',
	decisionUrl: 'ALICE_DECISION_URL',
	thinking: 'ALICE_THINKING',
	apiKey: 'ALICE_API_KEY',
	decisionApiKey: 'ALICE_DECISION_API_KEY',
};

function readEnvMap(envPath: string): Record<string, string | undefined> {
	const fileValues = existsSync(envPath)
		? parseEnv(readFileSync(envPath, 'utf8'))
		: {};
	return { ...process.env, ...fileValues };
}

function normalizeThinking(raw: string | undefined): ThinkingLevel {
	return THINKING_LEVELS.includes(raw as ThinkingLevel)
		? (raw as ThinkingLevel)
		: 'low';
}

function toPublicConfig(
	env: Record<string, string | undefined>,
): PublicAppConfig {
	const str = (key: string) => env[key]?.trim() ?? '';
	return {
		baseUrl: str('ALICE_BASE_URL'),
		model: str('ALICE_MODEL'),
		worldModel: str('ALICE_WORLD_MODEL'),
		enchantModel: str('ALICE_ENCHANT_MODEL'),
		decisionModel: str('ALICE_DECISION_MODEL'),
		decisionUrl: str('ALICE_DECISION_URL'),
		thinking: normalizeThinking(str('ALICE_THINKING')),
		hasApiKey: Boolean(str('ALICE_API_KEY')),
		hasDecisionApiKey: Boolean(str('ALICE_DECISION_API_KEY')),
	};
}

export function readPublicAppConfig(root = process.cwd()): PublicAppConfig {
	return toPublicConfig(readEnvMap(resolve(root, '.env')));
}

export function readServerEnv(root = process.cwd()): {
	config: PublicAppConfig;
	apiKey: string;
	decisionApiKey: string;
} {
	const env = readEnvMap(resolve(root, '.env'));
	const str = (key: string) => env[key]?.trim() ?? '';
	const apiKey = str('ALICE_API_KEY');
	const decisionApiKey = str('ALICE_DECISION_API_KEY');
	registerLogSecret(apiKey);
	registerLogSecret(decisionApiKey);
	return {
		config: toPublicConfig(env),
		apiKey,
		decisionApiKey,
	};
}

function formatEnvValue(value: string): string {
	if (/^[\w./:@+-]+$/.test(value)) return value;
	return JSON.stringify(value);
}

export function updateEnvFile(
	updates: AppConfigUpdate,
	root = process.cwd(),
): PublicAppConfig {
	const envPath = resolve(root, '.env');
	const raw = existsSync(envPath) ? readFileSync(envPath, 'utf8') : '';
	const lines = raw ? raw.split(/\r?\n/) : [];
	if (lines.length > 0 && lines.at(-1) === '') lines.pop();

	const pending = new Map<string, string>();
	for (const [field, envKey] of Object.entries(ENV_KEY_MAP) as Array<
		[keyof AppConfigUpdate, string]
	>) {
		const value = updates[field];
		if (value === undefined) continue;
		const trimmed = value.trim();
		// Never wipe existing secrets unless explicitly changed to a non-empty value.
		if (
			(field === 'apiKey' || field === 'decisionApiKey') &&
			trimmed.length === 0
		) {
			continue;
		}
		pending.set(envKey, trimmed);
	}

	const nextLines: string[] = [];
	const handled = new Set<string>();
	const envChanges: Array<[string, string]> = [];

	for (const line of lines) {
		const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
		const key = match?.[1];
		if (key && pending.has(key)) {
			handled.add(key);
			const nextVal = pending.get(key) ?? '';
			envChanges.push([key, nextVal]);
			if (nextVal !== '') {
				nextLines.push(`${key}=${formatEnvValue(nextVal)}`);
			}
			continue;
		}
		nextLines.push(line);
	}

	for (const [key, val] of pending) {
		if (handled.has(key)) continue;
		envChanges.push([key, val]);
		if (val !== '') {
			nextLines.push(`${key}=${formatEnvValue(val)}`);
		}
	}

	writeFileSync(
		envPath,
		nextLines.length > 0 ? `${nextLines.join('\n')}\n` : '',
		{ encoding: 'utf8', mode: 0o600 },
	);
	chmodSync(envPath, 0o600);
	for (const [key, val] of envChanges) {
		if (val !== '') {
			process.env[key] = val;
		} else {
			delete process.env[key];
		}
	}
	return readPublicAppConfig(root);
}
