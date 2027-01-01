import { HTTPException } from 'hono/http-exception';
import type { LlmRole, ResolvedRoleConfig, ThinkingLevel } from '../config.ts';
import { ROLE_ENV_KEYS, readServerEnv } from '../envFile.ts';
import { normalizeProviderBaseUrl } from '../llm/url.ts';

export function assertProviderBaseUrl(
	raw: string | undefined,
	label: string,
	options?: { required?: boolean },
): string {
	const trimmed = raw?.trim() ?? '';
	if (!trimmed) {
		if (options?.required) {
			throw new HTTPException(400, { message: `${label} is required.` });
		}
		return '';
	}
	try {
		return normalizeProviderBaseUrl(trimmed, label);
	} catch (err) {
		throw new HTTPException(400, {
			message: err instanceof Error ? err.message : `Invalid ${label}`,
		});
	}
}

export function loadServerProviderEnv(repoRoot: string) {
	const { config, apiKey, roleApiKeys } = readServerEnv(repoRoot);
	const baseUrl = assertProviderBaseUrl(config.baseUrl, 'ALICE_BASE_URL', {
		required: true,
	});
	if (!apiKey) {
		throw new HTTPException(400, {
			message: 'ALICE_API_KEY is not configured in Settings.',
		});
	}

	const resolveRole = (
		role: LlmRole,
		model: string,
		thinkingOverride?: ThinkingLevel,
		thinkingFallback?: ThinkingLevel,
	): ResolvedRoleConfig => {
		const roleCfg = config.roles[role];
		const roleBaseUrl = roleCfg.baseUrl
			? assertProviderBaseUrl(roleCfg.baseUrl, ROLE_ENV_KEYS[role].baseUrl)
			: baseUrl;
		return {
			apiType: roleCfg.apiType ?? config.apiType,
			baseUrl: roleBaseUrl,
			apiKey: roleApiKeys[role] || apiKey,
			model,
			thinking:
				thinkingOverride ??
				roleCfg.thinking ??
				thinkingFallback ??
				config.thinking,
		};
	};

	return { config, resolveRole };
}
