import { existsSync } from 'node:fs';
import type { EnchantConfig } from '../../config.ts';
import { createLanguageModel, providerOptionsFor } from '../../llm/provider.ts';
import { loadWorldSource, saveBundle } from '../bundle.ts';
import {
	type WorldBundle,
	WorldBundleSchema,
	type WorldRouting,
	WorldRoutingSchema,
} from '../schema.ts';
import { createBuilderRunner } from './agents/builder.ts';
import { createReviewerRunner } from './agents/reviewer.ts';
import {
	acquireEnchantLock,
	checkpointPathForBundle,
	createEnchantSessionStore,
	enchantLockPathForBundle,
	enchantTracePathForBundle,
} from './checkpoint.ts';
import { createStepHooks } from './compaction.ts';
import {
	BUILDER_SYSTEM_PROMPT,
	buildInitialUserPrompt,
} from './prompts/builder.ts';
import { createEnchantPrinter } from './stream.ts';
import { createReadTools } from './tools/read.ts';
import { createWriteTools } from './tools/write.ts';
import {
	type DraftState,
	type EnchantLiveEvent,
	type EnchantStage,
	MAX_REVIEW_ROUNDS,
	type ReviewHistoryEntry,
	type ReviewIssue,
	type RunEnchantOptions,
} from './types.ts';
import { validateDraft } from './validate.ts';

export type { EnchantLiveEvent, RunEnchantOptions };
export {
	acquireEnchantLock,
	checkpointPathForBundle,
	enchantLockPathForBundle,
	enchantTracePathForBundle,
};

interface EnchantLoopState {
	stage: EnchantStage;
	round: number;
	reviewHistory: ReviewHistoryEntry[];
	openIssues: ReviewIssue[];
}

async function runReviewRepairLoop(deps: {
	state: EnchantLoopState;
	draft: DraftState;
	nowMs: number;
	resumed: boolean;
	builder: ReturnType<typeof createBuilderRunner>;
	reviewer: ReturnType<typeof createReviewerRunner>;
	printer: ReturnType<typeof createEnchantPrinter>;
	saveCheckpoint: (stage: EnchantStage, round: number) => void;
}): Promise<boolean> {
	const { state, draft, nowMs, resumed, builder, reviewer, printer } = deps;
	if (state.stage === 'build') {
		await builder.runBuild(resumed);
		state.stage = 'review';
		state.round = 1;
		deps.saveCheckpoint(state.stage, state.round);
	}

	let lastReviewApproved = false;
	while (true) {
		if (state.stage === 'review') {
			const detCheck = validateDraft(draft, nowMs);
			if (!detCheck.ok) {
				if (state.round >= MAX_REVIEW_ROUNDS) break;
				printer.warn(
					`Deterministic validation failed with ${detCheck.errors.length} error(s); queuing repair pass #${state.round}...`,
				);
				state.stage = 'repair';
				deps.saveCheckpoint(state.stage, state.round);
			} else {
				const reviewTurn = await reviewer.runReview({
					round: state.round,
					openIssues: state.openIssues,
					reviewHistory: state.reviewHistory,
				});
				state.reviewHistory.push(reviewTurn);
				state.openIssues = reviewTurn.openIssues;
				lastReviewApproved = reviewTurn.verdict === 'approved';
				if (
					reviewTurn.verdict === 'approved' ||
					state.round >= MAX_REVIEW_ROUNDS
				) {
					break;
				}
				state.stage = 'repair';
				deps.saveCheckpoint(state.stage, state.round);
			}
		}
		if (state.stage === 'repair') {
			const detErrors = validateDraft(draft, nowMs).errors;
			const builderTurn = await builder.runRepair({
				round: state.round,
				detErrors,
				openIssues: state.openIssues,
				reviewHistory: state.reviewHistory,
			});
			state.reviewHistory.push(builderTurn);
			state.round += 1;
			state.stage = 'review';
			deps.saveCheckpoint(state.stage, state.round);
		}
	}
	return lastReviewApproved;
}

function finalizeEnchantBundle(deps: {
	settings: EnchantConfig;
	source: ReturnType<typeof loadWorldSource>['source'];
	sourceHash: string;
	nowMs: number;
	draft: DraftState;
	openIssues: ReviewIssue[];
	lastReviewApproved: boolean;
	t0: number;
	session: ReturnType<typeof createEnchantSessionStore>;
	printer: ReturnType<typeof createEnchantPrinter>;
}): WorldBundle {
	const {
		settings,
		source,
		sourceHash,
		nowMs,
		draft,
		openIssues,
		lastReviewApproved,
		t0,
		session,
		printer,
	} = deps;
	const finalCheck = validateDraft(draft, nowMs);
	if (!finalCheck.ok) {
		throw Error(
			`Bundle failed deterministic validation:\n${finalCheck.errors.join('\n')}`,
		);
	}
	const auditPassed = lastReviewApproved && openIssues.length === 0;
	if (!auditPassed) {
		printer.warn(
			`Review still noted ${openIssues.length} unresolved issue(s): ${openIssues.map((i) => `[${i.id}/${i.category}] ${i.location}: ${i.description}`).join('; ')}`,
		);
	}

	const bundle: WorldBundle = WorldBundleSchema.parse({
		version: 2,
		sourceHash,
		builtAt: new Date().toISOString(),
		builderModel: settings.enchant.model,
		title: source.title,
		now: source.now,
		premise: source.premise,
		...(source.vm ? { vm: source.vm } : {}),
		...(source.setup ? { setup: source.setup } : {}),
		routing: draft.routing,
		sites: draft.sites,
		lore: draft.lore,
		home: draft.home,
		pages: draft.pages,
	});

	saveBundle(settings.outPath, bundle);
	session.clearCheckpoint();
	const elapsedMs = Math.round(performance.now() - t0);
	session.writeTrace({
		type: 'complete',
		elapsedMs,
		outPath: settings.outPath,
		counts: {
			sites: bundle.sites.length,
			lore: bundle.lore.length,
			home: bundle.home.length,
			pages: bundle.pages.length,
		},
		external: bundle.routing.external,
		auditPassed,
		validation: finalCheck,
	});
	printer.outro(
		`Wrote ${settings.outPath} in ${(elapsedMs / 1000).toFixed(1)}s (${bundle.sites.length} sites, ${bundle.lore.length} lore, ${bundle.home.length} home files, ${bundle.pages.length} seed pages, external=${bundle.routing.external}, review=${auditPassed ? 'approved' : 'warnings'})`,
	);
	return bundle;
}

export async function runEnchant(
	settings: EnchantConfig,
	options?: RunEnchantOptions,
): Promise<WorldBundle> {
	const releaseLock = options?.lockHeld
		? () => {}
		: acquireEnchantLock(settings.outPath);
	try {
		return await runEnchantLocked(settings, options);
	} finally {
		releaseLock();
	}
}

async function runEnchantLocked(
	settings: EnchantConfig,
	options?: RunEnchantOptions,
): Promise<WorldBundle> {
	const { source, sourceHash } = loadWorldSource(settings.worldPath);
	const nowMs = Date.parse(source.now);

	const initialRouting: WorldRouting = WorldRoutingSchema.parse({
		external: source.routing?.external ?? 'decide',
		search: source.routing?.search ?? true,
		passthrough: source.routing?.passthrough ?? [],
		augment: source.routing?.augment ?? [],
		block: source.routing?.block ?? [],
	});

	const draft: DraftState = {
		routing: initialRouting,
		sites: [],
		lore: source.lore.map((entry) => ({ ...entry })),
		home: [],
		pages: [],
	};

	const model = createLanguageModel(settings.enchant);
	const providerOptions = providerOptionsFor(
		settings.enchant.apiType,
		settings.enchant.thinking,
		settings.enchant.model,
	);
	const redact = (text: string) =>
		text.replaceAll(settings.enchant.apiKey, '[redacted]');
	const emit = (event: EnchantLiveEvent) => options?.onEvent?.(event);
	const printer = createEnchantPrinter(redact, emit, options?.quiet);
	const session = createEnchantSessionStore(settings.outPath, redact, emit);

	let activeChangeLog: Set<string> | null = null;
	const readTools = createReadTools({ source, draft });
	const writeTools = createWriteTools({
		source,
		nowMs,
		draft,
		recordChange: (item) => activeChangeLog?.add(item),
	});
	const allTools = { ...readTools, ...writeTools };

	const state: EnchantLoopState = {
		stage: 'build',
		round: 1,
		reviewHistory: [],
		openIssues: [],
	};
	let resumed = false;

	const saveCheckpoint = (nextStage: EnchantStage, nextRound: number) => {
		session.saveCheckpoint({
			sourceHash,
			stage: nextStage,
			round: nextRound,
			draft,
			reviewHistory: state.reviewHistory,
			openIssues: state.openIssues,
		});
	};

	printer.intro(
		`ALICE Enchant · ${settings.enchant.model} (${settings.enchant.thinking})`,
	);
	printer.status(`Source: ${settings.worldPath}`);
	printer.status(`Trace:  ${session.tracePath}`);

	const loaded = session.loadCheckpoint(sourceHash, settings.force, printer);
	if (loaded) {
		Object.assign(draft, loaded.draft);
		state.stage = loaded.stage;
		state.round = loaded.round;
		state.reviewHistory = loaded.reviewHistory;
		state.openIssues = loaded.openIssues;
		resumed = true;
		printer.status(
			`Resuming from checkpoint at stage=${state.stage}${state.stage !== 'build' ? `#${state.round}` : ''} (${draft.sites.length} sites, ${draft.lore.length} lore, ${draft.home.length} home files, ${draft.pages.length} seed pages) -- use --force to restart`,
		);
	}

	const userPrompt = buildInitialUserPrompt(source);
	const t0 = performance.now();

	if (resumed && existsSync(session.tracePath)) {
		session.writeTrace({
			type: 'resume',
			stage: state.stage,
			model: settings.enchant.model,
			thinking: settings.enchant.thinking,
			counts: {
				sites: draft.sites.length,
				lore: draft.lore.length,
				home: draft.home.length,
				pages: draft.pages.length,
			},
		});
	} else {
		session.resetTrace();
		session.writeTrace({
			type: 'start',
			worldPath: settings.worldPath,
			outPath: settings.outPath,
			sourceHash,
			model: settings.enchant.model,
			thinking: settings.enchant.thinking,
			title: source.title ?? null,
			now: source.now,
			systemPrompt: BUILDER_SYSTEM_PROMPT,
			userPrompt,
		});
	}

	const stepHooks = createStepHooks({
		model,
		providerOptions,
		draft,
		printer,
		session,
		signal: options?.signal,
		onCheckpoint: (phase) => saveCheckpoint(phase, state.round),
	});

	const builder = createBuilderRunner({
		model,
		providerOptions,
		tools: allTools,
		stepHooks,
		draft,
		printer,
		session,
		userPrompt,
		setChangeLog: (log) => {
			activeChangeLog = log;
		},
		signal: options?.signal,
	});

	const reviewer = createReviewerRunner({
		model,
		providerOptions,
		readTools,
		stepHooks,
		source,
		draft,
		printer,
		session,
		signal: options?.signal,
	});

	try {
		const lastReviewApproved = await runReviewRepairLoop({
			state,
			draft,
			nowMs,
			resumed,
			builder,
			reviewer,
			printer,
			saveCheckpoint,
		});
		return finalizeEnchantBundle({
			settings,
			source,
			sourceHash,
			nowMs,
			draft,
			openIssues: state.openIssues,
			lastReviewApproved,
			t0,
			session,
			printer,
		});
	} catch (error) {
		printer.error(error instanceof Error ? error.message : String(error));
		session.writeTrace({
			type: 'error',
			elapsedMs: Math.round(performance.now() - t0),
			message: error instanceof Error ? error.message : String(error),
		});
		throw error;
	} finally {
		printer.flush();
	}
}
