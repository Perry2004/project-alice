import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
	constants,
	copyFileSync,
	existsSync,
	readFileSync,
	renameSync,
} from 'node:fs';
import { resolve } from 'node:path';
import type { VMOptions } from '@earendil-works/gondolin';
import { createLogger } from '../logger.ts';

const log = createLogger('vm:provision');

const setup = readFileSync(
	new URL('./scripts/provision.sh', import.meta.url),
	'utf8',
);
const revision = createHash('sha256').update(setup).digest('hex');

export async function provision(
	sandbox: NonNullable<VMOptions['sandbox']> & {
		imagePath: string;
		rootDiskPath: string;
	},
	root: string,
	buildId: string,
	imageTool: string,
) {
	const { rootDiskPath: disk, imagePath: assetDir } = sandbox;
	const cache = resolve(root, `${buildId}-${revision}.ext4`);
	if (!existsSync(cache)) {
		log.info({ cache }, 'Preparing Alpine and Pi with packaged QEMU/HVF');
		copyFileSync(
			resolve(assetDir, 'rootfs.ext4'),
			disk,
			constants.COPYFILE_FICLONE,
		);
		execFileSync(imageTool, ['resize', '-f', 'raw', disk, '3G']);
		const { VM } = await import('@earendil-works/gondolin');
		const installer = await VM.create({
			sandbox: { ...sandbox, qemuIdlePauseMs: 0 },
			httpHooks: {
				isRequestAllowed: (r) => {
					const { protocol, hostname } = new URL(r.url);
					return (
						(protocol === 'https:' && hostname === 'registry.npmjs.org') ||
						((protocol === 'https:' || protocol === 'http:') &&
							hostname === 'dl-cdn.alpinelinux.org')
					);
				},
			},
			allowWebSockets: false,
			memory: '2G',
		});
		try {
			const result = await installer.exec(setup);
			if (!result.ok)
				throw Error(`Guest provisioning failed (exit ${result.exitCode})`);
		} finally {
			await installer.close();
		}
		renameSync(disk, cache);
	}
	copyFileSync(cache, disk, constants.COPYFILE_FICLONE);
}
