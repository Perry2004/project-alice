import { randomUUID } from 'node:crypto';
import { setDefaultResultOrder } from 'node:dns';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { runAgent } from './agent.ts';
import { parseCli } from './config.ts';
import { createWorldDns } from './gateway/dns.ts';
import { gateway } from './gateway/index.ts';
import { proxy } from './gateway/inference.ts';
import { createWorldTls } from './gateway/tls.ts';
import { boot } from './vm/index.ts';
import { guestEras, normalizeGuest } from './vm/normalize.ts';
import { checkBundleStaleness, loadBundle } from './world/bundle.ts';
import { runEnrich } from './world/enrich.ts';
import { createWorld } from './world/index.ts';

// Avoid Happy Eyeballs falling back to blackholed IPv6 when IPv4 connect takes >250ms.
setDefaultResultOrder('ipv4first');
setDefaultAutoSelectFamilyAttemptTimeout(5_000);
// Silence false-positive AI SDK warnings on OpenAI-compatible proxy model IDs.
(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;

const cli = parseCli();

if (cli.mode === 'enrich') {
	await runEnrich(cli);
} else {
	const bundle = loadBundle(cli.bundlePath);
	checkBundleStaleness(bundle, cli.worldPath);

	const runId = `${new Date().toISOString().replaceAll(':', '-')}-${randomUUID().slice(0, 8)}`;
	const scene = createWorld(cli, bundle, cli.bundlePath, runId);
	console.log('World state:', scene.statePath);

	const { clock } = scene;
	const eras = guestEras(clock.seconds);
	const worldTls = await createWorldTls(clock.seconds * 1000);
	const worldDns = createWorldDns(scene, cli.inferenceUrl, worldTls);
	const inferenceHandler = proxy({
		...cli,
		now: () => scene.now(),
		modelCreated: eras.pkgUpdateSeconds,
	});
	const { vm, monitor, close } = await boot(
		gateway(scene, {
			url: cli.inferenceUrl,
			ip: worldDns.inferenceIp,
			handler: inferenceHandler,
		}),
		clock.seconds,
	);
	try {
		worldDns.attach(vm);
		await normalizeGuest(vm, {
			hostname: cli.hostname,
			clockSeconds: clock.seconds,
			eras,
			nameservers: worldDns.nameservers,
			caCertPem: worldTls.caCertPem,
		});
		clock.start(monitor);
		await runAgent(vm, cli, scene.files, runId);
	} finally {
		await close();
	}
}
