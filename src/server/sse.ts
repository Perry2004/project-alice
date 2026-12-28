import type { Context } from 'hono';
import { streamSSE } from 'hono/streaming';

export function streamJobEvents<T extends { type: string }>(
	c: Context,
	subscribe: (listener: (ev: T) => void) => (() => void) | null,
	terminalType: T['type'],
	inactivePayload: Record<string, unknown>,
) {
	return streamSSE(c, async (stream) => {
		let done = false;
		let resolveDone: (() => void) | null = null;
		let writeChain: Promise<void> = Promise.resolve();
		const waitDone = new Promise<void>((r) => {
			resolveDone = r;
		});

		const enqueueWrite = (event: string, data: string) => {
			writeChain = writeChain
				.then(() => stream.writeSSE({ event, data }))
				.catch(() => {});
		};

		const unsubscribe = subscribe((ev) => {
			if (done) return;
			enqueueWrite(ev.type, JSON.stringify(ev));
			if (ev.type === terminalType) {
				done = true;
				resolveDone?.();
			}
		});

		if (!unsubscribe) {
			await stream.writeSSE({
				event: terminalType,
				data: JSON.stringify(inactivePayload),
			});
			return;
		}

		const ping = setInterval(() => {
			if (!done) enqueueWrite('ping', '{}');
		}, 15_000);

		stream.onAbort(() => {
			done = true;
			clearInterval(ping);
			unsubscribe();
			resolveDone?.();
		});

		await waitDone;
		clearInterval(ping);
		unsubscribe();
		await writeChain;
	});
}
