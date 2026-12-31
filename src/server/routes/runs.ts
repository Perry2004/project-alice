import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { THINKING_LEVELS } from '../../config.ts';
import { readRunWorld } from '../../runs/worldSnapshot.ts';
import {
	abortRunTurn,
	advanceRunTime,
	endActiveRun,
	getActiveRunState,
	keepAliveRun,
	resumeRunJob,
	sendRunMessage,
	startRunJob,
	subscribeRun,
} from '../jobs/index.ts';
import { streamJobEvents } from '../sse.ts';
import { REPO_ROOT, validId } from '../store/fs.ts';
import {
	deleteRunFiles,
	freeRunDisk,
	listRunIds,
	readRunDetail,
	summarizeRun,
} from '../store/runs.ts';

const StartRunSchema = z.object({
	world: z.string().min(1),
	prompt: z.string().trim().optional(),
	model: z.string().optional(),
	worldModel: z.string().optional(),
	decisionModel: z.string().optional(),
	thinking: z.enum(THINKING_LEVELS).optional(),
});

const ResumeRunSchema = z.object({
	prompt: z.string().trim().optional(),
	model: z.string().optional(),
	worldModel: z.string().optional(),
	decisionModel: z.string().optional(),
	thinking: z.enum(THINKING_LEVELS).optional(),
	worldSource: z.enum(['snapshot', 'latest']).optional(),
});

const SendMessageSchema = z.object({
	message: z.string().trim().min(1),
});

const AdvanceTimeSchema = z.object({
	time: z.string().trim().min(1),
	note: z.string().trim().max(1000).optional(),
});

function requireRunId(raw: string): string {
	if (!validId(raw)) {
		throw new HTTPException(400, { message: 'Invalid run id' });
	}
	return raw;
}

export function createRunRoutes() {
	const app = new Hono();

	app.get('/', (c) => {
		const active = getActiveRunState();
		const ids = listRunIds(active);
		return c.json({
			runs: ids.map((id) => summarizeRun(id, active)),
			activeRun: active,
		});
	});

	app.post('/', async (c) => {
		const body = StartRunSchema.parse(await c.req.json());
		const state = startRunJob(body, REPO_ROOT);
		return c.json({ run: state }, 201);
	});

	app.get('/:id', (c) => {
		const runId = requireRunId(c.req.param('id'));
		const detail = readRunDetail(runId, getActiveRunState());
		if (!detail) return c.json({ error: 'Run not found' }, 404);
		return c.json(detail);
	});

	app.get('/:id/bundle', (c) => {
		const runId = requireRunId(c.req.param('id'));
		const { bundle, source, worldYaml } = readRunWorld(runId, REPO_ROOT);
		return c.json({ bundle: bundle ?? source, worldYaml });
	});

	app.get('/:id/stream', (c) => {
		const runId = requireRunId(c.req.param('id'));
		return streamJobEvents(
			c,
			(listener) => subscribeRun(runId, listener),
			'ended',
			{ type: 'ended', reason: 'Not active' },
		);
	});

	app.post('/:id/messages', async (c) => {
		const runId = requireRunId(c.req.param('id'));
		const body = SendMessageSchema.parse(await c.req.json());
		const state = sendRunMessage(runId, body.message);
		return c.json({ run: state });
	});

	app.post('/:id/time', async (c) => {
		const runId = requireRunId(c.req.param('id'));
		const body = AdvanceTimeSchema.parse(await c.req.json());
		const result = await advanceRunTime(runId, body);
		return c.json(result);
	});

	app.post('/:id/keepalive', (c) => {
		const runId = requireRunId(c.req.param('id'));
		const state = keepAliveRun(runId);
		return c.json({ run: state });
	});

	app.post('/:id/abort', (c) => {
		const runId = requireRunId(c.req.param('id'));
		abortRunTurn(runId);
		return c.json({ ok: true });
	});

	app.post('/:id/end', async (c) => {
		const runId = requireRunId(c.req.param('id'));
		try {
			await endActiveRun(runId, 'Ended by user', {
				rejectDuringTimeJump: true,
			});
		} catch (err) {
			if (err instanceof HTTPException) throw err;
			throw new HTTPException(500, {
				message:
					err instanceof Error
						? err.message
						: 'Failed to finalize run shutdown.',
			});
		}
		return c.json({ ok: true });
	});

	app.post('/:id/resume', async (c) => {
		const runId = requireRunId(c.req.param('id'));
		const raw = await c.req.text();
		const body = ResumeRunSchema.parse(raw ? JSON.parse(raw) : {});
		const state = resumeRunJob(runId, body, REPO_ROOT);
		return c.json({ run: state });
	});

	app.delete('/:id/disk', (c) => {
		const runId = requireRunId(c.req.param('id'));
		const active = getActiveRunState();
		if (active?.runId === runId && active.status !== 'ended') {
			return c.json(
				{ error: 'Cannot free VM disk while the session is active.' },
				409,
			);
		}
		try {
			if (!freeRunDisk(runId)) {
				return c.json({ error: 'VM disk not found for this run' }, 404);
			}
		} catch (err) {
			return c.json(
				{ error: err instanceof Error ? err.message : String(err) },
				409,
			);
		}
		return c.json({ ok: true });
	});

	app.delete('/:id', (c) => {
		const runId = requireRunId(c.req.param('id'));
		const active = getActiveRunState();
		if (active?.runId === runId && active.status !== 'ended') {
			return c.json(
				{ error: 'Cannot delete an active run. End the session first.' },
				409,
			);
		}
		try {
			if (!deleteRunFiles(runId)) {
				return c.json({ error: 'Run not found' }, 404);
			}
		} catch (err) {
			return c.json(
				{ error: err instanceof Error ? err.message : String(err) },
				409,
			);
		}
		return c.json({ ok: true });
	});

	return app;
}
