import { setDefaultResultOrder } from 'node:dns';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { cancelEnchantJob } from './enchantJob.ts';
import { endActiveRun } from './runJob.ts';

setDefaultResultOrder('ipv4first');
setDefaultAutoSelectFamilyAttemptTimeout(5_000);
(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;

export async function shutdownAllJobs(): Promise<void> {
	cancelEnchantJob();
	await endActiveRun(undefined, 'Server shutting down');
}

export {
	type ActiveEnchantState,
	cancelEnchantJob,
	type EnchantStreamEvent,
	getActiveEnchantState,
	type LiveEnchantSnapshot,
	startEnchantJob,
	subscribeEnchant,
} from './enchantJob.ts';
export {
	type ActiveRunState,
	abortRunTurn,
	advanceRunTime,
	endActiveRun,
	getActiveRunState,
	keepAliveRun,
	type LiveToolItem,
	type LiveTurnSnapshot,
	type RunStreamEvent,
	resumeRunJob,
	sendRunMessage,
	startRunJob,
	subscribeRun,
} from './runJob.ts';
