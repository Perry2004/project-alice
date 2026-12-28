import { Hono } from 'hono';
import { z } from 'zod';
import { THINKING_LEVELS } from '../../config.ts';
import { readPublicAppConfig, updateEnvFile } from '../../envFile.ts';
import { getActiveEnchantState, getActiveRunState } from '../jobs/index.ts';
import { REPO_ROOT } from '../store/fs.ts';
import { assertHttpsUrl } from '../validation.ts';

const ConfigUpdateSchema = z.object({
	baseUrl: z.string().optional(),
	model: z.string().optional(),
	worldModel: z.string().optional(),
	enchantModel: z.string().optional(),
	decisionModel: z.string().optional(),
	decisionUrl: z.string().optional(),
	thinking: z.enum(THINKING_LEVELS).optional(),
	apiKey: z.string().optional(),
	decisionApiKey: z.string().optional(),
});

export function createConfigRoutes() {
	const app = new Hono();

	app.get('/config', (c) => {
		return c.json({ config: readPublicAppConfig(REPO_ROOT) });
	});

	app.put('/config', async (c) => {
		const body = ConfigUpdateSchema.parse(await c.req.json());
		assertHttpsUrl(body.baseUrl, 'ALICE_BASE_URL');
		assertHttpsUrl(body.decisionUrl, 'ALICE_DECISION_URL');
		const config = updateEnvFile(body, REPO_ROOT);
		return c.json({ config });
	});

	app.get('/jobs', (c) => {
		return c.json({
			activeRun: getActiveRunState(),
			activeEnchant: getActiveEnchantState(),
		});
	});

	return app;
}
