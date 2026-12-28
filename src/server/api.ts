import { getRequestListener } from '@hono/node-server';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { createLogger } from '../logger.ts';
import { shutdownAllJobs } from './jobs/index.ts';

const log = createLogger('server:api');

import { createConfigRoutes } from './routes/config.ts';
import { createRunRoutes } from './routes/runs.ts';
import { createWorldRoutes } from './routes/worlds.ts';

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

export function createApiApp() {
	const app = new Hono();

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
		c.header('Cache-Control', 'no-store');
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
	const listener = getRequestListener(createApiApp().fetch);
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
			});
		},
		async closeBundle() {
			cleanupSigint?.();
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
				void shutdownAllJobs().catch((err) => {
					console.error('[alice] shutdown error:', err);
				});
			});
		},
	};
}
