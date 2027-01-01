import {
	hasToolCall,
	type LanguageModel,
	stepCountIs,
	ToolLoopAgent,
	type ToolSet,
	tool,
} from 'ai';
import type { LlmProviderOptions } from '../../../llm/provider.ts';
import type { WorldSource } from '../../schema.ts';
import type { EnchantSessionStore } from '../checkpoint.ts';
import type { createStepHooks } from '../compaction.ts';
import {
	buildReviewPrompt,
	REVIEWER_SYSTEM_PROMPT,
} from '../prompts/reviewer.ts';
import { drainEnchantStream, type EnchantPrinter } from '../stream.ts';
import {
	type DraftState,
	MAX_AGENT_STEPS,
	MAX_REVIEW_ROUNDS,
	type ReviewHistoryEntry,
	type ReviewIssue,
	type ReviewTurn,
	type ReviewVerdict,
	ReviewVerdictSchema,
} from '../types.ts';
import { buildMinimalManifest } from '../validate.ts';

export function createReviewerRunner(deps: {
	model: LanguageModel;
	providerOptions: LlmProviderOptions;
	readTools: ToolSet;
	stepHooks: ReturnType<typeof createStepHooks>;
	source: WorldSource;
	draft: DraftState;
	printer: EnchantPrinter;
	session: EnchantSessionStore;
	signal?: AbortSignal;
}) {
	let pendingVerdict: ReviewVerdict | null = null;

	const reviewAgent = new ToolLoopAgent({
		id: 'alice-review',
		model: deps.model,
		instructions: REVIEWER_SYSTEM_PROMPT,
		tools: {
			...deps.readTools,
			submit_review: tool({
				description:
					'Submit your final structured review verdict for this round. Call this once you finish inspecting the draft.',
				inputSchema: ReviewVerdictSchema,
				execute: async (input) => {
					pendingVerdict = input;
					return { ok: true, verdict: input.verdict };
				},
			}),
		},
		stopWhen: [stepCountIs(MAX_AGENT_STEPS), hasToolCall('submit_review')],
		providerOptions: deps.providerOptions as never,
		...deps.stepHooks('review'),
	});

	return {
		async runReview(params: {
			round: number;
			openIssues: ReviewIssue[];
			reviewHistory: ReviewHistoryEntry[];
		}): Promise<ReviewTurn> {
			deps.printer.status(
				`Running review round #${params.round}/${MAX_REVIEW_ROUNDS} (${deps.draft.sites.length} sites, ${deps.draft.home.length} home files, ${deps.draft.pages.length} seed pages)...`,
			);
			const reviewStart = performance.now();
			pendingVerdict = null;

			const prompt = buildReviewPrompt({
				round: params.round,
				manifest: buildMinimalManifest(deps.source, deps.draft),
				openIssues: params.openIssues,
				reviewHistory: params.reviewHistory,
			});

			const res = await reviewAgent.stream({
				prompt,
				abortSignal: deps.signal,
			});
			await drainEnchantStream(deps.printer, res.fullStream);
			if (deps.signal?.aborted) {
				throw new Error('Enchantment cancelled');
			}

			const outputFailed = pendingVerdict === null;
			const verdict: ReviewVerdict = pendingVerdict ?? {
				verdict: 'changes_requested',
				summary: 'Review stopped without calling submit_review.',
				resolutions: [],
				newIssues: [],
			};

			const resolvedOrWithdrawn = new Set(
				verdict.resolutions
					.filter((r) => r.status === 'resolved' || r.status === 'withdrawn')
					.map((r) => r.issueId),
			);
			const nextOpenMap = new Map<string, ReviewIssue>();
			for (const issue of params.openIssues) {
				if (!resolvedOrWithdrawn.has(issue.id)) {
					nextOpenMap.set(issue.id, issue);
				}
			}
			for (const issue of verdict.newIssues) {
				nextOpenMap.set(issue.id, issue);
			}
			const nextOpen = [...nextOpenMap.values()];
			const effectiveVerdict: 'approved' | 'changes_requested' =
				!outputFailed && verdict.verdict === 'approved' && nextOpen.length === 0
					? 'approved'
					: 'changes_requested';

			const durationMs = Math.round(performance.now() - reviewStart);
			const turn: ReviewTurn = {
				role: 'reviewer',
				round: params.round,
				verdict: effectiveVerdict,
				summary: verdict.summary,
				resolutions: verdict.resolutions,
				newIssues: verdict.newIssues,
				openIssues: nextOpen,
			};

			deps.session.writeTrace({
				type: 'review',
				round: params.round,
				durationMs,
				verdict: turn.verdict,
				summary: turn.summary,
				resolutions: turn.resolutions,
				newIssues: turn.newIssues,
				openIssues: turn.openIssues,
			});

			if (turn.verdict === 'approved') {
				deps.printer.status(
					`Review #${params.round} approved (${(durationMs / 1000).toFixed(1)}s)`,
				);
			} else {
				deps.printer.warn(
					`Review #${params.round} requested changes: ${nextOpen.length} open issue(s) (${(durationMs / 1000).toFixed(1)}s)`,
				);
			}
			return turn;
		},
	};
}
