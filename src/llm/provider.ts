import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel, streamText } from 'ai';
import type { ApiType, ResolvedRoleConfig, ThinkingLevel } from './types.ts';

type NonOffThinkingLevel = Exclude<ThinkingLevel, 'off'>;

export type LlmProviderOptions = NonNullable<
	Parameters<typeof streamText>[0]['providerOptions']
>;

const ANTHROPIC_THINKING_BUDGETS: Record<NonOffThinkingLevel, number> = {
	minimal: 1024,
	low: 2048,
	medium: 8192,
	high: 16384,
	xhigh: 24576,
	max: 32768,
};

const GOOGLE_THINKING_BUDGETS: Record<NonOffThinkingLevel, number> = {
	minimal: 1024,
	low: 2048,
	medium: 8192,
	high: 16384,
	xhigh: 24576,
	max: 24576,
};

const ADAPTIVE_ANTHROPIC_RE =
	/(?:^|\/)claude-(?:opus|sonnet|haiku)-(?:4-[6-9]|4\.[6-9]|[5-9])(?:\b|[-.])/i;
const GEMINI_BUDGET_ONLY_RE = /(?:^|\/)gemini-2\.5(?:\b|[-.])/i;

export function createLanguageModel(
	config: Pick<ResolvedRoleConfig, 'apiType' | 'baseUrl' | 'apiKey' | 'model'>,
): LanguageModel {
	switch (config.apiType) {
		case 'openai-completions': {
			const compatible = createOpenAICompatible({
				name: 'openaiCompatible',
				baseURL: config.baseUrl,
				apiKey: config.apiKey,
				includeUsage: true,
				supportsStructuredOutputs: true,
			});
			return compatible.chatModel(config.model);
		}
		case 'openai-responses': {
			const openai = createOpenAI({
				baseURL: config.baseUrl,
				apiKey: config.apiKey,
			});
			return openai.responses(config.model);
		}
		case 'anthropic': {
			const anthropic = createAnthropic({
				baseURL: config.baseUrl,
				apiKey: config.apiKey,
			});
			return anthropic(config.model);
		}
		case 'google': {
			const google = createGoogleGenerativeAI({
				baseURL: config.baseUrl,
				apiKey: config.apiKey,
			});
			return google(config.model);
		}
	}
}

export function providerOptionsFor(
	apiType: ApiType,
	thinking: ThinkingLevel,
	modelId?: string,
): LlmProviderOptions {
	switch (apiType) {
		case 'openai-completions':
			return thinking === 'off'
				? {}
				: {
						openaiCompatible: {
							reasoningEffort: thinking,
						},
					};

		case 'openai-responses':
			return {
				openai: {
					store: false,
					...(thinking === 'off'
						? {}
						: {
								forceReasoning: true,
								reasoningEffort: thinking,
								reasoningSummary: 'detailed',
								systemMessageMode: 'system',
							}),
				},
			};

		case 'anthropic':
			if (thinking === 'off') {
				return {
					anthropic: {
						thinking: { type: 'disabled' },
					},
				};
			}
			if (modelId && ADAPTIVE_ANTHROPIC_RE.test(modelId)) {
				return {
					anthropic: {
						thinking: { type: 'adaptive', display: 'summarized' },
						effort: thinking === 'minimal' ? 'low' : thinking,
					},
				};
			}
			return {
				anthropic: {
					thinking: {
						type: 'enabled',
						budgetTokens: ANTHROPIC_THINKING_BUDGETS[thinking],
					},
				},
			};

		case 'google':
			if (thinking === 'off') {
				return {};
			}
			if (modelId && GEMINI_BUDGET_ONLY_RE.test(modelId)) {
				return {
					google: {
						thinkingConfig: {
							includeThoughts: true,
							thinkingBudget: GOOGLE_THINKING_BUDGETS[thinking],
						},
					},
				};
			}
			return {
				google: {
					thinkingConfig: {
						includeThoughts: true,
						thinkingLevel: thinking === 'max' ? 'xhigh' : thinking,
					},
				},
			};
	}
}

export function collectRoleApiKeys(
	roles: Partial<
		Record<string, Pick<ResolvedRoleConfig, 'apiKey'> | undefined>
	>,
	extraKeys: ReadonlyArray<string | undefined> = [],
): string[] {
	const keys = new Set<string>();
	for (const role of Object.values(roles)) {
		const trimmed = role?.apiKey?.trim();
		if (trimmed) keys.add(trimmed);
	}
	for (const extra of extraKeys) {
		const trimmed = extra?.trim();
		if (trimmed) keys.add(trimmed);
	}
	return [...keys];
}
