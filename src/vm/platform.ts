import { execFileSync } from 'node:child_process';
import {
	accessSync,
	chmodSync,
	constants,
	lstatSync,
	mkdirSync,
	readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveQemuBinary } from 'qemu-portable';

export type VmPlatformId =
	'darwin-arm64' | 'darwin-x64' | 'linux-x64' | 'linux-arm64';

export type VmAccel = 'hvf' | 'kvm';
export type QemuCommand = 'qemu-system-aarch64' | 'qemu-system-x86_64';

export interface VmPlatformConfig {
	id: VmPlatformId;
	platform: 'darwin' | 'linux';
	arch: 'arm64' | 'x64';
	qemuCommand: QemuCommand;
	accel: VmAccel;
	machineType: 'virt' | 'q35';
	cpu: 'host' | 'host,-kvmclock';
	maxUnixSocketPathBytes: number;
}

export interface ResolveVmPlatformDeps {
	platform?: NodeJS.Platform;
	arch?: NodeJS.Architecture;
	execFileSync?: typeof execFileSync;
	accessSync?: typeof accessSync;
	readFileSync?: typeof readFileSync;
}

export interface ResolveSocketBaseDirDeps {
	tmpdir?: () => string;
	getuid?: () => number;
}

// Gondolin creates `<sessionsDir>/<36-char-UUID>.sock` (42 bytes suffix)
// and `<runtimeDir>/gondolin-qmp-<8-hex>.sock` (27 bytes suffix).
const SESSION_SOCKET_SUFFIX_BYTES = 42;
const QMP_SOCKET_SUFFIX_BYTES = 27;
const SOCKET_HEADROOM_BYTES = 16;

function isRosetta2(execSync: typeof execFileSync): boolean {
	try {
		const output = execSync('sysctl', ['-n', 'hw.optional.arm64'], {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore'],
		});
		return output.trim() === '1';
	} catch {
		return false;
	}
}

function isWsl2(readSync: typeof readFileSync): boolean {
	for (const procPath of ['/proc/version', '/proc/sys/kernel/osrelease']) {
		try {
			const content = readSync(procPath, 'utf8');
			if (/microsoft/i.test(content)) return true;
		} catch {
			// Ignore missing procfs entries.
		}
	}
	return false;
}

function assertKvmAvailable(
	accessFn: typeof accessSync,
	readSync: typeof readFileSync,
): void {
	try {
		accessFn('/dev/kvm', constants.R_OK | constants.W_OK);
	} catch (error) {
		const code = (error as NodeJS.ErrnoException | undefined)?.code;
		if (code === 'EACCES' || code === 'EPERM') {
			throw Error(
				'Permission denied accessing /dev/kvm. ALICE requires KVM hardware virtualization. Grant your user access with `sudo usermod -aG kvm "$USER"`, then log out and back in (or run `newgrp kvm`).',
			);
		}
		if (code === 'ENOENT' || code === 'ENODEV' || code === 'ENXIO') {
			if (isWsl2(readSync)) {
				throw Error(
					'KVM (/dev/kvm) is not available in WSL2. ALICE requires KVM hardware virtualization and does not fall back to software emulation (TCG). Enable nested virtualization by adding `nestedVirtualization=true` under `[wsl2]` in `%UserProfile%\\.wslconfig`, then run `wsl --shutdown` and reopen WSL2.',
				);
			}
			throw Error(
				'KVM (/dev/kvm) is not available. ALICE requires KVM hardware virtualization and does not fall back to software emulation (TCG). Enable Intel VT-x / AMD-V / ARM virtualization in BIOS/UEFI or your host hypervisor and ensure the `kvm` kernel module is loaded.',
			);
		}
		throw Error(
			`KVM (/dev/kvm) is not accessible (${code ?? String(error)}). ALICE requires KVM hardware virtualization and does not fall back to software emulation (TCG).`,
		);
	}
}

export function resolveVmPlatform(
	deps: ResolveVmPlatformDeps = {},
): VmPlatformConfig {
	const platform = deps.platform ?? process.platform;
	const arch = deps.arch ?? process.arch;
	const execSync = deps.execFileSync ?? execFileSync;
	const accessFn = deps.accessSync ?? accessSync;
	const readSync = deps.readFileSync ?? readFileSync;

	if (platform === 'win32') {
		throw Error(
			'Native Windows is not supported yet. Run Project ALICE inside WSL2 (Linux) with KVM / nested virtualization enabled.',
		);
	}

	if (platform === 'darwin') {
		if (arch === 'arm64') {
			return {
				id: 'darwin-arm64',
				platform: 'darwin',
				arch: 'arm64',
				qemuCommand: 'qemu-system-aarch64',
				accel: 'hvf',
				machineType: 'virt',
				cpu: 'host',
				maxUnixSocketPathBytes: 104,
			};
		}
		if (arch === 'x64') {
			if (isRosetta2(execSync)) {
				throw Error(
					'ALICE is running under x64 Node via Rosetta 2 on Apple Silicon. Switch to native arm64 Node.js and reinstall dependencies (`pnpm install`).',
				);
			}
			return {
				id: 'darwin-x64',
				platform: 'darwin',
				arch: 'x64',
				qemuCommand: 'qemu-system-x86_64',
				accel: 'hvf',
				machineType: 'q35',
				cpu: 'host',
				maxUnixSocketPathBytes: 104,
			};
		}
	}

	if (platform === 'linux' && (arch === 'x64' || arch === 'arm64')) {
		assertKvmAvailable(accessFn, readSync);
		if (arch === 'x64') {
			return {
				id: 'linux-x64',
				platform: 'linux',
				arch: 'x64',
				qemuCommand: 'qemu-system-x86_64',
				accel: 'kvm',
				machineType: 'q35',
				cpu: 'host,-kvmclock',
				maxUnixSocketPathBytes: 108,
			};
		}
		return {
			id: 'linux-arm64',
			platform: 'linux',
			arch: 'arm64',
			qemuCommand: 'qemu-system-aarch64',
			accel: 'kvm',
			machineType: 'virt',
			cpu: 'host',
			maxUnixSocketPathBytes: 108,
		};
	}

	throw Error(
		`Unsupported host platform: ${platform}/${arch}. Project ALICE supports darwin/arm64, darwin/x64, linux/x64, linux/arm64, and Windows via WSL2.`,
	);
}

export function resolvePortableQemu(target: VmPlatformConfig): {
	qemuPath: string;
	imageToolPath: string;
} {
	let qemu: ReturnType<typeof resolveQemuBinary>;
	let imageTool: ReturnType<typeof resolveQemuBinary>;
	try {
		qemu = resolveQemuBinary(target.qemuCommand, { preferSystem: false });
		imageTool = resolveQemuBinary('qemu-img', { preferSystem: false });
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		throw Error(
			`Bundled portable QEMU (${target.qemuCommand} / qemu-img) could not be resolved for ${target.id}. Reinstall with optional dependencies (\`pnpm install\`).\n${detail}`,
		);
	}
	if (!qemu.firmwareDir || qemu.packageRoot !== imageTool.packageRoot) {
		throw Error(
			'Incomplete portable QEMU package; reinstall with optional dependencies (`pnpm install`).',
		);
	}
	return { qemuPath: qemu.path, imageToolPath: imageTool.path };
}

function ensurePrivateDir(dir: string, expectedUid?: number): void {
	try {
		mkdirSync(dir, { mode: 0o700 });
	} catch (error) {
		if ((error as NodeJS.ErrnoException | undefined)?.code !== 'EEXIST') {
			throw error;
		}
	}
	let st = lstatSync(dir);
	if (st.isSymbolicLink() || !st.isDirectory()) {
		throw Error(
			`Refusing to use VM socket directory ${dir}: path is not a regular directory.`,
		);
	}
	if (typeof expectedUid === 'number' && st.uid !== expectedUid) {
		throw Error(
			`Refusing to use VM socket directory ${dir}: owned by uid ${st.uid}, expected ${expectedUid}.`,
		);
	}
	if ((st.mode & 0o077) !== 0) {
		chmodSync(dir, 0o700);
		st = lstatSync(dir);
		if ((st.mode & 0o077) !== 0) {
			throw Error(
				`Refusing to use VM socket directory ${dir}: permissions are too broad.`,
			);
		}
	}
}

export function resolvePrivateSocketBasePath(
	target: VmPlatformConfig,
	deps: ResolveSocketBaseDirDeps = {},
): { baseDir: string; sessionsDir: string; uid?: number } {
	const uid = deps.getuid ? deps.getuid() : process.getuid?.();
	const dirName = `alice-${uid ?? 'user'}`;
	const tmpCandidate = join(deps.tmpdir ? deps.tmpdir() : tmpdir(), dirName);
	const tmpSessionsCandidate = join(tmpCandidate, 's');
	const useTmpdir =
		Buffer.byteLength(tmpSessionsCandidate) +
			SESSION_SOCKET_SUFFIX_BYTES +
			SOCKET_HEADROOM_BYTES <
		target.maxUnixSocketPathBytes;
	const baseDir = useTmpdir ? tmpCandidate : join('/tmp', dirName);
	const sessionsDir = join(baseDir, 's');
	return { baseDir, sessionsDir, uid };
}

export function assertUnixSocketBudget(
	dir: string,
	suffixBytes: number,
	target: VmPlatformConfig,
): void {
	if (Buffer.byteLength(dir) + suffixBytes >= target.maxUnixSocketPathBytes) {
		throw Error(
			`VM socket directory "${dir}" exceeds ${target.platform} Unix domain socket path limit (${target.maxUnixSocketPathBytes} bytes).`,
		);
	}
}

export function ensurePrivateSocketBaseDir(
	target: VmPlatformConfig,
	deps: ResolveSocketBaseDirDeps = {},
): { baseDir: string; sessionsDir: string } {
	const { baseDir, sessionsDir, uid } = resolvePrivateSocketBasePath(
		target,
		deps,
	);
	assertUnixSocketBudget(sessionsDir, SESSION_SOCKET_SUFFIX_BYTES, target);
	ensurePrivateDir(baseDir, uid);
	ensurePrivateDir(sessionsDir, uid);
	return { baseDir, sessionsDir };
}

export function validateVmRuntimeSocketDir(
	runtimeDir: string,
	target: VmPlatformConfig,
): void {
	assertUnixSocketBudget(runtimeDir, QMP_SOCKET_SUFFIX_BYTES, target);
}
