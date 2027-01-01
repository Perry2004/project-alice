import { Hono } from 'hono';
import { z } from 'zod';
import { API_TYPES, LLM_ROLES, THINKING_LEVELS } from '../../config.ts';
import {
	ROLE_ENV_KEYS,
	readPublicAppConfig,
	updateEnvFile,
} from '../../envFile.ts';
import { getActiveEnchantState, getActiveRunState } from '../jobs/index.ts';
import { REPO_ROOT } from '../store/fs.ts';
import { assertProviderBaseUrl } from '../validation.ts';

const ApiTypeOrEmptySchema = z.union([z.enum(API_TYPES), z.literal('')]);
const ThinkingOrEmptySchema = z.union([z.enum(THINKING_LEVELS), z.literal('')]);

const RoleConfigUpdateSchema = z.object({
	model: z.string().optional(),
	apiType: ApiTypeOrEmptySchema.optional(),
	baseUrl: z.string().optional(),
	apiKey: z.string().optional(),
	clearApiKey: z.boolean().optional(),
	thinking: ThinkingOrEmptySchema.optional(),
});

const ConfigUpdateSchema = z.object({
	apiType: z.enum(API_TYPES).optional(),
	baseUrl: z.string().optional(),
	apiKey: z.string().optional(),
	clearApiKey: z.boolean().optional(),
	thinking: z.enum(THINKING_LEVELS).optional(),
	roles: z
		.object({
			agent: RoleConfigUpdateSchema.optional(),
			world: RoleConfigUpdateSchema.optional(),
			enchant: RoleConfigUpdateSchema.optional(),
			decision: RoleConfigUpdateSchema.optional(),
		})
		.optional(),
});

export function createConfigRoutes() {
	const app = new Hono();

	app.get('/config', (c) => {
		return c.json({ config: readPublicAppConfig(REPO_ROOT) });
	});

	app.put('/config', async (c) => {
		const body = ConfigUpdateSchema.parse(await c.req.json());
		if (body.baseUrl !== undefined) {
			assertProviderBaseUrl(body.baseUrl, 'ALICE_BASE_URL', { required: true });
		}
		if (body.roles) {
			for (const role of LLM_ROLES) {
				const roleUpdate = body.roles[role];
				if (roleUpdate?.baseUrl !== undefined) {
					assertProviderBaseUrl(
						roleUpdate.baseUrl,
						ROLE_ENV_KEYS[role].baseUrl,
					);
				}
			}
		}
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
