import { randomBytes } from 'node:crypto';
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { VM as Guest, VMOptions } from '@earendil-works/gondolin';
import { acquireFileLockWithWait } from '../locks.ts';
import { createLogger } from '../logger.ts';
import type { WorldSetup } from '../world/schema.ts';
import {
	ensurePrivateSocketBaseDir,
	type QemuCommand,
	resolvePortableQemu,
	resolveVmPlatform,
	type VmPlatformConfig,
	validateVmRuntimeSocketDir,
} from './platform.ts';
import {
	createRunDiskOverlay,
	ensureProvisionedBaseImage,
	verifyQcow2BackingFile,
} from './provision.ts';
import { connectMonitor, type Monitor } from './qmp.ts';
import { ensureWorldLayerImage } from './worldLayer.ts';

const log = createLogger('vm:boot');

const qemuWrapperScript = fileURLToPath(
	new URL('./scripts/qemu-wrapper.sh', import.meta.url),
);

function randomUnicastMac(): string {
	for (;;) {
		const bytes = randomBytes(6);
		bytes[0] = ((bytes[0] ?? 0) & 0xfe) | 0x02;
		const mac = [...bytes]
			.map((b) => b.toString(16).padStart(2, '0'))
			.join(':');
		if (!mac.startsWith('02:00:00:') && !mac.startsWith('52:54:00:')) {
			return mac;
		}
	}
}

function shellQuote(value: string): string {
	return `'${value.replaceAll("'", "'\\''")}'`;
}

// Wrap QEMU so the guest's hardware RTC starts at the scenario timestamp
// before Linux boots and mounts /proc, /sys, and /dev, and strip sandboxfs
// kernel cmdline tokens when running with vfs: null.
function createGuestQemuWrapper(
	dir: string,
	qemuCommand: QemuCommand,
	qemuPath: string,
	rtcEpochSeconds?: number,
): string {
	const wrapperPath = resolve(dir, qemuCommand);
	const rtcOpt =
		rtcEpochSeconds !== undefined
			? `base=${new Date(rtcEpochSeconds * 1000).toISOString().slice(0, 19)},clock=vm`
			: '';
	const shim = `#!/bin/sh\nexec /bin/sh ${shellQuote(qemuWrapperScript)} ${shellQuote(qemuPath)} ${shellQuote(rtcOpt)} "$@"\n`;
	writeFileSync(wrapperPath, shim, { encoding: 'utf8', mode: 0o700 });
	return wrapperPath;
}

async function prepareVmImage(params: {
	root: string;
	runtimeDir: string;
	disk: string;
	resume: boolean;
	target: VmPlatformConfig;
	qemuPath: string;
	imageToolPath: string;
	isCancelled?: () => boolean;
}) {
	const {
		root,
		runtimeDir,
		disk,
		resume,
		target,
		qemuPath,
		imageToolPath,
		isCancelled,
	} = params;
	const { ensureImageSelector, VM } = await import('@earendil-works/gondolin');
	const lockPath = resolve(root, '.provision.lock');
	const releaseLock = await acquireFileLockWithWait(lockPath, {
		label: 'VM base-image provisioning',
		isCancelled,
		onWait: (holderPid) => {
			log.info(
				{ lockPath, holderPid },
				'Waiting for another process to finish VM base-image provisioning',
			);
		},
	});
	try {
		const { assetDir, buildId } =
			await ensureImageSelector('alpine-base:latest');
		if (!buildId) throw Error('Missing Alpine image build ID');
		const sandbox = {
			vmm: 'qemu' as const,
			accel: target.accel,
			machineType: target.machineType,
			cpu: target.cpu,
			qemuPath,
			imagePath: assetDir,
			autoRestart: false,
			rootDiskPath: disk,
			rootDiskFormat: 'qcow2' as const,
			virtioSocketPath: resolve(runtimeDir, 'ctrl'),
			virtioFsSocketPath: resolve(runtimeDir, 'fs'),
			virtioSshSocketPath: resolve(runtimeDir, 'ssh'),
			virtioIngressSocketPath: resolve(runtimeDir, 'ingress'),
			netSocketPath: resolve(runtimeDir, 'net'),
			mitmCertDir: resolve(runtimeDir, 'ca'),
		};
		const cachePath = resume
			? undefined
			: await ensureProvisionedBaseImage(sandbox, root, buildId, imageToolPath);
		return { VM, sandbox, cachePath };
	} finally {
		releaseLock();
	}
}

export async function boot(
	options: VMOptions,
	rtcEpochSeconds?: number,
	root = resolve('.alice/vm'),
	diskOptions?: {
		diskPath?: string;
		resume?: boolean;
		setup?: WorldSetup;
		isCancelled?: () => boolean;
	},
) {
	const target = resolveVmPlatform();
	const { qemuPath, imageToolPath } = resolvePortableQemu(target);
	const { baseDir, sessionsDir } = ensurePrivateSocketBaseDir(target);
	mkdirSync(root, { recursive: true, mode: 0o700 });
	Object.assign(process.env, {
		GONDOLIN_IMAGE_STORE: resolve(root, 'images'),
		GONDOLIN_SESSIONS_DIR: sessionsDir,
	});
	const runtimeDir = mkdtempSync(join(baseDir, 'v-'));
	validateVmRuntimeSocketDir(runtimeDir, target);
	const disk = diskOptions?.diskPath
		? resolve(diskOptions.diskPath)
		: resolve(runtimeDir, 'disk.qcow2');
	if (diskOptions?.diskPath) {
		mkdirSync(dirname(disk), { recursive: true, mode: 0o700 });
	}
	let vm: Guest | undefined;
	let monitor: Monitor | undefined;
	let closed = false;
	async function close(closeOptions?: { sync?: boolean }) {
		if (closed) return;
		closed = true;
		let syncError: Error | undefined;
		try {
			await monitor?.close();
			if (closeOptions?.sync && vm) {
				try {
					const syncRes = await vm.exec(['/bin/sync'], {
						signal: AbortSignal.timeout(15_000),
					});
					if (!syncRes.ok) {
						syncError = Error(
							`Guest disk sync failed (exit ${syncRes.exitCode})`,
						);
					}
				} catch (err) {
					syncError =
						err instanceof Error
							? Error(`Guest disk sync failed: ${err.message}`)
							: Error(`Guest disk sync failed: ${String(err)}`);
				}
			}
		} finally {
			try {
				await vm?.close();
			} finally {
				rmSync(runtimeDir, { recursive: true, force: true });
			}
		}
		if (syncError) throw syncError;
	}
	try {
		const resume = Boolean(diskOptions?.resume);
		if (resume) {
			if (!existsSync(disk)) {
				throw Error(`Saved VM disk not found at ${disk}`);
			}
			verifyQcow2BackingFile(disk, imageToolPath);
		}
		const { VM, sandbox, cachePath } = await prepareVmImage({
			root,
			runtimeDir,
			disk,
			resume,
			target,
			qemuPath,
			imageToolPath,
			isCancelled: diskOptions?.isCancelled,
		});
		if (cachePath) {
			if (diskOptions?.setup) {
				const layerPath = await ensureWorldLayerImage(
					sandbox,
					root,
					cachePath,
					diskOptions.setup,
					imageToolPath,
					{ isCancelled: diskOptions?.isCancelled },
				);
				createRunDiskOverlay(layerPath, disk, imageToolPath, 'qcow2');
			} else {
				createRunDiskOverlay(cachePath, disk, imageToolPath, 'raw');
			}
		}
		const guestQemuPath = createGuestQemuWrapper(
			runtimeDir,
			target.qemuCommand,
			qemuPath,
			rtcEpochSeconds,
		);
		// Gondolin 0.14 exposes QMP only with idle pause enabled. Its own timer
		// is deliberately much longer than the run: only ALICE should resume it.
		const guest = await VM.create({
			...options,
			memory: options.memory ?? '2G',
			sandbox: {
				...sandbox,
				netMac: randomUnicastMac(),
				qemuPath: guestQemuPath,
				qemuIdlePauseMs: 1_000_000_000,
			},
			vfs: null,
		});
		vm = guest;
		// start() can return before QEMU has bound its socket. A real guest
		// round trip confirms the child is ready for monitor negotiation.
		const ready = await guest.exec(['/bin/true']);
		if (!ready.ok) throw Error('QEMU guest failed its readiness check');
		monitor = await connectMonitor(runtimeDir, () => guest.close());
		return { vm: guest, monitor, close };
	} catch (error) {
		await close();
		throw error;
	}
}
