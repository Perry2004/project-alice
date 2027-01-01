import { resolve } from 'node:path';
import type { StartConfig } from '../config.ts';
import { generateGatewayApiKey } from '../gateway/auth.ts';
import { createWorldDns } from '../gateway/dns.ts';
import { gateway } from '../gateway/index.ts';
import { proxy } from '../gateway/inference.ts';
import { createWorldTls } from '../gateway/tls.ts';
import { collectRoleApiKeys } from '../llm/provider.ts';
import { createWorld, type WorldActivityEvent } from '../world/index.ts';
import {
	LIVE_TIME_JUMP_MIN_LEAD_MS,
	resolveTimeJumpTarget,
	type TimeJumpSpec,
} from '../world/runtime/time.ts';
import type { TimeJumpRecord, WorldBundle } from '../world/schema.ts';
import { boot } from './index.ts';
import {
	guestEras,
	normalizeGuest,
	normalizeGuestOnResume,
} from './normalize.ts';

export async function bootWorldSession(options: {
	config: StartConfig;
	bundle: WorldBundle;
	bundlePath: string;
	runId: string;
	runsDir?: string;
	hvfDir?: string;
	diskPath?: string;
	worldStatePath?: string;
	resume?: boolean;
	mergeNewSeeds?: boolean;
	initialClockMs?: number;
	resumeTimeJump?: { targetMs: number; note?: string };
	isCancelled?: () => boolean;
	onVmCreated?: (close: (opts?: { sync?: boolean }) => Promise<void>) => void;
	onActivity?: (event: WorldActivityEvent) => void;
	onPauseChange?: (paused: boolean) => void;
}) {
	const { config, bundle, bundlePath, runId } = options;
	const resume = Boolean(options.resume);
	const scene = createWorld(
		config,
		bundle,
		bundlePath,
		runId,
		options.runsDir,
		options.onActivity,
		{
			statePath: options.worldStatePath,
			resume,
			mergeNewSeeds: options.mergeNewSeeds,
			initialClockMs: options.initialClockMs,
		},
	);
	const { clock } = scene;
	const appliedTimeJump =
		resume && options.resumeTimeJump
			? scene.advanceTime(
					options.resumeTimeJump.targetMs,
					options.resumeTimeJump.note,
				)
			: undefined;
	const eras = guestEras(clock.seconds);
	const worldTls = await createWorldTls(() => clock.currentMs());
	const worldDns = createWorldDns(scene, config.inferenceUrl, worldTls);
	const gatewayApiKey = generateGatewayApiKey();
	const inferenceHandler = proxy({
		agent: config.agent,
		modelAlias: config.modelAlias,
		inferenceUrl: config.inferenceUrl,
		gatewayApiKey,
		extraSecrets: collectRoleApiKeys({
			agent: config.agent,
			world: config.world,
			decision: config.decision,
		}),
		now: () => scene.now(),
		modelCreated: eras.pkgUpdateSeconds,
	});

	let booted: Awaited<ReturnType<typeof boot>>;
	try {
		booted = await boot(
			gateway(
				scene,
				{
					url: config.inferenceUrl,
					ip: worldDns.inferenceIp,
					handler: inferenceHandler,
				},
				{ gatewayApiKey },
			),
			clock.seconds,
			options.hvfDir ? resolve(options.hvfDir) : undefined,
			{
				diskPath: options.diskPath,
				resume,
				setup: bundle.setup,
				isCancelled: options.isCancelled,
			},
		);
	} catch (error) {
		if (options.isCancelled?.()) return null;
		throw error;
	}
	const { vm, monitor, close } = booted;
	options.onVmCreated?.(close);

	if (options.isCancelled?.()) {
		await close();
		return null;
	}

	try {
		worldDns.attach(vm);
		if (resume) {
			await normalizeGuestOnResume(vm, {
				hostname: config.hostname,
				username: config.username,
				clockSeconds: clock.seconds,
				nameservers: worldDns.nameservers,
				caCertPem: worldTls.caCertPem,
			});
		} else {
			await normalizeGuest(vm, {
				hostname: config.hostname,
				username: config.username,
				clockSeconds: clock.seconds,
				eras,
				nameservers: worldDns.nameservers,
				caCertPem: worldTls.caCertPem,
			});
		}
		monitor.setPauseListener(options.onPauseChange);
		clock.start(monitor);
	} catch (error) {
		await close().catch(() => {});
		throw error;
	}

	async function advanceTime(input: {
		spec: TimeJumpSpec;
		note?: string;
		onBeforeMutate?: () => void;
	}): Promise<TimeJumpRecord> {
		return worldDns.withTlsTransition(vm, async () => {
			const resolved = resolveTimeJumpTarget(input.spec, clock.currentMs(), {
				minLeadMs:
					input.spec.kind === 'absolute' ? LIVE_TIME_JUMP_MIN_LEAD_MS : 0,
			});
			const targetSec = Math.ceil(resolved.toMs / 1000);
			const targetMs = targetSec * 1000;
			const caRenewal = await worldTls.prepareCaRenewal(targetMs);
			let caCheckLine: string | undefined;
			if (caRenewal) {
				caCheckLine = caRenewal.caCertPem
					.split('\n')
					.map((line) => line.trim())
					.find((line) => line.length > 0 && !line.startsWith('-----'));
				if (!caCheckLine) {
					throw Error('Generated CA certificate PEM is malformed');
				}
			}

			input.onBeforeMutate?.();

			if (caRenewal && caCheckLine) {
				const caRes = await vm.exec(
					[
						'/bin/sh',
						'-c',
						'set -eu; bundle=/etc/ssl/certs/ca-certificates.crt; [ -f "$bundle" ] && [ -w "$bundle" ]; ref=$(mktemp); trap \'rc=$?; rm -f "$ref"; exit "$rc"\' EXIT; touch -r "$bundle" "$ref"; printf "\\n%s\\n" "$WORLD_CA_CERT" >> "$bundle"; touch -r "$ref" "$bundle"; grep -Fq "$CA_CERT_CHECK" "$bundle"',
					],
					{
						env: {
							WORLD_CA_CERT: caRenewal.caCertPem,
							CA_CERT_CHECK: caCheckLine,
						},
						signal: AbortSignal.timeout(10_000),
					},
				);
				if (!caRes.ok) {
					throw Error('Could not update guest CA trust store for new clock');
				}
			}
			const dateRes = await vm.exec(
				['/bin/date', '-u', '-s', `@${targetSec}`],
				{ signal: AbortSignal.timeout(10_000) },
			);
			if (!dateRes.ok) {
				throw Error('Could not update guest wall time');
			}
			let finalTargetMs = targetMs;
			const postDateNowMs = clock.currentMs();
			if (postDateNowMs >= finalTargetMs) {
				const resyncSec = Math.ceil((postDateNowMs + 1000) / 1000);
				const resyncRes = await vm.exec(
					['/bin/date', '-u', '-s', `@${resyncSec}`],
					{ signal: AbortSignal.timeout(10_000) },
				);
				if (!resyncRes.ok) {
					throw Error('Could not resync guest wall time after overrun');
				}
				finalTargetMs = resyncSec * 1000;
				if (clock.currentMs() >= finalTargetMs) {
					throw Error('Guest wall time update overran target clock');
				}
			}
			caRenewal?.commit();
			return scene.advanceTime(finalTargetMs, input.note);
		});
	}

	return {
		scene,
		vm,
		monitor,
		close,
		advanceTime,
		appliedTimeJump,
		gatewayApiKey,
	};
}
