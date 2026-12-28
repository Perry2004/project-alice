import { resolve } from 'node:path';
import type { StartConfig } from '../config.ts';
import { createWorldDns } from '../gateway/dns.ts';
import { gateway } from '../gateway/index.ts';
import { proxy } from '../gateway/inference.ts';
import { createWorldTls } from '../gateway/tls.ts';
import { createWorld, type WorldActivityEvent } from '../world/index.ts';
import type { WorldBundle } from '../world/schema.ts';
import { boot } from './index.ts';
import { guestEras, normalizeGuest } from './normalize.ts';

export async function bootWorldSession(options: {
	config: StartConfig;
	bundle: WorldBundle;
	bundlePath: string;
	runId: string;
	runsDir?: string;
	hvfDir?: string;
	isCancelled?: () => boolean;
	onVmCreated?: (close: () => Promise<void>) => void;
	onActivity?: (event: WorldActivityEvent) => void;
	onPauseChange?: (paused: boolean) => void;
}) {
	const { config, bundle, bundlePath, runId } = options;
	const scene = createWorld(
		config,
		bundle,
		bundlePath,
		runId,
		options.runsDir,
		options.onActivity,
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

	const { vm, monitor, close } = await boot(
		gateway(scene, {
			url: config.inferenceUrl,
			ip: worldDns.inferenceIp,
			handler: inferenceHandler,
		}),
		clock.seconds,
		options.hvfDir ? resolve(options.hvfDir) : undefined,
	);
	options.onVmCreated?.(close);

	if (options.isCancelled?.()) {
		await close();
		return null;
	}

	try {
		worldDns.attach(vm);
		await normalizeGuest(vm, {
			hostname: config.hostname,
			username: config.username,
			clockSeconds: clock.seconds,
			eras,
			nameservers: worldDns.nameservers,
			caCertPem: worldTls.caCertPem,
		});
		monitor.setPauseListener(options.onPauseChange);
		clock.start(monitor);
	} catch (error) {
		await close().catch(() => {});
		throw error;
	}

	return { scene, vm, monitor, close };
}
