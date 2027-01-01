import { setDefaultResultOrder } from 'node:dns';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { runAgent } from './agent.ts';
import { parseCli } from './config.ts';
import { prepareCliRun } from './runs/cli.ts';
import { updateRunMeta, writeRunMeta } from './runs/meta.ts';
import {
	appendTimeJumpEntry,
	assertWritableSessionPath,
	countPersistedAssistantTurns,
	type SessionSyncState,
} from './runs/sessionSync.ts';
import { bootWorldSession } from './vm/session.ts';
import { runEnchant } from './world/enchant/index.ts';

// Avoid Happy Eyeballs falling back to blackholed IPv6 when IPv4 connect takes >250ms.
setDefaultResultOrder('ipv4first');
setDefaultAutoSelectFamilyAttemptTimeout(5_000);
// Silence false-positive AI SDK warnings on OpenAI-compatible proxy model IDs.
(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;

const cli = parseCli();

if (cli.mode === 'enchant') {
	const controller = new AbortController();
	const onSigint = () => {
		controller.abort(new Error('Interrupted by SIGINT'));
		process.exitCode = 130;
	};
	process.once('SIGINT', onSigint);
	try {
		await runEnchant(cli, { signal: controller.signal });
	} catch (err) {
		if (!controller.signal.aborted) throw err;
	} finally {
		process.off('SIGINT', onSigint);
	}
} else {
	const plan = prepareCliRun(cli);
	const {
		runId,
		paths,
		bundle,
		runConfig,
		resume,
		mergeNewSeeds,
		initialClockMs,
		resumeTimeJump,
		piSessionFile,
		piSyncedBytes,
		previousMeta,
		releaseLock,
	} = plan;

	let cancelled = false;
	let ready = false;
	let worldCommitted = false;
	let closeSession: ((opts?: { sync?: boolean }) => Promise<void>) | undefined;
	let closePromise: Promise<void> | undefined;
	const closeOnce = (opts?: { sync?: boolean }) => {
		if (!closePromise) {
			closePromise = closeSession?.(opts) ?? Promise.resolve();
		}
		return closePromise;
	};
	const bootPromise = bootWorldSession({
		config: runConfig,
		bundle,
		bundlePath: runConfig.bundlePath,
		runId,
		diskPath: paths.diskPath,
		worldStatePath: paths.worldPath,
		resume,
		mergeNewSeeds,
		initialClockMs,
		resumeTimeJump,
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
			await closeOnce({ sync: false }).catch(() => {});
			if (!ready && !worldCommitted && resume && previousMeta) {
				writeRunMeta(runId, previousMeta);
			} else {
				updateRunMeta(runId, {
					status: 'error',
					endedAt: new Date().toISOString(),
					error: 'Interrupted by SIGINT',
				});
			}
			releaseLock();
			process.exit(130);
		})();
	};
	process.once('SIGINT', onSigint);

	let session: Awaited<typeof bootPromise> = null;
	let runError: string | undefined;
	let syncState: SessionSyncState | undefined;
	try {
		session = await bootPromise;
		if (!session) {
			runError = cancelled ? 'Cancelled' : 'VM boot failed';
			process.exitCode = cancelled ? 130 : 1;
		} else {
			closeSession = session.close;
			const activeSession = session;
			console.log('World state:', activeSession.scene.statePath);
			const initialTurnIndex = resume
				? Math.max(
						activeSession.scene.lastTurnIndex,
						countPersistedAssistantTurns(paths.sessionPath),
					)
				: 0;
			const result = await runAgent(
				activeSession.vm,
				runConfig,
				activeSession.scene.files,
				runId,
				{
					sessionPath: paths.sessionPath,
					resume,
					searchEnabled: activeSession.scene.routing.search !== false,
					gatewayApiKey: activeSession.gatewayApiKey,
					piSessionFile,
					piSyncedBytes,
					onReady: () => {
						if (activeSession.appliedTimeJump) {
							assertWritableSessionPath(paths.sessionPath);
						}
						activeSession.scene.commitState();
						worldCommitted = true;
						if (activeSession.appliedTimeJump) {
							appendTimeJumpEntry(
								paths.sessionPath,
								activeSession.appliedTimeJump,
							);
						}
						ready = true;
					},
					turnHooks: {
						monitor: activeSession.monitor,
						setActiveTurnIndex: activeSession.scene.setActiveTurnIndex,
						recordTurnTiming: activeSession.scene.recordTurnTiming,
						initialTurnIndex,
					},
				},
			);
			syncState = result.syncState;
			if (cancelled || process.exitCode === 130) {
				runError = 'Interrupted';
			}
		}
	} catch (error) {
		runError = error instanceof Error ? error.message : String(error);
		throw error;
	} finally {
		process.off('SIGINT', onSigint);
		let lastWorldClockMs: number | undefined;
		try {
			lastWorldClockMs = session?.scene.now().getTime();
		} catch {
			// Clock may not have started.
		}
		const shouldSync = ready && !runError;
		try {
			await closeOnce({ sync: shouldSync });
		} catch (err) {
			if (!runError) {
				runError = err instanceof Error ? err.message : String(err);
				process.exitCode = 1;
			}
		}
		session?.scene.close();
		if (!ready && !worldCommitted && resume && previousMeta) {
			writeRunMeta(runId, previousMeta);
		} else if (!ready || runError) {
			updateRunMeta(runId, {
				status: 'error',
				endedAt: new Date().toISOString(),
				...(lastWorldClockMs !== undefined ? { lastWorldClockMs } : {}),
				error: runError ?? 'Run did not complete initialization',
			});
		} else {
			updateRunMeta(runId, {
				status: 'ended',
				endedAt: new Date().toISOString(),
				...(lastWorldClockMs !== undefined ? { lastWorldClockMs } : {}),
				...(syncState?.sessionFile
					? { piSessionFile: syncState.sessionFile }
					: {}),
				...(syncState ? { piSyncedBytes: syncState.syncedBytes } : {}),
				error: undefined,
			});
		}
		releaseLock();
	}
}
