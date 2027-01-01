import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import {
	API_TYPES,
	type ApiType,
	type AppConfigUpdate,
	DEFAULT_API_TYPE,
	DEFAULT_THINKING,
	LLM_ROLES,
	type LlmRole,
	type PublicAppConfig,
	type PublicRoleConfig,
	type RoleConfigUpdate,
	THINKING_LEVELS,
	type ThinkingLevel,
} from './llm/types.ts';
import { registerLogSecret } from './logger.ts';

export type {
	AppConfigUpdate,
	PublicAppConfig,
	PublicRoleConfig,
	RoleConfigUpdate,
};

export interface RoleEnvKeys {
	model: string;
	apiType: string;
	baseUrl: string;
	apiKey: string;
	thinking: string;
}

export const ROLE_ENV_KEYS: Record<LlmRole, RoleEnvKeys> = {
	agent: {
		model: 'ALICE_MODEL',
		apiType: 'ALICE_AGENT_API_TYPE',
		baseUrl: 'ALICE_AGENT_BASE_URL',
		apiKey: 'ALICE_AGENT_API_KEY',
		thinking: 'ALICE_AGENT_THINKING',
	},
	world: {
		model: 'ALICE_WORLD_MODEL',
		apiType: 'ALICE_WORLD_API_TYPE',
		baseUrl: 'ALICE_WORLD_BASE_URL',
		apiKey: 'ALICE_WORLD_API_KEY',
		thinking: 'ALICE_WORLD_THINKING',
	},
	enchant: {
		model: 'ALICE_ENCHANT_MODEL',
		apiType: 'ALICE_ENCHANT_API_TYPE',
		baseUrl: 'ALICE_ENCHANT_BASE_URL',
		apiKey: 'ALICE_ENCHANT_API_KEY',
		thinking: 'ALICE_ENCHANT_THINKING',
	},
	decision: {
		model: 'ALICE_DECISION_MODEL',
		apiType: 'ALICE_DECISION_API_TYPE',
		baseUrl: 'ALICE_DECISION_BASE_URL',
		apiKey: 'ALICE_DECISION_API_KEY',
		thinking: 'ALICE_DECISION_THINKING',
	},
};

function readEnvMap(envPath: string): Record<string, string | undefined> {
	const fileValues = existsSync(envPath)
		? parseEnv(readFileSync(envPath, 'utf8'))
		: {};
	return { ...process.env, ...fileValues };
}

function parseOptionalApiType(raw: string | undefined): ApiType | undefined {
	const trimmed = raw?.trim();
	if (!trimmed) return undefined;
	return (API_TYPES as readonly string[]).includes(trimmed)
		? (trimmed as ApiType)
		: undefined;
}

function parseOptionalThinking(
	raw: string | undefined,
): ThinkingLevel | undefined {
	const trimmed = raw?.trim();
	if (!trimmed) return undefined;
	return (THINKING_LEVELS as readonly string[]).includes(trimmed)
		? (trimmed as ThinkingLevel)
		: undefined;
}

function readPublicRoleConfig(
	env: Record<string, string | undefined>,
	role: LlmRole,
): PublicRoleConfig {
	const keys = ROLE_ENV_KEYS[role];
	const str = (key: string) => env[key]?.trim() ?? '';
	const apiType = parseOptionalApiType(str(keys.apiType));
	const thinking = parseOptionalThinking(str(keys.thinking));
	return {
		model: str(keys.model),
		...(apiType ? { apiType } : {}),
		baseUrl: str(keys.baseUrl),
		hasApiKey: Boolean(str(keys.apiKey)),
		...(thinking ? { thinking } : {}),
	};
}

function toPublicConfig(
	env: Record<string, string | undefined>,
): PublicAppConfig {
	const str = (key: string) => env[key]?.trim() ?? '';
	return {
		apiType: parseOptionalApiType(str('ALICE_API_TYPE')) ?? DEFAULT_API_TYPE,
		baseUrl: str('ALICE_BASE_URL'),
		hasApiKey: Boolean(str('ALICE_API_KEY')),
		thinking: parseOptionalThinking(str('ALICE_THINKING')) ?? DEFAULT_THINKING,
		roles: {
			agent: readPublicRoleConfig(env, 'agent'),
			world: readPublicRoleConfig(env, 'world'),
			enchant: readPublicRoleConfig(env, 'enchant'),
			decision: readPublicRoleConfig(env, 'decision'),
		},
	};
}

export function readPublicAppConfig(root = process.cwd()): PublicAppConfig {
	return toPublicConfig(readEnvMap(resolve(root, '.env')));
}

export function readServerEnv(root = process.cwd()): {
	config: PublicAppConfig;
	apiKey: string;
	roleApiKeys: Record<LlmRole, string>;
} {
	const env = readEnvMap(resolve(root, '.env'));
	const str = (key: string) => env[key]?.trim() ?? '';
	const apiKey = str('ALICE_API_KEY');
	const roleApiKeys: Record<LlmRole, string> = {
		agent: str(ROLE_ENV_KEYS.agent.apiKey),
		world: str(ROLE_ENV_KEYS.world.apiKey),
		enchant: str(ROLE_ENV_KEYS.enchant.apiKey),
		decision: str(ROLE_ENV_KEYS.decision.apiKey),
	};
	registerLogSecret(apiKey);
	for (const role of LLM_ROLES) {
		registerLogSecret(roleApiKeys[role]);
	}
	return {
		config: toPublicConfig(env),
		apiKey,
		roleApiKeys,
	};
}

function formatEnvValue(value: string): string {
	if (/^[\w./:@+-]+$/.test(value)) return value;
	return JSON.stringify(value);
}

function queueSecretUpdate(
	pending: Map<string, string>,
	envKey: string,
	apiKey: string | undefined,
	clearApiKey: boolean | undefined,
): void {
	if (clearApiKey) {
		pending.set(envKey, '');
		return;
	}
	const trimmed = apiKey?.trim();
	if (trimmed) {
		pending.set(envKey, trimmed);
		registerLogSecret(trimmed);
	}
}

function queueRoleUpdates(
	pending: Map<string, string>,
	role: LlmRole,
	update: RoleConfigUpdate | undefined,
): void {
	if (!update) return;
	const keys = ROLE_ENV_KEYS[role];
	if (update.model !== undefined) {
		pending.set(keys.model, update.model.trim());
	}
	if (update.apiType !== undefined) {
		pending.set(keys.apiType, update.apiType.trim());
	}
	if (update.baseUrl !== undefined) {
		pending.set(keys.baseUrl, update.baseUrl.trim());
	}
	if (update.thinking !== undefined) {
		pending.set(keys.thinking, update.thinking.trim());
	}
	queueSecretUpdate(pending, keys.apiKey, update.apiKey, update.clearApiKey);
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
	if (updates.apiType !== undefined) {
		pending.set('ALICE_API_TYPE', updates.apiType.trim());
	}
	if (updates.baseUrl !== undefined) {
		pending.set('ALICE_BASE_URL', updates.baseUrl.trim());
	}
	if (updates.thinking !== undefined) {
		pending.set('ALICE_THINKING', updates.thinking.trim());
	}
	queueSecretUpdate(
		pending,
		'ALICE_API_KEY',
		updates.apiKey,
		updates.clearApiKey,
	);
	if (updates.roles) {
		for (const role of LLM_ROLES) {
			queueRoleUpdates(pending, role, updates.roles[role]);
		}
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
