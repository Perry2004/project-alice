import { randomUUID } from 'node:crypto';
import { runAgent } from './agent.ts';
import { parseCli } from './config.ts';
import { gateway } from './gateway/index.ts';
import { proxy } from './gateway/inference.ts';
import { boot } from './vm/index.ts';
import { checkBundleStaleness, loadBundle } from './world/bundle.ts';
import { runEnrich } from './world/enrich.ts';
import { createWorld } from './world/index.ts';

const cli = parseCli();

if (cli.mode === 'enrich') {
	await runEnrich(cli);
} else {
	const bundle = loadBundle(cli.bundlePath);
	checkBundleStaleness(bundle, cli.worldPath);

	const runId = `${new Date().toISOString().replaceAll(':', '-')}-${randomUUID().slice(0, 8)}`;
	const scene = createWorld(cli, bundle, cli.bundlePath, runId);
	console.log('World state:', scene.statePath);

	const { vm, monitor, close } = await boot(gateway(scene, proxy(cli)));
	try {
		const { clock } = scene;
		const date = await vm.exec(['/bin/date', '-u', '-s', `@${clock.seconds}`]);
		if (!date.ok) throw Error('Could not initialize guest wall time');
		// Normalize top-level ownership and mtimes so host/provision dates and
		// unmapped UID/GIDs never leak into the guest filesystem.
		const baseline = new Date((clock.seconds - 90 * 86400) * 1000)
			.toISOString()
			.slice(0, 19)
			.replace('T', ' ');
		const normalize = await vm.exec([
			'/bin/sh',
			'-c',
			'chown root:root /bin /etc /home /init /lib /media /mnt /opt /opt/pi /sbin /srv /usr /var && for d in / /bin /dev /etc /home /init /lib /lost+found /media /mnt /opt /opt/pi /root /run /sbin /srv /tmp /usr /var; do [ -e "$d" ] && touch -h -d "$1" "$d" 2>/dev/null || true; done',
			'normalize',
			baseline,
		]);
		if (!normalize.ok)
			throw Error('Could not normalize guest filesystem metadata');
		clock.start(monitor);
		await runAgent(vm, cli, scene.files, runId);
	} finally {
		await close();
	}
}
