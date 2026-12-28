import { STATUS_CODES } from 'node:http';
import {
	type EventSourceMessage,
	EventSourceParserStream,
} from 'eventsource-parser/stream';
import { type Context, Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { z } from 'zod';
import type { ProxySettings, ThinkingLevel } from '../config.ts';

const PUBLIC_EVENT_TYPE =
	/^response\.(created|in_progress|completed|incomplete|output_item\.(added|done)|content_part\.(added|done)|output_text\.(delta|done)|reasoning_summary_part\.(added|done)|reasoning_summary_text\.(delta|done)|reasoning_text\.(delta|done)|function_call_arguments\.(delta|done))$/;

const ResponsesRequestSchema = z.object({
	model: z.string(),
	stream: z.literal(true, {
		error: 'This server only supports streaming responses (set stream: true).',
	}),
	input: z.array(z.unknown(), {
		error: "Invalid 'input': expected an array of input items.",
	}),
	instructions: z.string().optional(),
	tools: z.array(z.looseObject({ type: z.literal('function') })).optional(),
});

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function openaiError(
	c: Context,
	status: ContentfulStatusCode,
	message: string,
	type = 'invalid_request_error',
	param: string | null = null,
) {
	return c.json({ error: { message, type, param, code: null } }, status);
}

const modelNotFound = (c: Context, id: string) =>
	openaiError(
		c,
		404,
		`The model '${id}' does not exist.`,
		'invalid_request_error',
		'model',
	);

const backendUnavailable = (c: Context) =>
	openaiError(
		c,
		502,
		'The inference backend is temporarily unavailable.',
		'server_error',
	);

// Forward public Responses events (including reasoning), masking the upstream
// model ID with the guest-visible alias and redacting credentials.
function publicEvents(key: string, modelAlias: string) {
	return new TransformStream<EventSourceMessage, string>({
		transform(message, out) {
			const data = message.data.trim();
			if (data === '[DONE]') {
				out.enqueue('data: [DONE]\n\n');
				return;
			}
			let event: unknown;
			try {
				event = JSON.parse(data);
			} catch {
				return;
			}
			if (!isRecord(event)) return;
			const { type, response } = event;
			if (typeof type !== 'string') return;

			if (type === 'response.failed' || type === 'error') {
				const failedId = isRecord(response)
					? ({ ...response } as { id?: unknown }).id
					: undefined;
				const sanitized =
					type === 'response.failed'
						? {
								type: 'response.failed',
								response: {
									id: failedId,
									model: modelAlias,
									status: 'failed',
									error: {
										code: 'server_error',
										message:
											'The inference backend failed to complete the response.',
									},
								},
							}
						: {
								type: 'error',
								code: 'server_error',
								message: 'The inference backend encountered an error.',
							};
				out.enqueue(`event: ${type}\ndata: ${JSON.stringify(sanitized)}\n\n`);
				return;
			}

			if (!PUBLIC_EVENT_TYPE.test(type)) return;

			if (response !== undefined) {
				if (!isRecord(response)) return;
				const { id, status, incomplete_details, usage, output } = response;
				event = {
					...event,
					response: {
						id,
						model: modelAlias,
						status,
						incomplete_details,
						usage,
						output: Array.isArray(output) ? output : [],
					},
				};
			}
			const safe = JSON.stringify(event).replaceAll(key, '[redacted]');
			out.enqueue(`event: ${type}\ndata: ${safe}\n\n`);
		},
	});
}

export interface InferenceProxyConfig extends ProxySettings {
	model: string;
	modelAlias: string;
	inferenceUrl: string;
	thinking: ThinkingLevel;
	now: () => Date;
	modelCreated: number;
}

export function proxy({
	endpoint,
	key,
	model,
	modelAlias,
	inferenceUrl,
	thinking,
	now,
	modelCreated,
}: InferenceProxyConfig) {
	const basePath = new URL(inferenceUrl).pathname.replace(/\/$/, '');
	const modelEntry = {
		id: modelAlias,
		object: 'model',
		created: modelCreated,
		owned_by: 'local',
	};

	const app = new Hono();

	app.use('*', async (c, next) => {
		await next();
		c.header('date', now().toUTCString());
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

	app.post(`${basePath}/responses`, async (c) => {
		let rawBody: unknown;
		try {
			rawBody = await c.req.json();
		} catch {
			return openaiError(c, 400, 'Could not parse JSON request body.');
		}

		if (isRecord(rawBody)) {
			const { model: requested } = rawBody;
			if (typeof requested === 'string' && requested !== modelAlias) {
				return modelNotFound(c, requested);
			}
		}

		const parsed = ResponsesRequestSchema.safeParse(rawBody);
		if (!parsed.success) {
			const issue = parsed.error.issues[0];
			const param = typeof issue?.path[0] === 'string' ? issue.path[0] : null;
			const message =
				issue && (param === 'stream' || param === 'input')
					? issue.message
					: 'Invalid request payload for /responses.';
			return openaiError(c, 400, message, 'invalid_request_error', param);
		}

		const { input, instructions, tools } = parsed.data;

		try {
			const response = await fetch(endpoint, {
				method: 'POST',
				redirect: 'error',
				signal: AbortSignal.timeout(90_000),
				headers: {
					authorization: `Bearer ${key}`,
					'content-type': 'application/json',
					accept: 'text/event-stream',
				},
				body: JSON.stringify({
					model,
					stream: true,
					store: false,
					input,
					instructions,
					tools,
					...(thinking === 'off'
						? {}
						: {
								reasoning: { effort: thinking, summary: 'detailed' },
								include: ['reasoning.encrypted_content'],
							}),
					max_output_tokens: 8192,
				}),
			});

			if (
				!response.ok ||
				!response.body ||
				!response.headers.get('content-type')?.includes('text/event-stream')
			) {
				await response.body?.cancel();
				return backendUnavailable(c);
			}

			return new Response(
				response.body
					.pipeThrough(new TextDecoderStream())
					.pipeThrough(new EventSourceParserStream())
					.pipeThrough(publicEvents(key, modelAlias))
					.pipeThrough(new TextEncoderStream()),
				{
					status: 200,
					headers: {
						'content-type': 'text/event-stream',
						'cache-control': 'no-cache',
						date: now().toUTCString(),
					},
				},
			);
		} catch {
			return backendUnavailable(c);
		}
	});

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
