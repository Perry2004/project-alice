import { randomUUID } from 'node:crypto';
import { setDefaultResultOrder } from 'node:dns';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { runAgent } from './agent.ts';
import {
	DEFAULT_HOSTNAME,
	DEFAULT_INFERENCE_URL,
	DEFAULT_MODEL_ALIAS,
	parseCli,
} from './config.ts';
import { bootWorldSession } from './vm/session.ts';
import { checkBundleStaleness, loadBundle } from './world/bundle.ts';
import { runEnchant } from './world/enchant/index.ts';

// Avoid Happy Eyeballs falling back to blackholed IPv6 when IPv4 connect takes >250ms.
setDefaultResultOrder('ipv4first');
setDefaultAutoSelectFamilyAttemptTimeout(5_000);
// Silence false-positive AI SDK warnings on OpenAI-compatible proxy model IDs.
(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;

const cli = parseCli();

if (cli.mode === 'enchant') {
	await runEnchant(cli);
} else {
	const bundle = loadBundle(cli.bundlePath);
	checkBundleStaleness(bundle, cli.worldPath);

	const runConfig = {
		...cli,
		username: bundle.vm?.username ?? cli.username,
		hostname:
			cli.hostname === DEFAULT_HOSTNAME && bundle.vm?.hostname
				? bundle.vm.hostname
				: cli.hostname,
		inferenceUrl:
			cli.inferenceUrl === DEFAULT_INFERENCE_URL && bundle.vm?.inferenceUrl
				? bundle.vm.inferenceUrl
				: cli.inferenceUrl,
		modelAlias:
			cli.modelAlias === DEFAULT_MODEL_ALIAS && bundle.vm?.modelAlias
				? bundle.vm.modelAlias
				: cli.modelAlias,
	};

	const runId = `${new Date().toISOString().replaceAll(':', '-')}-${randomUUID().slice(0, 8)}`;
	let cancelled = false;
	let closeSession: (() => Promise<void>) | undefined;
	let closePromise: Promise<void> | undefined;
	const closeOnce = () => {
		if (!closePromise) {
			closePromise = (closeSession?.() ?? Promise.resolve()).catch(() => {});
		}
		return closePromise;
	};
	const bootPromise = bootWorldSession({
		config: runConfig,
		bundle,
		bundlePath: runConfig.bundlePath,
		runId,
		isCancelled: () => cancelled,
		onVmCreated: (close) => {
			closeSession = close;
		},
	});
	const onSigint = () => {
		cancelled = true;
		void (async () => {
			if (!closeSession) {
				await bootPromise.catch(() => {});
			}
			await closeOnce();
			process.exit(130);
		})();
	};
	process.once('SIGINT', onSigint);

	try {
		const session = await bootPromise;
		if (!session) process.exit(cancelled ? 130 : 1);
		closeSession = session.close;

		console.log('World state:', session.scene.statePath);
		await runAgent(session.vm, runConfig, session.scene.files, runId);
	} finally {
		process.off('SIGINT', onSigint);
		await closeOnce();
	}
}
