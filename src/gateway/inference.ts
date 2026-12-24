import { STATUS_CODES } from 'node:http';
import type { config } from '../config.ts';
export const api = 'http://inference.alice/v1';
export const denied = () =>
	new Response('Forbidden', { status: 403, statusText: STATUS_CODES[403] });
const unavailable = () =>
	new Response('Inference unavailable', {
		status: 502,
		statusText: STATUS_CODES[502],
	});
// Forward public Responses events (including reasoning). Never relay upstream headers or errors.
function publicEvents(key: string) {
	let pending = '';
	function forward(
		line: string,
		out: TransformStreamDefaultController<string>,
	) {
		if (!line.startsWith('data:')) return;
		const data = line.slice(5).trim();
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
		if (!isObject(event)) return;
		const { type, response } = event;
		if (typeof type !== 'string') return;

		if (
			!/^response\.(created|in_progress|completed|incomplete|output_item\.(added|done)|content_part\.(added|done)|output_text\.(delta|done)|reasoning_summary_part\.(added|done)|reasoning_summary_text\.(delta|done)|reasoning_text\.(delta|done)|function_call_arguments\.(delta|done))$/.test(
				type,
			)
		)
			return;
		if (response !== undefined) {
			if (!isObject(response)) return;
			const { id, model, status, incomplete_details, usage, output } = response;
			event = {
				...event,
				response: {
					id,
					model,
					status,
					incomplete_details,
					usage,
					output: Array.isArray(output) ? output : [],
				},
			};
		}
		const safe = JSON.stringify(event).replaceAll(key, '[redacted]');
		out.enqueue(`event: ${type}\ndata: ${safe}\n\n`);
	}
	return new TransformStream<string, string>({
		transform(chunk, out) {
			pending += chunk;
			const lines = pending.split('\n');
			pending = lines.pop() ?? '';
			for (const line of lines) forward(line, out);
		},
		flush(out) {
			forward(pending, out);
		},
	});
}
function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export function proxy({
	endpoint,
	key,
	model,
	thinking,
}: ReturnType<typeof config>) {
	return async (request: Request) => {
		try {
			const body = await request.json();
			if (!isObject(body)) return denied();
			const { model: requested, stream, input, instructions, tools } = body;
			if (
				requested !== model ||
				stream !== true ||
				!Array.isArray(input) ||
				(tools !== undefined &&
					(!Array.isArray(tools) ||
						tools.some((tool: unknown) => {
							if (!isObject(tool)) return true;
							const { type } = tool;
							return type !== 'function';
						})))
			)
				return denied();
			const response = await fetch(endpoint, {
				method: 'POST',
				redirect: 'error',
				signal: AbortSignal.timeout(90000),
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
				return unavailable();
			}
			return new Response(
				response.body
					.pipeThrough(new TextDecoderStream())
					.pipeThrough(publicEvents(key))
					.pipeThrough(new TextEncoderStream()),
				{ headers: { 'content-type': 'text/event-stream' } },
			);
		} catch {
			return unavailable();
		}
	};
}
