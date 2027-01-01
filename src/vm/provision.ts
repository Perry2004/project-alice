import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
	chmodSync,
	constants,
	copyFileSync,
	existsSync,
	lstatSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	statSync,
} from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import type { VMOptions } from '@earendil-works/gondolin';
import { writeFileAtomic } from '../locks.ts';
import { createLogger } from '../logger.ts';

const log = createLogger('vm:provision');

const setup = readFileSync(
	new URL('./scripts/provision.sh', import.meta.url),
	'utf8',
);
const revision = createHash('sha256').update(setup).digest('hex');
const MAX_BACKING_CHAIN_DEPTH = 4;

export function isValidCachedImage(filePath: string): boolean {
	if (!existsSync(filePath)) return false;
	try {
		const st = lstatSync(filePath);
		if (!st.isFile() || st.isSymbolicLink() || st.size <= 0) return false;
		ensureReadOnly(filePath);
		return true;
	} catch {
		return false;
	}
}

function ensureReadOnly(filePath: string): void {
	try {
		chmodSync(filePath, 0o444);
	} catch {
		// Best-effort: ignore when filesystem or ownership rejects chmod.
	}
}

function resolveCachedBaseImage(
	root: string,
	buildId: string,
	rev: string,
): string | null {
	const prefix = `${buildId}-${rev}-`;
	const pointerPath = resolve(root, `${buildId}-${rev}.current`);
	if (!existsSync(pointerPath)) return null;
	try {
		const entry = readFileSync(pointerPath, 'utf8').trim();
		if (
			!entry.startsWith(prefix) ||
			!entry.endsWith('.ext4') ||
			entry.includes('/') ||
			entry.includes('\\') ||
			entry.includes('..')
		) {
			return null;
		}
		const candidate = resolve(root, entry);
		const st = lstatSync(candidate);
		if (!st.isFile() || st.isSymbolicLink()) return null;
		ensureReadOnly(candidate);
		return candidate;
	} catch {
		return null;
	}
}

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
	const existing = resolveCachedBaseImage(root, buildId, revision);
	if (existing) return existing;

	const genId = randomUUID().slice(0, 8);
	const cacheName = `${buildId}-${revision}-${genId}.ext4`;
	const cache = resolve(root, cacheName);
	const pointerPath = resolve(root, `${buildId}-${revision}.current`);
	const stagingDisk = resolve(root, `.provision-${process.pid}-${genId}.ext4`);
	const accelLabel = (sandbox.accel ?? 'qemu').toUpperCase();
	log.info(
		{ cache, accel: sandbox.accel, arch: process.arch },
		`Preparing Alpine and Pi with packaged QEMU/${accelLabel} (${process.arch})`,
	);
	try {
		cloneDiskFile(resolve(assetDir, 'rootfs.ext4'), stagingDisk);
		execFileSync(imageTool, ['resize', '-f', 'raw', stagingDisk, '3G']);
		const { VM } = await import('@earendil-works/gondolin');
		const installer = await VM.create({
			sandbox: {
				...sandbox,
				rootDiskPath: stagingDisk,
				rootDiskFormat: 'raw',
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
		chmodSync(stagingDisk, 0o444);
		renameSync(stagingDisk, cache);
		try {
			writeFileAtomic(pointerPath, `${cacheName}\n`);
		} catch (error) {
			rmSync(cache, { force: true });
			throw error;
		}
		return cache;
	} catch (error) {
		rmSync(stagingDisk, { force: true });
		throw error;
	}
}

function cloneDiskFile(src: string, dst: string): void {
	const tempDst = resolve(
		dirname(dst),
		`.clone-${process.pid}-${randomUUID().slice(0, 8)}.tmp`,
	);
	try {
		if (process.platform === 'darwin') {
			try {
				// Node v24 copyFileSync(COPYFILE_FICLONE) falls back to a full copy on
				// macOS because COPYFILE_FICLONE_FORCE returns ENOSYS, materializing
				// sparse holes. `cp -c` invokes APFS clonefile(2) directly.
				execFileSync('cp', ['-c', '--', src, tempDst], { stdio: 'ignore' });
			} catch (error) {
				rmSync(tempDst, { force: true });
				log.warn(
					{ src, dst, err: error },
					'APFS clonefile failed; falling back to copyFileSync',
				);
				copyFileSync(src, tempDst, constants.COPYFILE_FICLONE);
			}
		} else if (process.platform === 'linux') {
			try {
				execFileSync(
					'cp',
					['--reflink=auto', '--sparse=always', '--', src, tempDst],
					{ stdio: 'ignore' },
				);
			} catch {
				rmSync(tempDst, { force: true });
				copyFileSync(src, tempDst, constants.COPYFILE_FICLONE);
			}
		} else {
			copyFileSync(src, tempDst, constants.COPYFILE_FICLONE);
		}
		chmodSync(tempDst, 0o644);
		renameSync(tempDst, dst);
	} catch (error) {
		rmSync(tempDst, { force: true });
		throw error;
	}
}

export function createRunDiskOverlay(
	baseImagePath: string,
	destPath: string,
	imageTool: string,
	backingFormat: 'raw' | 'qcow2' = 'raw',
): void {
	const destDir = realpathSync(dirname(destPath));
	const canonicalBase = realpathSync(baseImagePath);
	const rel = relative(destDir, canonicalBase);
	const backingRef = rel && !isAbsolute(rel) ? rel : canonicalBase;
	const tempDst = resolve(
		destDir,
		`.overlay-${process.pid}-${randomUUID().slice(0, 8)}.qcow2`,
	);
	try {
		execFileSync(
			imageTool,
			['create', '-f', 'qcow2', '-b', backingRef, '-F', backingFormat, tempDst],
			{ stdio: 'pipe' },
		);
		renameSync(tempDst, destPath);
	} catch (error) {
		rmSync(tempDst, { force: true });
		throw error;
	}
}

export function verifyQcow2BackingFile(
	diskPath: string,
	imageTool: string,
): void {
	let currentPath = diskPath;
	let expectedVirtualSize = 0;

	for (let depth = 0; depth < MAX_BACKING_CHAIN_DEPTH; depth++) {
		let parsed: {
			format?: unknown;
			'virtual-size'?: unknown;
			'backing-filename'?: unknown;
			'backing-filename-format'?: unknown;
		};
		try {
			const raw = execFileSync(
				imageTool,
				['info', '-f', 'qcow2', '--output=json', currentPath],
				{
					encoding: 'utf8',
					stdio: ['ignore', 'pipe', 'pipe'],
				},
			);
			parsed = JSON.parse(raw) as typeof parsed;
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			throw Error(
				`Saved VM disk at ${currentPath} is not a valid qcow2 image (${message}).`,
			);
		}
		if (parsed.format !== 'qcow2') {
			throw Error(
				`Saved VM disk at ${currentPath} has unexpected format "${String(parsed.format)}" (expected qcow2).`,
			);
		}
		const virtualSize =
			typeof parsed['virtual-size'] === 'number' ? parsed['virtual-size'] : 0;
		if (expectedVirtualSize > 0 && virtualSize < expectedVirtualSize) {
			throw Error(
				`Saved VM disk at ${diskPath} cannot be resumed because its backing layer at ${currentPath} is truncated.`,
			);
		}
		if (expectedVirtualSize === 0) {
			expectedVirtualSize = virtualSize;
		}
		const backingFilename = parsed['backing-filename'];
		if (typeof backingFilename !== 'string' || backingFilename.length === 0) {
			throw Error(
				`Saved VM disk at ${currentPath} is missing its backing image reference and cannot be resumed.`,
			);
		}
		const backingFormat = parsed['backing-filename-format'];
		if (backingFormat !== 'raw' && backingFormat !== 'qcow2') {
			throw Error(
				`Saved VM disk at ${currentPath} has unsupported backing format "${String(backingFormat)}" (expected raw or qcow2).`,
			);
		}
		const canonicalDiskDir = realpathSync(dirname(currentPath));
		const resolvedBacking = resolve(canonicalDiskDir, backingFilename);
		let backingStat: ReturnType<typeof statSync>;
		try {
			backingStat = statSync(resolvedBacking);
		} catch {
			throw Error(
				`Saved VM disk at ${diskPath} cannot be resumed because its backing image is missing (${resolvedBacking}).`,
			);
		}
		if (!backingStat.isFile() || backingStat.size <= 0) {
			throw Error(
				`Saved VM disk at ${diskPath} cannot be resumed because its backing image at ${resolvedBacking} is invalid or empty.`,
			);
		}
		if (backingFormat === 'raw') {
			if (expectedVirtualSize > 0 && backingStat.size < expectedVirtualSize) {
				throw Error(
					`Saved VM disk at ${diskPath} cannot be resumed because its base image at ${resolvedBacking} is invalid or truncated.`,
				);
			}
			return;
		}
		currentPath = resolvedBacking;
	}
	throw Error(
		`Saved VM disk at ${diskPath} exceeds maximum backing chain depth (${MAX_BACKING_CHAIN_DEPTH}).`,
	);
}
