import {
	hasToolCall,
	type LanguageModel,
	stepCountIs,
	ToolLoopAgent,
	type ToolSet,
	tool,
} from 'ai';
import type { LlmProviderOptions } from '../../../llm/provider.ts';
import type { EnchantSessionStore } from '../checkpoint.ts';
import type { createStepHooks } from '../compaction.ts';
import {
	BUILDER_SYSTEM_PROMPT,
	buildRepairPrompt,
	buildResumePrompt,
} from '../prompts/builder.ts';
import { drainEnchantStream, type EnchantPrinter } from '../stream.ts';
import {
	type BuilderResponse,
	BuilderResponseSchema,
	type BuilderTurn,
	type DraftState,
	MAX_AGENT_STEPS,
	type ReviewHistoryEntry,
	type ReviewIssue,
} from '../types.ts';
import { buildDraftSnapshot } from '../validate.ts';

export function createBuilderRunner(deps: {
	model: LanguageModel;
	providerOptions: LlmProviderOptions;
	tools: ToolSet;
	stepHooks: ReturnType<typeof createStepHooks>;
	draft: DraftState;
	printer: EnchantPrinter;
	session: EnchantSessionStore;
	userPrompt: string;
	setChangeLog: (log: Set<string> | null) => void;
	signal?: AbortSignal;
}) {
	let pendingResponse: BuilderResponse | null = null;

	const buildAgent = new ToolLoopAgent({
		id: 'alice-build',
		model: deps.model,
		instructions: BUILDER_SYSTEM_PROMPT,
		tools: deps.tools,
		stopWhen: stepCountIs(MAX_AGENT_STEPS),
		providerOptions: deps.providerOptions as never,
		...deps.stepHooks('build'),
	});

	const repairAgent = new ToolLoopAgent({
		id: 'alice-repair',
		model: deps.model,
		instructions: BUILDER_SYSTEM_PROMPT,
		tools: {
			...deps.tools,
			submit_response: tool({
				description:
					'Submit your final repair summary and disposition (fixed or disputed) for every open review issue.',
				inputSchema: BuilderResponseSchema,
				execute: async (input) => {
					pendingResponse = input;
					return { ok: true, dispositions: input.dispositions.length };
				},
			}),
		},
		stopWhen: [stepCountIs(MAX_AGENT_STEPS), hasToolCall('submit_response')],
		providerOptions: deps.providerOptions as never,
		...deps.stepHooks('repair'),
	});

	return {
		async runBuild(resumed: boolean): Promise<void> {
			const prompt = resumed
				? buildResumePrompt(deps.userPrompt, buildDraftSnapshot(deps.draft))
				: deps.userPrompt;
			const res = await buildAgent.stream({
				prompt,
				abortSignal: deps.signal,
			});
			await drainEnchantStream(deps.printer, res.fullStream);
			if (deps.signal?.aborted) {
				throw new Error('Enchantment cancelled');
			}
		},

		async runRepair(params: {
			round: number;
			detErrors: string[];
			openIssues: ReviewIssue[];
			reviewHistory: ReviewHistoryEntry[];
		}): Promise<BuilderTurn> {
			const changes = new Set<string>();
			deps.setChangeLog(changes);

			deps.printer.warn(
				`Running repair pass #${params.round} (${params.detErrors.length} validation error(s), ${params.openIssues.length} open issue(s))...`,
			);

			const prompt = buildRepairPrompt({
				userPrompt: deps.userPrompt,
				round: params.round,
				detErrors: params.detErrors,
				openIssues: params.openIssues,
				reviewHistory: params.reviewHistory,
				snapshot: buildDraftSnapshot(deps.draft),
			});

			pendingResponse = null;
			let response: BuilderResponse;
			try {
				const res = await repairAgent.stream({
					prompt,
					abortSignal: deps.signal,
				});
				await drainEnchantStream(deps.printer, res.fullStream);
				if (deps.signal?.aborted) {
					throw new Error('Enchantment cancelled');
				}
				response = pendingResponse ?? {
					summary:
						changes.size > 0
							? `Updated ${changes.size} item(s).`
							: 'No changes made.',
					dispositions: [],
				};
			} finally {
				deps.setChangeLog(null);
			}

			const turn: BuilderTurn = {
				role: 'builder',
				round: params.round,
				changedItems: [...changes],
				summary: response.summary,
				dispositions: response.dispositions,
			};

			deps.session.writeTrace({
				type: 'builder_response',
				round: params.round,
				changedItems: turn.changedItems,
				summary: turn.summary,
				dispositions: turn.dispositions,
			});
			return turn;
		},
	};
}
