export const API_TYPES = [
	'openai-completions',
	'openai-responses',
	'anthropic',
	'google',
] as const;

export type ApiType = (typeof API_TYPES)[number];

export const DEFAULT_API_TYPE: ApiType = 'openai-completions';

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

export const DEFAULT_THINKING: ThinkingLevel = 'low';

export const LLM_ROLES = ['agent', 'world', 'enchant', 'decision'] as const;

export type LlmRole = (typeof LLM_ROLES)[number];

export interface ResolvedRoleConfig {
	apiType: ApiType;
	baseUrl: string;
	apiKey: string;
	model: string;
	thinking: ThinkingLevel;
}

export interface PublicRoleConfig {
	model: string;
	apiType?: ApiType;
	baseUrl: string;
	hasApiKey: boolean;
	thinking?: ThinkingLevel;
}

export interface PublicAppConfig {
	apiType: ApiType;
	baseUrl: string;
	hasApiKey: boolean;
	thinking: ThinkingLevel;
	roles: Record<LlmRole, PublicRoleConfig>;
}

export interface RoleConfigUpdate {
	model?: string;
	apiType?: ApiType | '';
	baseUrl?: string;
	apiKey?: string;
	clearApiKey?: boolean;
	thinking?: ThinkingLevel | '';
}

export interface AppConfigUpdate {
	apiType?: ApiType;
	baseUrl?: string;
	apiKey?: string;
	clearApiKey?: boolean;
	thinking?: ThinkingLevel;
	roles?: Partial<Record<LlmRole, RoleConfigUpdate>>;
}
