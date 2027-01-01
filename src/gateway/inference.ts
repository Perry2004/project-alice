import { randomUUID } from 'node:crypto';
import { STATUS_CODES } from 'node:http';
import {
	generateText,
	type LanguageModel,
	streamText,
	type TextStreamPart,
	type ToolSet,
} from 'ai';
import { type Context, Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { createLanguageModel, providerOptionsFor } from '../llm/provider.ts';
import type { ResolvedRoleConfig } from '../llm/types.ts';
import { scrubSecrets } from '../logger.ts';
import { isValidBearerToken } from './auth.ts';
import {
	ChatCompletionsRequestSchema,
	convertChatMessages,
	convertChatToolChoice,
	convertChatTools,
	resolveEffectiveThinking,
} from './chatCompletions.ts';
import {
	classifyUpstreamError,
	createStreamingResponse,
	formatNonStreamingResponse,
} from './chatCompletionsStream.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function makeSanitizer(secrets: readonly string[]) {
	const active = secrets.filter((s) => s.length > 0);
	return (text: string): string => {
		let out = scrubSecrets(text);
		for (const secret of active) {
			if (out.includes(secret)) {
				out = out.replaceAll(secret, '[REDACTED]');
			}
		}
		return out;
	};
}

function openaiError(
	c: Context,
	status: ContentfulStatusCode,
	message: string,
	type = 'invalid_request_error',
	param: string | null = null,
	code: string | null = null,
) {
	return c.json({ error: { message, type, param, code } }, status);
}

const modelNotFound = (c: Context, id: string) =>
	openaiError(
		c,
		404,
		`The model '${id}' does not exist.`,
		'invalid_request_error',
		'model',
	);

interface ChatCompletionDeps {
	agent: ResolvedRoleConfig;
	model: LanguageModel;
	modelAlias: string;
	sanitize: (text: string) => string;
	maskModel: (text: string) => string;
	now: () => Date;
}

async function handleChatCompletions(c: Context, deps: ChatCompletionDeps) {
	let rawBody: unknown;
	try {
		rawBody = await c.req.json();
	} catch {
		return openaiError(c, 400, 'Could not parse JSON request body.');
	}

	if (isRecord(rawBody)) {
		const { model: requested } = rawBody;
		if (typeof requested === 'string' && requested !== deps.modelAlias) {
			return modelNotFound(c, requested);
		}
	}

	const parsed = ChatCompletionsRequestSchema.safeParse(rawBody);
	if (!parsed.success) {
		const issue = parsed.error.issues[0];
		const param = typeof issue?.path[0] === 'string' ? issue.path[0] : null;
		const message =
			issue?.message || 'Invalid request payload for /chat/completions.';
		return openaiError(c, 400, message, 'invalid_request_error', param);
	}

	const reqData = parsed.data;
	const { instructions, messages, hasSystemInMessages } = convertChatMessages(
		reqData.messages,
	);
	if (messages.length === 0 && !instructions) {
		return openaiError(
			c,
			400,
			"Invalid 'messages': no supported message roles found.",
			'invalid_request_error',
			'messages',
		);
	}

	const tools = convertChatTools(reqData.tools);
	const toolChoice = convertChatToolChoice(reqData.tool_choice);
	const maxOutputTokens =
		reqData.max_completion_tokens ?? reqData.max_tokens ?? 8192;
	const thinking = resolveEffectiveThinking(
		reqData.reasoning_effort,
		deps.agent.thinking,
	);
	const providerOptions = providerOptionsFor(
		deps.agent.apiType,
		thinking,
		deps.agent.model,
	);
	const id = `chatcmpl-${randomUUID().replaceAll('-', '').slice(0, 24)}`;
	const created = Math.floor(deps.now().getTime() / 1000);
	const abortSignal = AbortSignal.any([
		c.req.raw.signal,
		AbortSignal.timeout(120_000),
	]);
	const callParams = {
		model: deps.model,
		...(instructions !== undefined ? { instructions } : {}),
		messages,
		...(hasSystemInMessages ? { allowSystemInMessages: true } : {}),
		...(tools ? { tools } : {}),
		...(toolChoice ? { toolChoice } : {}),
		maxOutputTokens,
		...(reqData.temperature !== undefined
			? { temperature: reqData.temperature }
			: {}),
		providerOptions,
		maxRetries: 0,
		abortSignal,
	};

	try {
		if (!reqData.stream) {
			const generated = await generateText(callParams);
			return c.json(
				formatNonStreamingResponse({
					text: generated.text,
					reasoningText: generated.finalStep.reasoningText,
					toolCalls: generated.toolCalls,
					finishReason: generated.finishReason,
					totalUsage: generated.totalUsage,
					id,
					created,
					modelAlias: deps.modelAlias,
					sanitize: deps.sanitize,
				}),
			);
		}

		const result = streamText({ ...callParams, onError: () => {} });
		const iterator = result.fullStream[Symbol.asyncIterator]();
		let firstPart: TextStreamPart<ToolSet> | undefined;
		while (true) {
			const next = await iterator.next();
			if (next.done) break;
			if (next.value.type === 'error') {
				const classified = classifyUpstreamError(
					next.value.error,
					deps.sanitize,
					deps.maskModel,
				);
				return openaiError(
					c,
					classified.status,
					classified.message,
					classified.type,
				);
			}
			firstPart = next.value;
			// Wait past metadata-only start events so immediate upstream HTTP
			// failures still produce a real HTTP error status before 200 SSE.
			if (next.value.type !== 'start' && next.value.type !== 'start-step') {
				break;
			}
		}

		return createStreamingResponse({
			iterator,
			firstPart,
			id,
			created,
			modelAlias: deps.modelAlias,
			includeUsage: reqData.stream_options?.include_usage !== false,
			sanitize: deps.sanitize,
			maskModel: deps.maskModel,
			dateHeader: deps.now().toUTCString(),
		});
	} catch (error) {
		const classified = classifyUpstreamError(
			error,
			deps.sanitize,
			deps.maskModel,
		);
		return openaiError(
			c,
			classified.status,
			classified.message,
			classified.type,
		);
	}
}

export interface InferenceProxyConfig {
	agent: ResolvedRoleConfig;
	modelAlias: string;
	inferenceUrl: string;
	gatewayApiKey: string;
	extraSecrets?: readonly string[];
	now: () => Date;
	modelCreated: number;
}

export function proxy({
	agent,
	modelAlias,
	inferenceUrl,
	gatewayApiKey,
	extraSecrets = [],
	now,
	modelCreated,
}: InferenceProxyConfig) {
	const basePath = new URL(inferenceUrl).pathname.replace(/\/$/, '');
	const model = createLanguageModel(agent);
	const sanitize = makeSanitizer([agent.apiKey, ...extraSecrets]);
	const maskModel = (text: string) =>
		agent.model && agent.model !== modelAlias
			? text.replaceAll(agent.model, modelAlias)
			: text;
	const modelEntry = {
		id: modelAlias,
		object: 'model',
		created: modelCreated,
		owned_by: 'local',
	};
	const deps: ChatCompletionDeps = {
		agent,
		model,
		modelAlias,
		sanitize,
		maskModel,
		now,
	};

	const app = new Hono();

	app.use('*', async (c, next) => {
		const path = c.req.path;
		const isHealth =
			path === '/health' ||
			(Boolean(basePath) && path === `${basePath}/health`);
		if (!isHealth && !isValidBearerToken(c.req.raw, gatewayApiKey)) {
			c.header('www-authenticate', 'Bearer');
			c.header('date', now().toUTCString());
			return openaiError(
				c,
				401,
				'Unauthorized: missing or invalid API key.',
				'authentication_error',
				null,
				'invalid_api_key',
			);
		}
		await next();
		c.header('date', now().toUTCString());
		return;
	});

	app.get('/health', (c) => c.json({ status: 'ok' }));
	if (basePath) {
		app.get(`${basePath}/health`, (c) => c.json({ status: 'ok' }));
	}

	app.get(`${basePath}/models`, (c) =>
		c.json({ object: 'list', data: [modelEntry] }),
	);

	const modelsPrefix = `${basePath}/models/`;
	app.get(`${basePath}/models/*`, (c) => {
		const id = decodeURIComponent(c.req.path.slice(modelsPrefix.length));
		return id === modelAlias ? c.json(modelEntry) : modelNotFound(c, id);
	});

	app.post(`${basePath}/chat/completions`, (c) =>
		handleChatCompletions(c, deps),
	);

	app.notFound((c) =>
		openaiError(c, 404, `Invalid URL (${c.req.method} ${c.req.path})`),
	);

	app.onError((_err, c) =>
		openaiError(c, 500, 'Internal server error.', 'server_error'),
	);

	return async (request: Request) => {
		const res = await app.fetch(request);
		if (res.statusText) return res;
		return new Response(res.body, {
			status: res.status,
			statusText: STATUS_CODES[res.status] ?? '',
			headers: res.headers,
		});
	};
}
