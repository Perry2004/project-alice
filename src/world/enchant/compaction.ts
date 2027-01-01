import {
	createSummaryMessage,
	type LanguageModel,
	type ModelMessage,
	splitMessages,
	streamText,
} from 'ai';
import type { LlmProviderOptions } from '../../llm/provider.ts';
import type { EnchantSessionStore } from './checkpoint.ts';
import { COMPACTOR_SYSTEM_PROMPT } from './prompts/compactor.ts';
import type { EnchantPrinter } from './stream.ts';
import {
	type DraftState,
	ENCHANT_COMPACT_THRESHOLD,
	ENCHANT_KEEP_RECENT_EXCHANGES,
	type EnchantStage,
} from './types.ts';
import { buildDraftSnapshot } from './validate.ts';

function compactValue(value: unknown): unknown {
	if (typeof value === 'string') {
		return value.length > 400
			? `${value.slice(0, 400)}... [${value.length} chars]`
			: value;
	}
	if (Array.isArray(value)) return value.map(compactValue);
	if (value && typeof value === 'object') {
		return Object.fromEntries(
			Object.entries(value).map(([k, v]) => [k, compactValue(v)]),
		);
	}
	return value;
}

export function summarizeMessagesForCompaction(
	messages: readonly ModelMessage[],
): string {
	return JSON.stringify(
		messages.map((msg) => ({
			role: msg.role,
			content: Array.isArray(msg.content)
				? msg.content
						.filter((p) => p.type !== 'reasoning')
						.map((p) => compactValue(p))
				: compactValue(msg.content),
		})),
		null,
		2,
	).slice(0, 40_000);
}

export function createStepHooks(deps: {
	model: LanguageModel;
	providerOptions: LlmProviderOptions;
	draft: DraftState;
	printer: EnchantPrinter;
	session: EnchantSessionStore;
	signal?: AbortSignal;
	onCheckpoint: (phase: EnchantStage) => void;
}) {
	return (phase: EnchantStage) => ({
		prepareStep: async ({
			stepNumber,
			steps,
			messages,
		}: {
			stepNumber: number;
			steps: Array<{ usage?: { inputTokens?: number } }>;
			messages: ModelMessage[];
		}) => {
			const inputTokens = steps.at(-1)?.usage?.inputTokens ?? 0;
			if (inputTokens < ENCHANT_COMPACT_THRESHOLD || messages.length <= 2) {
				return undefined;
			}
			const [firstMsg, ...rest] = messages;
			if (!firstMsg) return undefined;
			const { older, recent } = splitMessages({
				messages: rest,
				keepCurrentTurn: false,
				keepRecentExchanges: ENCHANT_KEEP_RECENT_EXCHANGES,
			});
			if (older.length === 0) return undefined;

			const compactTask = deps.printer.task(
				`Compacting ${phase} context at step ${stepNumber} (${inputTokens} tok; summarizing ${older.length} older messages, keeping ${recent.length} recent)...`,
			);
			const snapshot = buildDraftSnapshot(deps.draft);
			let summaryText = '';
			let usage: unknown;
			try {
				const compactRes = streamText({
					model: deps.model,
					system: COMPACTOR_SYSTEM_PROMPT,
					prompt: `Saved draft index:\n${JSON.stringify(snapshot, null, 2)}\n\nOlder steps to compact:\n${summarizeMessagesForCompaction(older)}`,
					abortSignal: deps.signal,
					providerOptions: deps.providerOptions,
					onError: () => {},
				});
				for await (const part of compactRes.fullStream) {
					if (part.type === 'error') throw part.error;
				}
				summaryText = (await compactRes.text).trim();
				usage = await compactRes.usage;
				compactTask.succeed(
					`Compacted ${phase} context (${older.length} messages -> summary)`,
				);
			} catch (error) {
				const msg = error instanceof Error ? error.message : String(error);
				compactTask.fail(
					`Compaction summary failed (${msg}); using draft snapshot`,
				);
			}

			deps.session.writeTrace({
				type: 'compact',
				phase,
				step: stepNumber,
				inputTokens,
				threshold: ENCHANT_COMPACT_THRESHOLD,
				olderMessages: older.length,
				recentMessages: recent.length,
				usage: usage ?? null,
				summary: summaryText || null,
			});

			const handoff = [
				'Context compacted to stay within budget. Continue from the current draft without recreating already-saved items unless fixing an issue.',
				summaryText ? `Working summary:\n${summaryText}` : null,
				`Current saved draft index:\n${JSON.stringify(snapshot, null, 2)}`,
			]
				.filter(Boolean)
				.join('\n\n');

			return {
				messages: [firstMsg, createSummaryMessage(handoff), ...recent],
			};
		},

		onStepFinish: (step: {
			stepNumber: number;
			finishReason: string;
			usage: unknown;
			reasoningText?: string;
			text: string;
			toolCalls: Array<{
				toolCallId: string;
				toolName: string;
				input: unknown;
			}>;
			toolResults: Array<{
				toolCallId: string;
				toolName: string;
				output: unknown;
			}>;
		}) => {
			deps.session.writeTrace({
				type: 'step',
				phase,
				step: step.stepNumber,
				finishReason: step.finishReason,
				usage: step.usage,
				reasoning: step.reasoningText ?? null,
				text: step.text || null,
				toolCalls: step.toolCalls.map((c) => ({
					toolCallId: c.toolCallId,
					toolName: c.toolName,
					input: c.input,
				})),
				toolResults: step.toolResults.map((r) => ({
					toolCallId: r.toolCallId,
					toolName: r.toolName,
					output: r.output,
				})),
			});
			deps.onCheckpoint(phase);
		},
	});
}
