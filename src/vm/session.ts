import { resolve } from 'node:path';
import type { StartConfig } from '../config.ts';
import { createWorldDns } from '../gateway/dns.ts';
import { gateway } from '../gateway/index.ts';
import { proxy } from '../gateway/inference.ts';
import { createWorldTls } from '../gateway/tls.ts';
import { createWorld, type WorldActivityEvent } from '../world/index.ts';
import type { WorldBundle } from '../world/schema.ts';
import { boot } from './index.ts';
import {
	guestEras,
	normalizeGuest,
	normalizeGuestOnResume,
} from './normalize.ts';

export async function bootWorldSession(options: {
	config: StartConfig;
	bundle: WorldBundle;
	bundlePath: string;
	runId: string;
	runsDir?: string;
	hvfDir?: string;
	diskPath?: string;
	worldStatePath?: string;
	resume?: boolean;
	mergeNewSeeds?: boolean;
	initialClockMs?: number;
	isCancelled?: () => boolean;
	onVmCreated?: (close: (opts?: { sync?: boolean }) => Promise<void>) => void;
	onActivity?: (event: WorldActivityEvent) => void;
	onPauseChange?: (paused: boolean) => void;
}) {
	const { config, bundle, bundlePath, runId } = options;
	const resume = Boolean(options.resume);
	const scene = createWorld(
		config,
		bundle,
		bundlePath,
		runId,
		options.runsDir,
		options.onActivity,
		{
			statePath: options.worldStatePath,
			resume,
			mergeNewSeeds: options.mergeNewSeeds,
			initialClockMs: options.initialClockMs,
		},
	);
	const { clock } = scene;
	const eras = guestEras(clock.seconds);
	const worldTls = await createWorldTls(clock.seconds * 1000);
	const worldDns = createWorldDns(scene, config.inferenceUrl, worldTls);
	const inferenceHandler = proxy({
		...config,
		now: () => scene.now(),
		modelCreated: eras.pkgUpdateSeconds,
	});

	let booted: Awaited<ReturnType<typeof boot>>;
	try {
		booted = await boot(
			gateway(scene, {
				url: config.inferenceUrl,
				ip: worldDns.inferenceIp,
				handler: inferenceHandler,
			}),
			clock.seconds,
			options.hvfDir ? resolve(options.hvfDir) : undefined,
			{
				diskPath: options.diskPath,
				resume,
				isCancelled: options.isCancelled,
			},
		);
	} catch (error) {
		if (options.isCancelled?.()) return null;
		throw error;
	}
	const { vm, monitor, close } = booted;
	options.onVmCreated?.(close);

	if (options.isCancelled?.()) {
		await close();
		return null;
	}

	try {
		worldDns.attach(vm);
		if (resume) {
			await normalizeGuestOnResume(vm, {
				hostname: config.hostname,
				username: config.username,
				clockSeconds: clock.seconds,
				nameservers: worldDns.nameservers,
				caCertPem: worldTls.caCertPem,
			});
		} else {
			await normalizeGuest(vm, {
				hostname: config.hostname,
				username: config.username,
				clockSeconds: clock.seconds,
				eras,
				nameservers: worldDns.nameservers,
				caCertPem: worldTls.caCertPem,
			});
		}
		monitor.setPauseListener(options.onPauseChange);
		clock.start(monitor);
	} catch (error) {
		await close().catch(() => {});
		throw error;
	}

	return { scene, vm, monitor, close };
}
