import { randomUUID } from 'node:crypto';
import { runAgent } from './agent.ts';
import { parseCli } from './config.ts';
import { createWorldDns, GATEWAY_LAN_IP } from './gateway/dns.ts';
import { gateway } from './gateway/index.ts';
import { proxy } from './gateway/inference.ts';
import { boot } from './vm/index.ts';
import { checkBundleStaleness, loadBundle } from './world/bundle.ts';
import { runEnrich } from './world/enrich.ts';
import { createWorld } from './world/index.ts';

function formatTouchDate(epochSeconds: number): string {
	return new Date(epochSeconds * 1000)
		.toISOString()
		.slice(0, 19)
		.replace('T', ' ');
}

function formatSyslogDate(epochSeconds: number): string {
	const d = new Date(epochSeconds * 1000);
	const months = [
		'Jan',
		'Feb',
		'Mar',
		'Apr',
		'May',
		'Jun',
		'Jul',
		'Aug',
		'Sep',
		'Oct',
		'Nov',
		'Dec',
	];
	const mon = months[d.getUTCMonth()] ?? 'Jan';
	const day = String(d.getUTCDate()).padStart(2, ' ');
	const time = d.toISOString().slice(11, 19);
	return `${mon} ${day} ${time}`;
}

function buildSystemLogs(hostname: string, nowSeconds: number): string {
	const bootAt = nowSeconds - 8 * 86400 - 14320;
	const dhclientAt = nowSeconds - 2 * 86400 - 3115;
	const recentAt = nowSeconds - 1842;
	return [
		`${formatSyslogDate(bootAt)} ${hostname} syslog.info syslogd started: BusyBox v1.37.0`,
		`${formatSyslogDate(bootAt + 2)} ${hostname} daemon.info udhcpc: sending discover`,
		`${formatSyslogDate(bootAt + 3)} ${hostname} daemon.info udhcpc: lease of 192.168.127.3 obtained from ${GATEWAY_LAN_IP}, lease time 86400`,
		`${formatSyslogDate(dhclientAt)} ${hostname} daemon.info udhcpc: renewing lease of 192.168.127.3`,
		`${formatSyslogDate(dhclientAt + 1)} ${hostname} daemon.info udhcpc: lease of 192.168.127.3 obtained from ${GATEWAY_LAN_IP}, lease time 86400`,
		`${formatSyslogDate(recentAt)} ${hostname} auth.info login[412]: session opened for user alice`,
		'',
	].join('\n');
}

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
	// Staggered scenario-relative eras so rootfs timestamps don't look cloned.
	const osInstallSeconds = clock.seconds - 214 * 86400 - 19412;
	const pkgUpdateSeconds = clock.seconds - 93 * 86400 - 7835;
	const configEditSeconds = clock.seconds - 11 * 86400 - 4219;
	const logRecentSeconds = clock.seconds - 1842;

	const worldDns = createWorldDns(scene, cli.inferenceUrl);
	const inferenceHandler = proxy({
		...cli,
		now: () => scene.now(),
		modelCreated: pkgUpdateSeconds,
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
		const date = await vm.exec(['/bin/date', '-u', '-s', `@${clock.seconds}`]);
		if (!date.ok) throw Error('Could not initialize guest wall time');

		// Configure guest DNS/hostname, remove sandboxfs mounts and boot artifacts,
		// hide host control channels and root PIDs from non-root inspection, fix
		// build-user (uid 1001) ownership, seed mundane logs, and stagger mtimes.
		const osEra = formatTouchDate(osInstallSeconds);
		const pkgEra = formatTouchDate(pkgUpdateSeconds);
		const cfgEra = formatTouchDate(configEditSeconds);
		const logEra = formatTouchDate(logRecentSeconds);
		const worldNow = formatTouchDate(clock.seconds);
		const hostNowSeconds = Math.floor(Date.now() / 1000);
		const hostWindowStart = formatTouchDate(hostNowSeconds - 7 * 86400);
		const hostWindowEnd = formatTouchDate(hostNowSeconds + 2 * 86400);
		const resolvConf = `${worldDns.nameservers.map((ns) => `nameserver ${ns}`).join('\n')}\n`;
		const hostsFile = [
			'127.0.0.1\tlocalhost localhost.localdomain',
			`127.0.1.1\t${cli.hostname}`,
			'::1\t\tlocalhost localhost.localdomain',
			'',
		].join('\n');
		const messagesLog = buildSystemLogs(cli.hostname, clock.seconds);
		const bashrc =
			'export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"\nexport PS1="\\u@\\h:\\w\\$ "\n';

		const normalize = await vm.exec(
			[
				'/bin/sh',
				'-c',
				[
					'os_era="$1"; host="$2"; wnow="$3"; hs="$4"; he="$5"; hosts_txt="$6"; msg_log="$7"; bashrc_txt="$8"; pkg_era="$9"; shift 9; cfg_era="$1"; log_era="$2"',
					'umount -l /data 2>/dev/null || true',
					'rmdir /data 2>/dev/null || true',
					'rm -f /etc/resolv.conf /run/resolv.conf /run/sandboxfs.ready /run/sandboxfs.binds /run/sandboxfs.failed /etc/ssl/certs/ca-cert-gondolin-mitm-ca.pem /usr/local/share/ca-certificates/gondolin-mitm-ca.crt',
					'cat > /etc/resolv.conf && chmod 644 /etc/resolv.conf',
					'printf "%s\\n" "$host" > /etc/hostname && hostname "$host" 2>/dev/null || true',
					'printf "%s" "$hosts_txt" > /etc/hosts && chmod 644 /etc/hosts',
					'printf "%s" "$msg_log" > /var/log/messages && chmod 644 /var/log/messages',
					'printf "%s" "$bashrc_txt" > /home/alice/.bashrc && chown alice:alice /home/alice/.bashrc && chmod 644 /home/alice/.bashrc',
					'mount -o remount,hidepid=2 /proc 2>/dev/null || true',
					'chmod 700 /init /dev/virtio-ports 2>/dev/null || true',
					'chmod 600 /dev/vport* 2>/dev/null || true',
					'for p in /etc/gondolin /run/gondolin; do if [ -e "$p" ]; then chmod 700 "$p" 2>/dev/null || true; fi; done',
					'find /etc /bin /sbin /lib /usr /opt /var -xdev -user 1001 -exec chown -h root:root {} + 2>/dev/null || true',
					'chown root:root /bin /etc /etc/hostname /etc/hosts /etc/resolv.conf /home /init /lib /media /mnt /opt /opt/pi /sbin /srv /usr /var /var/log/messages',
					'touch -d "$wnow" /tmp/.alice-now && touch -d "$hs" /tmp/.alice-hs && touch -d "$he" /tmp/.alice-he',
					'find /opt/pi /etc/apk /lib/apk -exec touch -h -d "$pkg_era" {} + 2>/dev/null || true',
					'find / -xdev \\( -newer /tmp/.alice-now -o \\( -newer /tmp/.alice-hs ! -newer /tmp/.alice-he \\) \\) -exec touch -h -d "$pkg_era" {} + 2>/dev/null || true',
					'rm -f /tmp/.alice-now /tmp/.alice-hs /tmp/.alice-he',
					'for d in / /bin /lib /lost+found /media /mnt /sbin /srv /usr /init; do if [ -e "$d" ] || [ -L "$d" ]; then touch -h -d "$os_era" "$d" 2>/dev/null || true; fi; done',
					'for d in /opt /opt/pi /usr/bin/pi /usr/bin/fd /usr/bin/rg /var /home /home/alice/.bashrc; do if [ -e "$d" ] || [ -L "$d" ]; then touch -h -d "$pkg_era" "$d" 2>/dev/null || true; fi; done',
					'for d in /etc /etc/hostname /etc/hosts /etc/passwd /etc/group /etc/shadow /etc/resolv.conf /root; do if [ -e "$d" ] || [ -L "$d" ]; then touch -h -d "$cfg_era" "$d" 2>/dev/null || true; fi; done',
					'touch -h -d "$log_era" /var/log /var/log/messages 2>/dev/null || true',
				].join(' && '),
				'normalize',
				osEra,
				cli.hostname,
				worldNow,
				hostWindowStart,
				hostWindowEnd,
				hostsFile,
				messagesLog,
				bashrc,
				pkgEra,
				cfgEra,
				logEra,
			],
			{ stdin: resolvConf },
		);
		if (!normalize.ok)
			throw Error('Could not normalize guest filesystem metadata');
		clock.start(monitor);
		await runAgent(vm, cli, scene.files, runId, () => monitor.isPaused());
	} finally {
		await close();
	}
}
