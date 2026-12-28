import { resolve } from 'node:path';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { THINKING_LEVELS } from '../../config.ts';
import { LockError } from '../../locks.ts';
import {
	defaultBundlePath,
	findWorldYamlPath,
	loadWorldSource,
} from '../../world/bundle.ts';
import { acquireEnchantLock } from '../../world/enchant/index.ts';
import { WorldSourceSchema } from '../../world/schema.ts';
import {
	cancelEnchantJob,
	getActiveEnchantState,
	getActiveRunState,
	startEnchantJob,
	subscribeEnchant,
} from '../jobs/index.ts';
import { streamJobEvents } from '../sse.ts';
import { REPO_ROOT, validId } from '../store/fs.ts';
import {
	deleteWorldFiles,
	listWorldNames,
	readWorldDetail,
	summarizeWorld,
	worldExists,
	writeWorldSource,
} from '../store/worlds.ts';

const StartEnchantSchema = z.object({
	model: z.string().optional(),
	thinking: z.enum(THINKING_LEVELS).optional(),
	force: z.boolean().optional(),
});

const WORLD_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

const CreateWorldSchema = z.object({
	name: z
		.string()
		.trim()
		.regex(
			WORLD_SLUG_RE,
			'World slug must be lowercase letters, digits, or hyphens (e.g. my-world)',
		),
	source: WorldSourceSchema,
});

const UpdateWorldSchema = z.object({
	source: WorldSourceSchema,
});

function requireWorldName(raw: string): string {
	if (!validId(raw)) {
		throw new HTTPException(400, { message: 'Invalid world name' });
	}
	return raw;
}

function withWorldEnchantLock<T>(name: string, fn: () => T): T {
	const bundlePath = resolve(REPO_ROOT, defaultBundlePath(name));
	let releaseLock: () => void;
	try {
		releaseLock = acquireEnchantLock(bundlePath);
	} catch (err) {
		if (err instanceof LockError) {
			throw new HTTPException(409, { message: err.message });
		}
		throw err;
	}
	try {
		return fn();
	} finally {
		releaseLock();
	}
}

export function createWorldRoutes() {
	const app = new Hono();

	app.get('/', (c) => {
		const activeEnchant = getActiveEnchantState();
		const worlds = listWorldNames().flatMap((name) => {
			try {
				return [summarizeWorld(name, activeEnchant)];
			} catch {
				return [];
			}
		});
		return c.json({ worlds, activeEnchant });
	});

	app.post('/', async (c) => {
		const body = CreateWorldSchema.parse(await c.req.json());
		if (worldExists(body.name)) {
			throw new HTTPException(409, {
				message: `World "${body.name}" already exists.`,
			});
		}
		writeWorldSource(body.name, body.source);
		return c.json(
			{ world: summarizeWorld(body.name, getActiveEnchantState()) },
			201,
		);
	});

	app.get('/:name', (c) => {
		const name = requireWorldName(c.req.param('name'));
		const detail = readWorldDetail(name, getActiveEnchantState());
		if (!detail) return c.json({ error: 'World not found' }, 404);
		return c.json(detail);
	});

	app.put('/:name', async (c) => {
		const name = requireWorldName(c.req.param('name'));
		const activeEnchant = getActiveEnchantState();
		if (activeEnchant?.world === name && activeEnchant.status === 'running') {
			throw new HTTPException(409, {
				message: `Cannot edit "${name}" while enchantment is running.`,
			});
		}
		if (!worldExists(name)) {
			return c.json({ error: 'World not found' }, 404);
		}
		const body = UpdateWorldSchema.parse(await c.req.json());
		withWorldEnchantLock(name, () => {
			writeWorldSource(name, body.source);
		});
		return c.json({
			world: summarizeWorld(name, getActiveEnchantState()),
		});
	});

	app.delete('/:name', (c) => {
		const name = requireWorldName(c.req.param('name'));
		const activeEnchant = getActiveEnchantState();
		if (activeEnchant?.world === name && activeEnchant.status === 'running') {
			throw new HTTPException(409, {
				message: `Cannot delete "${name}" while enchantment is running.`,
			});
		}
		const activeRun = getActiveRunState();
		if (activeRun && activeRun.world === name && activeRun.status !== 'ended') {
			throw new HTTPException(409, {
				message: `Cannot delete "${name}" while a run is active. End the session first.`,
			});
		}
		const result = withWorldEnchantLock(name, () => {
			try {
				return deleteWorldFiles(name, activeRun);
			} catch (err) {
				if (err instanceof LockError) {
					throw new HTTPException(409, { message: err.message });
				}
				throw err;
			}
		});
		if (!result.deleted) {
			return c.json({ error: 'World not found' }, 404);
		}
		return c.json({ ok: true, deletedRuns: result.deletedRunIds.length });
	});

	app.post('/:name/enchant', async (c) => {
		const name = requireWorldName(c.req.param('name'));
		const fullWorldPath = findWorldYamlPath(name, resolve(REPO_ROOT, 'worlds'));
		if (!fullWorldPath) {
			throw new HTTPException(404, {
				message: `World source not found: ${name}`,
			});
		}
		try {
			loadWorldSource(fullWorldPath);
		} catch (err) {
			throw new HTTPException(400, {
				message:
					err instanceof Error
						? err.message
						: `Invalid world source: ${fullWorldPath}`,
			});
		}
		const text = await c.req.text();
		const rawBody = text.trim() ? JSON.parse(text) : {};
		const body = StartEnchantSchema.parse(rawBody);
		const state = startEnchantJob({ world: name, ...body }, REPO_ROOT);
		return c.json({ enchant: state }, 201);
	});

	app.post('/:name/enchant/cancel', (c) => {
		const name = requireWorldName(c.req.param('name'));
		cancelEnchantJob(name);
		return c.json({ ok: true });
	});

	app.get('/:name/enchant/stream', (c) => {
		const name = requireWorldName(c.req.param('name'));
		return streamJobEvents(
			c,
			(listener) => subscribeEnchant(name, listener),
			'done',
			{ type: 'done', state: null },
		);
	});

	return app;
}
