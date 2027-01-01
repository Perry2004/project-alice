import {
	APICallError,
	type FinishReason,
	type LanguageModelUsage,
	RetryError,
	type TextStreamPart,
	type ToolSet,
} from 'ai';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

export type OpenAiFinishReason =
	'stop' | 'tool_calls' | 'length' | 'content_filter';

export interface OpenAiUsage {
	prompt_tokens: number;
	completion_tokens: number;
	total_tokens: number;
	prompt_tokens_details?: { cached_tokens: number };
	completion_tokens_details?: { reasoning_tokens: number };
}

const FORWARDED_HTTP_STATUSES = new Set<number>([
	400, 401, 403, 404, 408, 413, 422, 429, 500, 502, 503, 504,
]);

export function classifyUpstreamError(
	error: unknown,
	sanitize: (text: string) => string,
	maskModel: (text: string) => string,
): { status: ContentfulStatusCode; type: string; message: string } {
	const root = RetryError.isInstance(error) ? error.lastError : error;
	if (APICallError.isInstance(root)) {
		const raw = root.statusCode;
		const status: ContentfulStatusCode =
			raw !== undefined && FORWARDED_HTTP_STATUSES.has(raw)
				? (raw as ContentfulStatusCode)
				: 502;
		const type =
			status === 429
				? 'rate_limit_error'
				: status >= 400 && status < 500
					? 'invalid_request_error'
					: 'server_error';
		const rawMsg = root.message || 'Upstream inference request failed.';
		return { status, type, message: maskModel(sanitize(rawMsg)) };
	}
	const rawMsg =
		root instanceof Error && root.message
			? root.message
			: 'The inference backend is temporarily unavailable.';
	return {
		status: 502,
		type: 'server_error',
		message: maskModel(sanitize(rawMsg)),
	};
}

export function mapFinishReason(
	reason: FinishReason,
	hadToolCalls: boolean,
): OpenAiFinishReason {
	switch (reason) {
		case 'tool-calls':
			return 'tool_calls';
		case 'length':
			return 'length';
		case 'content-filter':
			return 'content_filter';
		case 'stop':
			return 'stop';
		default:
			return hadToolCalls ? 'tool_calls' : 'stop';
	}
}

export function toOpenAiUsage(usage: LanguageModelUsage): OpenAiUsage {
	const promptTokens = usage.inputTokens ?? 0;
	const completionTokens = usage.outputTokens ?? 0;
	const cachedTokens = usage.inputTokenDetails?.cacheReadTokens;
	const reasoningTokens = usage.outputTokenDetails?.reasoningTokens;
	return {
		prompt_tokens: promptTokens,
		completion_tokens: completionTokens,
		total_tokens: promptTokens + completionTokens,
		...(cachedTokens !== undefined
			? { prompt_tokens_details: { cached_tokens: cachedTokens } }
			: {}),
		...(reasoningTokens !== undefined
			? { completion_tokens_details: { reasoning_tokens: reasoningTokens } }
			: {}),
	};
}

export function formatNonStreamingResponse(params: {
	text: string;
	reasoningText: string | undefined;
	toolCalls: ReadonlyArray<{
		toolCallId: string;
		toolName: string;
		input: unknown;
	}>;
	finishReason: FinishReason;
	totalUsage: LanguageModelUsage;
	id: string;
	created: number;
	modelAlias: string;
	sanitize: (text: string) => string;
}): Record<string, unknown> {
	const content = params.sanitize(params.text);
	const reasoning = params.reasoningText
		? params.sanitize(params.reasoningText)
		: '';
	const toolCalls = params.toolCalls.map((tc) => ({
		id: tc.toolCallId,
		type: 'function' as const,
		function: {
			name: tc.toolName,
			arguments: params.sanitize(JSON.stringify(tc.input ?? {})),
		},
	}));
	const message: Record<string, unknown> = {
		role: 'assistant',
		content: content.length > 0 || toolCalls.length === 0 ? content : null,
		...(reasoning.length > 0 ? { reasoning_content: reasoning } : {}),
		...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
	};
	return {
		id: params.id,
		object: 'chat.completion',
		created: params.created,
		model: params.modelAlias,
		choices: [
			{
				index: 0,
				message,
				finish_reason: mapFinishReason(
					params.finishReason,
					toolCalls.length > 0,
				),
			},
		],
		usage: toOpenAiUsage(params.totalUsage),
	};
}

export interface StreamSseState {
	id: string;
	created: number;
	modelAlias: string;
	includeUsage: boolean;
	sanitize: (text: string) => string;
	sentRole: boolean;
	finished: boolean;
	nextToolIndex: number;
	toolIndexById: Map<string, number>;
	streamedArgIds: Set<string>;
}

export function createStreamSseState(params: {
	id: string;
	created: number;
	modelAlias: string;
	includeUsage: boolean;
	sanitize: (text: string) => string;
}): StreamSseState {
	return {
		...params,
		sentRole: false,
		finished: false,
		nextToolIndex: 0,
		toolIndexById: new Map(),
		streamedArgIds: new Set(),
	};
}

function formatChunk(
	state: StreamSseState,
	delta: Record<string, unknown>,
	finishReason: OpenAiFinishReason | null = null,
): string {
	return `data: ${JSON.stringify({
		id: state.id,
		object: 'chat.completion.chunk',
		created: state.created,
		model: state.modelAlias,
		choices: [{ index: 0, delta, finish_reason: finishReason }],
	})}\n\n`;
}

function withRole(
	state: StreamSseState,
	delta: Record<string, unknown>,
): Record<string, unknown> {
	if (state.sentRole) return delta;
	state.sentRole = true;
	return { role: 'assistant', ...delta };
}

export function translateStreamPartToSse(
	part: TextStreamPart<ToolSet>,
	state: StreamSseState,
): string[] {
	switch (part.type) {
		case 'reasoning-delta':
			return part.text
				? [
						formatChunk(
							state,
							withRole(state, { reasoning_content: state.sanitize(part.text) }),
						),
					]
				: [];

		case 'text-delta':
			return part.text
				? [
						formatChunk(
							state,
							withRole(state, { content: state.sanitize(part.text) }),
						),
					]
				: [];

		case 'tool-input-start': {
			const idx = state.nextToolIndex++;
			state.toolIndexById.set(part.id, idx);
			return [
				formatChunk(
					state,
					withRole(state, {
						tool_calls: [
							{
								index: idx,
								id: part.id,
								type: 'function',
								function: { name: part.toolName, arguments: '' },
							},
						],
					}),
				),
			];
		}

		case 'tool-input-delta': {
			if (!part.delta) return [];
			let idx = state.toolIndexById.get(part.id);
			if (idx === undefined) {
				idx = state.nextToolIndex++;
				state.toolIndexById.set(part.id, idx);
			}
			state.streamedArgIds.add(part.id);
			return [
				formatChunk(state, {
					tool_calls: [
						{ index: idx, function: { arguments: state.sanitize(part.delta) } },
					],
				}),
			];
		}

		case 'tool-call': {
			const existingIdx = state.toolIndexById.get(part.toolCallId);
			if (existingIdx !== undefined) {
				if (state.streamedArgIds.has(part.toolCallId)) return [];
				state.streamedArgIds.add(part.toolCallId);
				return [
					formatChunk(state, {
						tool_calls: [
							{
								index: existingIdx,
								function: {
									arguments: state.sanitize(JSON.stringify(part.input ?? {})),
								},
							},
						],
					}),
				];
			}
			const idx = state.nextToolIndex++;
			state.toolIndexById.set(part.toolCallId, idx);
			state.streamedArgIds.add(part.toolCallId);
			return [
				formatChunk(
					state,
					withRole(state, {
						tool_calls: [
							{
								index: idx,
								id: part.toolCallId,
								type: 'function',
								function: {
									name: part.toolName,
									arguments: state.sanitize(JSON.stringify(part.input ?? {})),
								},
							},
						],
					}),
				),
			];
		}

		case 'finish': {
			state.finished = true;
			const finishReason = mapFinishReason(
				part.finishReason,
				state.toolIndexById.size > 0,
			);
			const out = [formatChunk(state, {}, finishReason)];
			if (state.includeUsage) {
				out.push(
					`data: ${JSON.stringify({
						id: state.id,
						object: 'chat.completion.chunk',
						created: state.created,
						model: state.modelAlias,
						choices: [],
						usage: toOpenAiUsage(part.totalUsage),
					})}\n\n`,
				);
			}
			out.push('data: [DONE]\n\n');
			return out;
		}

		default:
			return [];
	}
}

export function createStreamingResponse(params: {
	iterator: AsyncIterator<TextStreamPart<ToolSet>>;
	firstPart: TextStreamPart<ToolSet> | undefined;
	id: string;
	created: number;
	modelAlias: string;
	includeUsage: boolean;
	sanitize: (text: string) => string;
	maskModel: (text: string) => string;
	dateHeader: string;
}): Response {
	const state = createStreamSseState({
		id: params.id,
		created: params.created,
		modelAlias: params.modelAlias,
		includeUsage: params.includeUsage,
		sanitize: params.sanitize,
	});
	const encoder = new TextEncoder();

	const stream = new ReadableStream<Uint8Array>({
		async start(controller) {
			const emitLines = (lines: string[]) => {
				for (const line of lines) controller.enqueue(encoder.encode(line));
			};
			const emitError = (error: unknown) => {
				const classified = classifyUpstreamError(
					error,
					params.sanitize,
					params.maskModel,
				);
				controller.enqueue(
					encoder.encode(
						`data: ${JSON.stringify({
							error: {
								message: classified.message,
								type: classified.type,
								param: null,
								code: null,
							},
						})}\n\n`,
					),
				);
				controller.enqueue(encoder.encode('data: [DONE]\n\n'));
				state.finished = true;
			};
			const processPart = (part: TextStreamPart<ToolSet>): boolean => {
				if (part.type === 'error') {
					emitError(part.error);
					return false;
				}
				emitLines(translateStreamPartToSse(part, state));
				return true;
			};

			try {
				if (params.firstPart && !processPart(params.firstPart)) {
					controller.close();
					return;
				}
				while (true) {
					const next = await params.iterator.next();
					if (next.done) break;
					if (!processPart(next.value)) break;
				}
				if (!state.finished) {
					state.finished = true;
					const reason: OpenAiFinishReason =
						state.toolIndexById.size > 0 ? 'tool_calls' : 'stop';
					emitLines([formatChunk(state, {}, reason), 'data: [DONE]\n\n']);
				}
			} catch (error) {
				emitError(error);
			} finally {
				controller.close();
			}
		},
		async cancel() {
			await params.iterator.return?.();
		},
	});

	return new Response(stream, {
		status: 200,
		headers: {
			'content-type': 'text/event-stream',
			'cache-control': 'no-cache',
			date: params.dateHeader,
		},
	});
}
