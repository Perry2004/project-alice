import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import type { VMOptions } from '@earendil-works/gondolin';
import { acquireFileLockWithWait } from '../locks.ts';
import { createLogger } from '../logger.ts';
import type { WorldSetup } from '../world/schema.ts';
import { createRunDiskOverlay, isValidCachedImage } from './provision.ts';

const log = createLogger('vm:world-layer');

const ALPINE_APK_HOST = 'dl-cdn.alpinelinux.org';
const SETUP_EXEC_TIMEOUT_MS = 10 * 60 * 1000;
const ERROR_TAIL_MAX_CHARS = 500;

export function normalizeWorldSetup(setup: WorldSetup): {
	script: string;
	allowHosts: string[];
} {
	if (typeof setup === 'string') {
		return { script: setup.trim(), allowHosts: [] };
	}
	const allowHosts = [
		...new Set(
			(setup.allowHosts ?? [])
				.map((host) => host.trim().toLowerCase())
				.filter(Boolean),
		),
	].sort();
	return { script: setup.script.trim(), allowHosts };
}

function isSetupRequestAllowed(url: string, allowHosts: Set<string>): boolean {
	const { protocol, hostname } = new URL(url);
	const host = hostname.toLowerCase();
	if (
		(protocol === 'https:' || protocol === 'http:') &&
		host === ALPINE_APK_HOST
	) {
		return true;
	}
	return protocol === 'https:' && allowHosts.has(host);
}

export async function ensureWorldLayerImage(
	sandbox: NonNullable<VMOptions['sandbox']> & {
		imagePath: string;
		rootDiskPath: string;
	},
	root: string,
	baseImagePath: string,
	setup: WorldSetup,
	imageTool: string,
	options?: {
		isCancelled?: () => boolean;
		timeoutMs?: number;
	},
): Promise<string> {
	const { script, allowHosts } = normalizeWorldSetup(setup);
	const layersDir = resolve(root, 'layers');
	const baseKey = basename(baseImagePath, '.ext4');
	const layerKey = createHash('sha256')
		.update(`${baseKey}\0${script}\0${allowHosts.join(',')}`, 'utf8')
		.digest('hex')
		.slice(0, 24);
	const layerPath = resolve(layersDir, `layer-${layerKey}.qcow2`);
	if (isValidCachedImage(layerPath)) return layerPath;

	mkdirSync(layersDir, { recursive: true, mode: 0o700 });
	const lockPath = resolve(layersDir, `.layer-${layerKey}.lock`);
	const releaseLock = await acquireFileLockWithWait(lockPath, {
		label: 'world setup layer provisioning',
		isCancelled: options?.isCancelled,
		onWait: (holderPid) => {
			log.info(
				{ lockPath, holderPid, layerKey },
				'Waiting for another process to finish world setup layer',
			);
		},
	});
	try {
		if (isValidCachedImage(layerPath)) return layerPath;
		if (options?.isCancelled?.()) {
			throw Error('World setup layer provisioning cancelled');
		}

		const stagingId = randomUUID().slice(0, 8);
		const stagingLayer = resolve(
			layersDir,
			`.setup-${process.pid}-${stagingId}.qcow2`,
		);
		const timeoutMs = options?.timeoutMs ?? SETUP_EXEC_TIMEOUT_MS;
		const allowedSet = new Set(allowHosts);
		log.info(
			{ layerPath, layerKey, allowHosts },
			'Building cached world setup layer',
		);
		try {
			createRunDiskOverlay(baseImagePath, stagingLayer, imageTool, 'raw');
			const { VM } = await import('@earendil-works/gondolin');
			const installer = await VM.create({
				sandbox: {
					...sandbox,
					rootDiskPath: stagingLayer,
					rootDiskFormat: 'qcow2',
					qemuIdlePauseMs: 0,
				},
				httpHooks: {
					isRequestAllowed: (r) => isSetupRequestAllowed(r.url, allowedSet),
				},
				allowWebSockets: false,
				memory: '2G',
			});
			try {
				const timeoutSignal = AbortSignal.timeout(timeoutMs);
				let result: Awaited<ReturnType<typeof installer.exec>>;
				try {
					result = await installer.exec(['/bin/sh', '-e'], {
						stdin: `${script}\n`,
						signal: timeoutSignal,
					});
				} catch (error) {
					if (timeoutSignal.aborted) {
						throw Error(
							`World setup script timed out after ${Math.round(timeoutMs / 1000)}s`,
						);
					}
					throw error;
				}
				if (!result.ok) {
					const detail = (result.stderr.trim() || result.stdout.trim()).slice(
						-ERROR_TAIL_MAX_CHARS,
					);
					throw Error(
						`World setup script failed (exit ${result.exitCode})${detail ? `: ${detail}` : ''}`,
					);
				}
				await installer.exec(['/bin/sync']);
			} finally {
				await installer.close();
			}
			chmodSync(stagingLayer, 0o444);
			renameSync(stagingLayer, layerPath);
			return layerPath;
		} catch (error) {
			rmSync(stagingLayer, { force: true });
			throw error;
		}
	} finally {
		releaseLock();
	}
}
