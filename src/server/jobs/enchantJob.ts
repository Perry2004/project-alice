import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import { HTTPException } from 'hono/http-exception';
import type { EnchantConfig, ThinkingLevel } from '../../config.ts';
import { readServerEnv } from '../../envFile.ts';
import { LockError } from '../../locks.ts';
import { createLogger } from '../../logger.ts';
import { defaultBundlePath, resolveWorldLocation } from '../../world/bundle.ts';

const log = createLogger('server:enchant');

import {
	acquireEnchantLock,
	type EnchantLiveEvent,
	runEnchant,
} from '../../world/enchant/index.ts';
import { assertHttpsUrl } from '../validation.ts';

export interface ActiveEnchantState {
	world: string;
	model: string;
	thinking: ThinkingLevel;
	force: boolean;
	status: 'running' | 'complete' | 'error' | 'cancelled';
	error?: string;
	startedAt: string;
}

export interface LiveEnchantSnapshot {
	thinking: string;
	text: string;
	pendingTool: string | null;
}

export type EnchantStreamEvent =
	| { type: 'snapshot'; state: ActiveEnchantState; live: LiveEnchantSnapshot }
	| { type: 'event'; event: EnchantLiveEvent }
	| { type: 'done'; state: ActiveEnchantState };

interface InternalEnchantJob {
	state: ActiveEnchantState;
	live: LiveEnchantSnapshot;
	bus: EventEmitter;
	controller: AbortController;
}

let activeEnchant: InternalEnchantJob | null = null;

export function getActiveEnchantState(): ActiveEnchantState | null {
	return activeEnchant ? { ...activeEnchant.state } : null;
}

export function subscribeEnchant(
	world: string,
	listener: (ev: EnchantStreamEvent) => void,
): (() => void) | null {
	if (!activeEnchant || activeEnchant.state.world !== world) return null;
	const job = activeEnchant;
	const wrapped = (ev: EnchantStreamEvent) => {
		try {
			listener(ev);
		} catch {
			// Ignore disconnected listener
		}
	};
	job.bus.on('event', wrapped);
	wrapped({
		type: 'snapshot',
		state: { ...job.state },
		live: { ...job.live },
	});
	return () => {
		job.bus.off('event', wrapped);
	};
}

export function startEnchantJob(
	input: {
		world: string;
		model?: string;
		thinking?: ThinkingLevel;
		force?: boolean;
	},
	repoRoot: string,
): ActiveEnchantState {
	if (activeEnchant && activeEnchant.state.status === 'running') {
		throw new HTTPException(409, {
			message: `Enchantment is already running for "${activeEnchant.state.world}". Cancel it first.`,
		});
	}

	const { config, apiKey } = readServerEnv(repoRoot);
	const baseUrl = config.baseUrl.replace(/\/$/, '');
	if (!baseUrl) {
		throw new HTTPException(400, {
			message: 'ALICE_BASE_URL is not configured in Settings.',
		});
	}
	assertHttpsUrl(baseUrl, 'ALICE_BASE_URL');
	if (!apiKey) {
		throw new HTTPException(400, {
			message: 'ALICE_API_KEY is not configured in Settings.',
		});
	}

	const enchantModel = input.model?.trim() || config.enchantModel;
	if (!enchantModel) {
		throw new HTTPException(400, {
			message:
				'Enchant model is required (set ALICE_ENCHANT_MODEL in Settings or Enchant form).',
		});
	}

	const thinking = input.thinking ?? config.thinking;
	const force = Boolean(input.force);
	const { worldPath, worldName } = resolveWorldLocation(
		input.world,
		resolve(repoRoot, 'worlds'),
	);
	const outPath = defaultBundlePath(worldName);

	const enchantConfig: EnchantConfig = {
		mode: 'enchant',
		baseUrl,
		endpoint: new URL(`${baseUrl}/responses`),
		key: apiKey,
		enchantModel,
		thinking,
		worldPath: resolve(repoRoot, worldPath),
		outPath: resolve(repoRoot, outPath),
		force,
	};

	let releaseLock: () => void;
	try {
		releaseLock = acquireEnchantLock(enchantConfig.outPath);
	} catch (err) {
		if (err instanceof LockError) {
			throw new HTTPException(409, { message: err.message });
		}
		throw err;
	}

	const controller = new AbortController();
	const job: InternalEnchantJob = {
		state: {
			world: worldName,
			model: enchantModel,
			thinking,
			force,
			status: 'running',
			startedAt: new Date().toISOString(),
		},
		live: { thinking: '', text: '', pendingTool: null },
		bus: new EventEmitter(),
		controller,
	};
	job.bus.setMaxListeners(50);
	activeEnchant = job;

	void (async () => {
		log.info(
			{ world: worldName, model: enchantModel, force },
			'Enchant started',
		);
		try {
			await runEnchant(enchantConfig, {
				signal: controller.signal,
				quiet: true,
				lockHeld: true,
				onEvent(event) {
					applyEnchantLiveEvent(job.live, event);
					job.bus.emit('event', {
						type: 'event',
						event,
					} satisfies EnchantStreamEvent);
				},
			});
			job.state.status = 'complete';
			log.info({ world: worldName }, 'Enchant complete');
		} catch (error) {
			if (controller.signal.aborted) {
				job.state.status = 'cancelled';
				job.state.error = 'Cancelled';
				log.info({ world: worldName }, 'Enchant cancelled');
			} else {
				job.state.status = 'error';
				job.state.error =
					error instanceof Error ? error.message : String(error);
				log.error({ err: error, world: worldName }, 'Enchant failed');
			}
		} finally {
			releaseLock();
			job.bus.emit('event', {
				type: 'done',
				state: { ...job.state },
			} satisfies EnchantStreamEvent);
			job.bus.removeAllListeners();
			if (activeEnchant === job) activeEnchant = null;
		}
	})();

	return { ...job.state };
}

function applyEnchantLiveEvent(
	live: LiveEnchantSnapshot,
	event: EnchantLiveEvent,
) {
	switch (event.type) {
		case 'thinking_delta':
			live.thinking += event.text;
			break;
		case 'thinking_end':
			live.thinking = '';
			break;
		case 'text_delta':
			live.text += event.text;
			break;
		case 'text_end':
			live.text = '';
			break;
		case 'tool_pending':
			live.pendingTool = event.toolName;
			break;
		case 'tool_start':
			live.pendingTool = event.summary
				? `${event.toolName}: ${event.summary}`
				: event.toolName;
			break;
		case 'tool_end':
			live.pendingTool = null;
			break;
	}
}

export function cancelEnchantJob(world?: string): void {
	if (!activeEnchant) return;
	if (world && activeEnchant.state.world !== world) return;
	activeEnchant.controller.abort(new Error('Cancelled by user'));
}
