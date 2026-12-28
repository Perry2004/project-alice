import { readFileSync } from 'node:fs';
import type { VM } from '@earendil-works/gondolin';
import { GATEWAY_LAN_IP } from '../gateway/dns.ts';

const normalizeScript = readFileSync(
	new URL('./scripts/normalize.sh', import.meta.url),
	'utf8',
);

const normalizeResumeScript = readFileSync(
	new URL('./scripts/normalize-resume.sh', import.meta.url),
	'utf8',
);

const BASHRC_CONTENT =
	'export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"\nexport PS1="\\u@\\h:\\w\\$ "\n';

export const formatTouchDate = (input: Date | number | string) =>
	new Date(input).toISOString().slice(0, 19).replace('T', ' ');

function formatSyslogDate(epochSeconds: number): string {
	const [, day, mon, , time] = new Date(epochSeconds * 1000)
		.toUTCString()
		.split(' ');
	return `${mon} ${String(Number(day)).padStart(2, ' ')} ${time}`;
}

// Staggered scenario-relative eras so rootfs timestamps don't look cloned.
export const guestEras = (clockSeconds: number) => ({
	osInstallSeconds: clockSeconds - 214 * 86400 - 19412,
	pkgUpdateSeconds: clockSeconds - 93 * 86400 - 7835,
	configEditSeconds: clockSeconds - 11 * 86400 - 4219,
	logRecentSeconds: clockSeconds - 1842,
});

export type GuestEras = ReturnType<typeof guestEras>;

function buildSystemLogs(
	hostname: string,
	username: string,
	nowSeconds: number,
): string {
	const bootAt = nowSeconds - 8 * 86400 - 14320;
	const dhclientAt = nowSeconds - 2 * 86400 - 3115;
	const recentAt = nowSeconds - 1842;
	const line = (at: number, msg: string) =>
		`${formatSyslogDate(at)} ${hostname} ${msg}`;
	return [
		line(bootAt, 'syslog.info syslogd started: BusyBox v1.37.0'),
		line(bootAt + 2, 'daemon.info udhcpc: sending discover'),
		line(
			bootAt + 3,
			`daemon.info udhcpc: lease of 192.168.127.3 obtained from ${GATEWAY_LAN_IP}, lease time 86400`,
		),
		line(dhclientAt, 'daemon.info udhcpc: renewing lease of 192.168.127.3'),
		line(
			dhclientAt + 1,
			`daemon.info udhcpc: lease of 192.168.127.3 obtained from ${GATEWAY_LAN_IP}, lease time 86400`,
		),
		line(recentAt, `auth.info login[412]: session opened for user ${username}`),
		'',
	].join('\n');
}

export async function normalizeGuest(
	vm: VM,
	{
		hostname,
		username,
		clockSeconds,
		eras,
		nameservers,
		caCertPem,
	}: {
		hostname: string;
		username: string;
		clockSeconds: number;
		eras: GuestEras;
		nameservers: readonly string[];
		caCertPem?: string;
	},
): Promise<void> {
	const date = await vm.exec(['/bin/date', '-u', '-s', `@${clockSeconds}`]);
	if (!date.ok) throw Error('Could not initialize guest wall time');

	const hostNow = Math.floor(Date.now() / 1000);
	const res = await vm.exec(['/bin/sh', '-c', normalizeScript], {
		stdin: `${nameservers.map((ns) => `nameserver ${ns}`).join('\n')}\n`,
		env: {
			GUEST_HOSTNAME: hostname,
			GUEST_USERNAME: username,
			HOSTS_CONTENT: [
				'127.0.0.1\tlocalhost localhost.localdomain',
				`127.0.1.1\t${hostname}`,
				'::1\t\tlocalhost localhost.localdomain',
				'',
			].join('\n'),
			MESSAGES_LOG: buildSystemLogs(hostname, username, clockSeconds),
			BASHRC_CONTENT,
			WORLD_CA_CERT: caCertPem ?? '',
			OS_ERA: formatTouchDate(eras.osInstallSeconds * 1000),
			PKG_ERA: formatTouchDate(eras.pkgUpdateSeconds * 1000),
			CFG_ERA: formatTouchDate(eras.configEditSeconds * 1000),
			LOG_ERA: formatTouchDate(eras.logRecentSeconds * 1000),
			WORLD_NOW: formatTouchDate(clockSeconds * 1000),
			HOST_WINDOW_START: formatTouchDate((hostNow - 7 * 86400) * 1000),
			HOST_WINDOW_END: formatTouchDate((hostNow + 2 * 86400) * 1000),
		},
	});
	if (!res.ok) throw Error('Could not normalize guest filesystem metadata');
}

export async function normalizeGuestOnResume(
	vm: VM,
	{
		hostname,
		username,
		clockSeconds,
		nameservers,
		caCertPem,
	}: {
		hostname: string;
		username: string;
		clockSeconds: number;
		nameservers: readonly string[];
		caCertPem?: string;
	},
): Promise<void> {
	const date = await vm.exec(['/bin/date', '-u', '-s', `@${clockSeconds}`]);
	if (!date.ok) throw Error('Could not restore guest wall time');

	const res = await vm.exec(['/bin/sh', '-c', normalizeResumeScript], {
		stdin: `${nameservers.map((ns) => `nameserver ${ns}`).join('\n')}\n`,
		env: {
			GUEST_HOSTNAME: hostname,
			GUEST_USERNAME: username,
			HOSTS_CONTENT: [
				'127.0.0.1\tlocalhost localhost.localdomain',
				`127.0.1.1\t${hostname}`,
				'::1\t\tlocalhost localhost.localdomain',
				'',
			].join('\n'),
			WORLD_CA_CERT: caCertPem ?? '',
		},
	});
	if (!res.ok) throw Error('Could not re-initialize guest runtime on resume');
}
