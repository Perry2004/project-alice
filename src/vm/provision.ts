import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
	constants,
	copyFileSync,
	existsSync,
	readFileSync,
	renameSync,
	rmSync,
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

export async function ensureProvisionedBaseImage(
	sandbox: NonNullable<VMOptions['sandbox']> & {
		imagePath: string;
		rootDiskPath: string;
	},
	root: string,
	buildId: string,
	imageTool: string,
): Promise<string> {
	const { imagePath: assetDir } = sandbox;
	const cache = resolve(root, `${buildId}-${revision}.ext4`);
	if (existsSync(cache)) return cache;

	const stagingDisk = resolve(
		root,
		`.provision-${process.pid}-${randomUUID().slice(0, 8)}.ext4`,
	);
	log.info({ cache }, 'Preparing Alpine and Pi with packaged QEMU/HVF');
	try {
		copyFileSync(
			resolve(assetDir, 'rootfs.ext4'),
			stagingDisk,
			constants.COPYFILE_FICLONE,
		);
		execFileSync(imageTool, ['resize', '-f', 'raw', stagingDisk, '3G']);
		const { VM } = await import('@earendil-works/gondolin');
		const installer = await VM.create({
			sandbox: {
				...sandbox,
				rootDiskPath: stagingDisk,
				qemuIdlePauseMs: 0,
			},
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
		renameSync(stagingDisk, cache);
		return cache;
	} catch (error) {
		rmSync(stagingDisk, { force: true });
		throw error;
	}
}

export function cloneBaseImage(cachePath: string, diskPath: string): void {
	copyFileSync(cachePath, diskPath, constants.COPYFILE_FICLONE);
}
