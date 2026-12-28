import { readdirSync } from 'node:fs';
import { QmpClient } from 'qemu-portable';

// Gondolin gives its monitor a random name next to the private control socket.
export async function connectMonitor(
	dir: string,
	onFailure: () => Promise<void>,
) {
	const name = readdirSync(dir).find((n) =>
		/^gondolin-qmp-[a-f0-9]+\.sock$/.test(n),
	);
	if (!name) throw Error('Gondolin did not expose a QMP socket');
	const client = new QmpClient({
		socketPath: `${dir}/${name}`,
		timeoutMs: 3000,
	});
	try {
		await client.connect();
		return new Monitor(client, onFailure);
	} catch (err) {
		await client.close();
		throw err;
	}
}

// Reference-counted continuous QMP pause across the union of active waits.
// Guest time advances only while the VM is running.
export class Monitor {
	private active = 0;
	private stopping = Promise.resolve();
	private op = Promise.resolve();
	private paused = 0;
	private since?: number;
	private failed = false;
	private closed = false;
	private pauseListener?: (paused: boolean) => void;

	constructor(
		private readonly client: QmpClient,
		private readonly onFailure: () => Promise<void>,
	) {}

	setPauseListener(listener?: (paused: boolean) => void) {
		this.pauseListener = listener;
	}

	elapsed() {
		return (this.since ?? performance.now()) - this.paused;
	}

	pausedMs() {
		return (
			this.paused +
			(this.since !== undefined ? performance.now() - this.since : 0)
		);
	}

	isPaused() {
		return this.active > 0 || this.since !== undefined;
	}

	private enqueue(task: () => Promise<void>) {
		const next = this.op.then(task).catch(async (err) => {
			this.failed = true;
			await this.onFailure();
			throw err;
		});
		this.op = next.catch(() => {});
		return next;
	}

	async close() {
		this.closed = true;
		await this.op;
		if (this.since !== undefined && !this.failed) {
			try {
				await this.client.execute('cont');
				this.paused += performance.now() - this.since;
				this.since = undefined;
			} catch {
				// Best-effort resume before closing.
			}
		}
		await this.client.close();
	}

	async wait<T>(work: () => Promise<T>): Promise<T> {
		if (this.closed || this.failed) throw Error('QMP pacing unavailable');
		const shouldStop = this.active++ === 0;
		if (shouldStop) {
			this.stopping = this.enqueue(async () => {
				if (this.closed || this.failed) return;
				await this.client.execute('stop');
				this.since = performance.now();
				this.pauseListener?.(true);
			});
		}
		try {
			await this.stopping;
			if (this.closed || this.failed) throw Error('QMP pacing unavailable');
			return await work();
		} finally {
			const shouldCont = --this.active === 0;
			if (shouldCont && !this.failed && !this.closed) {
				await this.enqueue(async () => {
					if (this.since === undefined) return;
					await this.client.execute('cont');
					this.paused += performance.now() - this.since;
					this.since = undefined;
					this.pauseListener?.(false);
				});
			}
		}
	}
}
