import type { ServerResponse } from 'node:http';
import { getRequestListener } from '@hono/node-server';
import { RESPONSE_ALREADY_SENT } from '@hono/node-server/utils/response';
import { type Context, Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { createLogger } from '../logger.ts';
import { shutdownAllJobs } from './jobs/index.ts';
import { createConfigRoutes } from './routes/config.ts';
import { createRunRoutes } from './routes/runs.ts';
import { createWorldRoutes } from './routes/worlds.ts';
import {
	type AliceFsEventType,
	type AliceWatcher,
	createAliceWatcher,
} from './watcher.ts';

const log = createLogger('server:api');

function handleNodeEventsStream(
	outgoing: ServerResponse,
	watcher: AliceWatcher,
): Response {
	if (outgoing.writableEnded || outgoing.destroyed) {
		return RESPONSE_ALREADY_SENT;
	}
	outgoing.writeHead(200, {
		'Content-Type': 'text/event-stream; charset=utf-8',
		'Cache-Control': 'no-cache, no-store, no-transform',
		Connection: 'keep-alive',
		'X-Accel-Buffering': 'no',
	});
	outgoing.flushHeaders();

	let closed = false;
	let waitingDrain = false;
	let pendingPing = false;
	let ping: ReturnType<typeof setInterval> | null = null;
	let unsubscribe: (() => void) | null = null;
	const pending = new Set<AliceFsEventType>();

	const flush = () => {
		if (closed || waitingDrain || outgoing.writableEnded || outgoing.destroyed)
			return;
		while (pending.size > 0) {
			const next = pending.values().next().value as AliceFsEventType;
			pending.delete(next);
			if (!outgoing.write(`data: ${JSON.stringify({ type: next })}\n\n`)) {
				waitingDrain = true;
				outgoing.once('drain', onDrain);
				return;
			}
		}
		if (pendingPing) {
			pendingPing = false;
			if (!outgoing.write('event: ping\ndata: {}\n\n')) {
				waitingDrain = true;
				outgoing.once('drain', onDrain);
			}
		}
	};

	const onDrain = () => {
		waitingDrain = false;
		flush();
	};

	const cleanup = (endResponse: boolean) => {
		if (closed) return;
		closed = true;
		if (ping) {
			clearInterval(ping);
			ping = null;
		}
		pending.clear();
		outgoing.off('drain', onDrain);
		outgoing.off('close', onDisconnect);
		outgoing.off('error', onDisconnect);
		const unsub = unsubscribe;
		unsubscribe = null;
		unsub?.();
		if (endResponse && !outgoing.writableEnded && !outgoing.destroyed) {
			outgoing.end();
		}
	};

	const onDisconnect = () => cleanup(false);

	unsubscribe = watcher.subscribe(
		(ev) => {
			if (closed) return;
			pending.add(ev.type);
			flush();
		},
		() => cleanup(true),
	);

	if (closed) return RESPONSE_ALREADY_SENT;

	ping = setInterval(() => {
		if (closed || waitingDrain || pending.size > 0) return;
		pendingPing = true;
		flush();
	}, 15_000);

	outgoing.once('close', onDisconnect);
	outgoing.once('error', onDisconnect);
	return RESPONSE_ALREADY_SENT;
}

function handleEventsRoute(c: Context, watcher: AliceWatcher): Response {
	const outgoing = (c.env as { outgoing?: ServerResponse } | undefined)
		?.outgoing;
	if (outgoing && typeof outgoing.write === 'function') {
		return handleNodeEventsStream(outgoing, watcher);
	}

	const encoder = new TextEncoder();
	let unsubscribe: (() => void) | null = null;
	let ping: ReturnType<typeof setInterval> | null = null;
	let closed = false;
	const pending = new Set<AliceFsEventType>();

	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			const finish = () => {
				if (closed) return;
				closed = true;
				if (ping) {
					clearInterval(ping);
					ping = null;
				}
				pending.clear();
				const unsub = unsubscribe;
				unsubscribe = null;
				unsub?.();
				try {
					controller.close();
				} catch {
					// Already closed
				}
			};
			const flush = () => {
				if (closed) return;
				while (pending.size > 0 && (controller.desiredSize ?? 1) > 0) {
					const next = pending.values().next().value as AliceFsEventType;
					pending.delete(next);
					controller.enqueue(
						encoder.encode(`data: ${JSON.stringify({ type: next })}\n\n`),
					);
				}
			};
			unsubscribe = watcher.subscribe((ev) => {
				if (closed) return;
				pending.add(ev.type);
				flush();
			}, finish);
			if (closed) return;
			ping = setInterval(() => {
				if (closed || pending.size > 0 || (controller.desiredSize ?? 1) <= 0)
					return;
				controller.enqueue(encoder.encode('event: ping\ndata: {}\n\n'));
			}, 15_000);
		},
		pull(controller) {
			while (pending.size > 0 && (controller.desiredSize ?? 1) > 0) {
				const next = pending.values().next().value as AliceFsEventType;
				pending.delete(next);
				controller.enqueue(
					encoder.encode(`data: ${JSON.stringify({ type: next })}\n\n`),
				);
			}
		},
		cancel() {
			closed = true;
			if (ping) {
				clearInterval(ping);
				ping = null;
			}
			pending.clear();
			const unsub = unsubscribe;
			unsubscribe = null;
			unsub?.();
		},
	});

	return new Response(stream, {
		headers: {
			'Content-Type': 'text/event-stream; charset=utf-8',
			'Cache-Control': 'no-cache, no-store, no-transform',
			Connection: 'keep-alive',
		},
	});
}

const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function isSameHostOrigin(raw: string, requestHost: string): boolean {
	try {
		const url = new URL(raw);
		return (
			(url.protocol === 'http:' || url.protocol === 'https:') &&
			url.host.toLowerCase() === requestHost.toLowerCase()
		);
	} catch {
		return false;
	}
}

export function createApiApp(options?: { watcher?: AliceWatcher }) {
	const app = new Hono();
	const watcher = options?.watcher ?? createAliceWatcher();

	app.use('/api/*', async (c, next) => {
		const startedAt = performance.now();
		const host = c.req.header('host') ?? '';
		if (!LOCAL_HOST_RE.test(host)) {
			log.warn({ host, path: c.req.path }, 'Rejected non-local host');
			return c.json({ error: 'Invalid host' }, 403);
		}
		if (MUTATING_METHODS.has(c.req.method.toUpperCase())) {
			const origin = c.req.header('origin');
			if (origin && !isSameHostOrigin(origin, host)) {
				log.warn(
					{ host, origin, method: c.req.method, path: c.req.path },
					'Rejected cross-origin request',
				);
				return c.json({ error: 'Cross-origin request rejected' }, 403);
			}
		}
		await next();
		if (c.res !== RESPONSE_ALREADY_SENT) {
			c.header('Cache-Control', 'no-store');
		}
		const status = c.res.status;
		const durationMs = Math.round(performance.now() - startedAt);
		const fields = {
			method: c.req.method,
			path: c.req.path,
			status,
			durationMs,
		};
		if (status >= 500) {
			log.error(fields, 'API request failed');
		} else if (status >= 400) {
			log.warn(fields, 'API request rejected');
		} else if (MUTATING_METHODS.has(c.req.method.toUpperCase())) {
			log.info(fields, 'API request');
		} else {
			log.debug(fields, 'API request');
		}
		return;
	});

	app.get('/api/events', (c) => handleEventsRoute(c, watcher));

	app.route('/api', createConfigRoutes());
	app.route('/api/runs', createRunRoutes());
	app.route('/api/worlds', createWorldRoutes());

	app.notFound((c) => c.json({ error: 'Not found' }, 404));
	app.onError((err, c) => {
		if (err instanceof SyntaxError) {
			return c.json({ error: 'Malformed JSON body' }, 400);
		}
		if (err instanceof z.ZodError) {
			return c.json(
				{ error: err.issues[0]?.message ?? 'Invalid request' },
				400,
			);
		}
		if (err instanceof HTTPException) {
			return c.json({ error: err.message }, err.status);
		}
		log.error(
			{ err, method: c.req.method, path: c.req.path },
			'Unhandled API error',
		);
		return c.json({ error: err.message || 'Internal server error' }, 500);
	});

	return app;
}

export function aliceApiPlugin() {
	const watcher = createAliceWatcher();
	const listener = getRequestListener(createApiApp({ watcher }).fetch);
	const middleware = (
		req: { url?: string },
		res: unknown,
		next: () => void,
	) => {
		if (!req.url?.startsWith('/api/')) {
			next();
			return;
		}
		void listener(req as never, res as never);
	};

	let cleanupSigint: (() => void) | undefined;

	return {
		name: 'alice-api',
		configureServer(server: {
			middlewares: { use: (fn: typeof middleware) => void };
			httpServer?: { once: (ev: string, fn: () => void) => void } | null;
			close: () => Promise<void>;
		}) {
			server.middlewares.use(middleware);
			const onSigint = () => {
				void (async () => {
					try {
						watcher.close();
						await server.close();
					} catch (err) {
						console.error('[alice] shutdown error:', err);
					} finally {
						process.exit(0);
					}
				})();
			};
			process.once('SIGINT', onSigint);
			cleanupSigint = () => {
				process.off('SIGINT', onSigint);
				cleanupSigint = undefined;
			};
			server.httpServer?.once('close', () => {
				cleanupSigint?.();
				watcher.close();
			});
		},
		async closeBundle() {
			cleanupSigint?.();
			watcher.close();
			await shutdownAllJobs();
		},
		configurePreviewServer(server: {
			middlewares: { use: (fn: typeof middleware) => void };
			httpServer?: { once: (ev: string, fn: () => void) => void } | null;
			close?: () => Promise<void>;
		}) {
			server.middlewares.use(middleware);
			const onSigint = () => {
				void (async () => {
					try {
						watcher.close();
						await shutdownAllJobs();
						await server.close?.();
					} catch (err) {
						console.error('[alice] shutdown error:', err);
					} finally {
						process.exit(0);
					}
				})();
			};
			process.once('SIGINT', onSigint);
			server.httpServer?.once('close', () => {
				process.off('SIGINT', onSigint);
				watcher.close();
				void shutdownAllJobs().catch((err) => {
					console.error('[alice] shutdown error:', err);
				});
			});
		},
	};
}
