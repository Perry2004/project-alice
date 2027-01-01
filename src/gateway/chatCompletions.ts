import type { ModelMessage, ToolChoice, ToolSet } from 'ai';
import { jsonSchema, tool } from 'ai';
import { z } from 'zod';
import { THINKING_LEVELS, type ThinkingLevel } from '../llm/types.ts';

export const ChatToolSchema = z.looseObject({
	type: z.literal('function'),
	function: z.looseObject({
		name: z.string().min(1),
		description: z.string().optional(),
		parameters: z.record(z.string(), z.unknown()).optional(),
	}),
});

export const ChatToolChoiceSchema = z.union([
	z.enum(['auto', 'none', 'required']),
	z.looseObject({
		type: z.literal('function'),
		function: z.looseObject({
			name: z.string().min(1),
		}),
	}),
]);

export const ChatCompletionsRequestSchema = z.looseObject({
	model: z.string(),
	messages: z
		.array(z.looseObject({ role: z.string() }), {
			error: "Invalid 'messages': expected an array of message objects.",
		})
		.min(1, "Invalid 'messages': expected at least one message."),
	tools: z.array(ChatToolSchema).optional(),
	tool_choice: ChatToolChoiceSchema.optional(),
	max_tokens: z.number().int().positive().optional(),
	max_completion_tokens: z.number().int().positive().optional(),
	temperature: z.number().optional(),
	stream: z.boolean().optional(),
	stream_options: z
		.looseObject({ include_usage: z.boolean().optional() })
		.optional(),
	reasoning_effort: z.string().optional(),
});

export type ChatCompletionsRequest = z.infer<
	typeof ChatCompletionsRequestSchema
>;

type ToolModelContent = Extract<ModelMessage, { role: 'tool' }>['content'];
type ToolResultPart = Extract<
	ToolModelContent[number],
	{ type: 'tool-result' }
>;
type UserContentPart = Exclude<
	Extract<ModelMessage, { role: 'user' }>['content'],
	string
>[number];
type AssistantContentPart = Exclude<
	Extract<ModelMessage, { role: 'assistant' }>['content'],
	string
>[number];

const DATA_URL_RE = /^data:([^;,]+);base64,(.+)$/s;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractPlainText(content: unknown): string {
	if (typeof content === 'string') return content;
	if (!Array.isArray(content)) return '';
	const parts: string[] = [];
	for (const item of content) {
		if (isRecord(item) && typeof item['text'] === 'string') {
			parts.push(item['text']);
		}
	}
	return parts.join('\n');
}

function extractImageUrl(part: Record<string, unknown>): string | undefined {
	const raw = part['image_url'];
	if (typeof raw === 'string' && raw.length > 0) return raw;
	if (
		isRecord(raw) &&
		typeof raw['url'] === 'string' &&
		raw['url'].length > 0
	) {
		return raw['url'];
	}
	return undefined;
}

function convertUserContent(
	content: unknown,
): Extract<ModelMessage, { role: 'user' }>['content'] {
	if (typeof content === 'string') return content;
	if (!Array.isArray(content)) return '';
	const parts: UserContentPart[] = [];
	for (const raw of content) {
		if (!isRecord(raw)) continue;
		const partType = raw['type'];
		const partText = raw['text'];
		if (partType === 'text' && typeof partText === 'string') {
			parts.push({ type: 'text', text: partText });
		} else if (partType === 'image_url') {
			const url = extractImageUrl(raw);
			if (!url) continue;
			const dataMatch = DATA_URL_RE.exec(url);
			if (dataMatch?.[1] && dataMatch[2]) {
				parts.push({
					type: 'image',
					image: dataMatch[2],
					mediaType: dataMatch[1],
				});
			} else {
				try {
					parts.push({ type: 'image', image: new URL(url) });
				} catch {
					parts.push({ type: 'image', image: url });
				}
			}
		}
	}
	return parts.length > 0 ? parts : '';
}

function parseToolArguments(raw: unknown): unknown {
	if (typeof raw !== 'string') return raw ?? {};
	const trimmed = raw.trim();
	if (!trimmed) return {};
	try {
		return JSON.parse(trimmed);
	} catch {
		return { _raw: raw };
	}
}

function readAssistantReasoning(msg: Record<string, unknown>): string {
	for (const key of ['reasoning_content', 'reasoning', 'reasoning_text']) {
		const value = msg[key];
		if (typeof value === 'string' && value.length > 0) return value;
	}
	return '';
}

function convertAssistantMessage(
	msg: Record<string, unknown>,
	toolNamesById: Map<string, string>,
): ModelMessage {
	const parts: AssistantContentPart[] = [];
	const reasoning = readAssistantReasoning(msg);
	if (reasoning) {
		parts.push({ type: 'reasoning', text: reasoning });
	}

	const rawToolCalls = Array.isArray(msg['tool_calls'])
		? msg['tool_calls']
		: [];
	const msgContent = msg['content'];
	if (typeof msgContent === 'string') {
		if (msgContent.length > 0 || rawToolCalls.length === 0) {
			parts.push({ type: 'text', text: msgContent });
		}
	} else if (Array.isArray(msgContent)) {
		for (const item of msgContent) {
			if (!isRecord(item)) continue;
			const itemType = item['type'];
			const itemText = item['text'];
			const itemThinking = item['thinking'];
			if (itemType === 'text' && typeof itemText === 'string') {
				if (itemText.length > 0 || rawToolCalls.length === 0) {
					parts.push({ type: 'text', text: itemText });
				}
			} else if (
				itemType === 'thinking' &&
				typeof itemThinking === 'string' &&
				itemThinking.length > 0
			) {
				parts.push({ type: 'reasoning', text: itemThinking });
			}
		}
	}

	for (const rawTc of rawToolCalls) {
		if (!isRecord(rawTc)) continue;
		const fn = rawTc['function'];
		if (!isRecord(fn)) continue;
		const id = typeof rawTc['id'] === 'string' ? rawTc['id'] : '';
		const name = typeof fn['name'] === 'string' ? fn['name'] : '';
		if (!id || !name) continue;
		toolNamesById.set(id, name);
		parts.push({
			type: 'tool-call',
			toolCallId: id,
			toolName: name,
			input: parseToolArguments(fn['arguments']),
		});
	}

	return {
		role: 'assistant',
		content: parts.length > 0 ? parts : '',
	};
}

function convertToolOutput(content: unknown): ToolResultPart['output'] {
	if (typeof content === 'string') {
		return { type: 'text', value: content };
	}
	if (!Array.isArray(content)) {
		return { type: 'text', value: content == null ? '' : String(content) };
	}

	const items: Extract<ToolResultPart['output'], { type: 'content' }>['value'] =
		[];
	let hasFile = false;
	for (const raw of content) {
		if (!isRecord(raw)) continue;
		const partType = raw['type'];
		const partText = raw['text'];
		if (partType === 'text' && typeof partText === 'string') {
			items.push({ type: 'text', text: partText });
		} else if (partType === 'image_url') {
			const url = extractImageUrl(raw);
			if (!url) continue;
			const dataMatch = DATA_URL_RE.exec(url);
			if (dataMatch?.[1] && dataMatch[2]) {
				hasFile = true;
				items.push({
					type: 'file',
					data: { type: 'data', data: dataMatch[2] },
					mediaType: dataMatch[1],
				});
			} else {
				try {
					hasFile = true;
					items.push({
						type: 'file',
						data: { type: 'url', url: new URL(url) },
						mediaType: 'image/*',
					});
				} catch {
					items.push({ type: 'text', text: `[image: ${url}]` });
				}
			}
		}
	}

	if (hasFile) {
		return { type: 'content', value: items };
	}
	const text = items
		.map((item) => (item.type === 'text' ? item.text : ''))
		.join('\n');
	return { type: 'text', value: text };
}

export interface ConvertedChatMessages {
	instructions?: string;
	messages: ModelMessage[];
	hasSystemInMessages: boolean;
}

export function convertChatMessages(
	rawMessages: ReadonlyArray<Record<string, unknown>>,
): ConvertedChatMessages {
	const leadingInstructions: string[] = [];
	const result: ModelMessage[] = [];
	const toolNamesById = new Map<string, string>();
	let pendingTools: ToolResultPart[] = [];
	let seenNonSystem = false;
	let hasSystemInMessages = false;

	const flushTools = () => {
		if (pendingTools.length === 0) return;
		result.push({ role: 'tool', content: pendingTools });
		pendingTools = [];
	};

	for (const msg of rawMessages) {
		const role = typeof msg['role'] === 'string' ? msg['role'] : '';
		if (role === 'tool') {
			seenNonSystem = true;
			const toolCallId =
				typeof msg['tool_call_id'] === 'string' ? msg['tool_call_id'] : '';
			const explicitName = typeof msg['name'] === 'string' ? msg['name'] : '';
			const toolName =
				explicitName || toolNamesById.get(toolCallId) || 'unknown_tool';
			pendingTools.push({
				type: 'tool-result',
				toolCallId,
				toolName,
				output: convertToolOutput(msg['content']),
			});
			continue;
		}

		flushTools();

		if (role === 'system' || role === 'developer') {
			const text = extractPlainText(msg['content']);
			if (!seenNonSystem) {
				if (text.length > 0) leadingInstructions.push(text);
			} else {
				hasSystemInMessages = true;
				result.push({ role: 'system', content: text });
			}
		} else if (role === 'user') {
			seenNonSystem = true;
			result.push({
				role: 'user',
				content: convertUserContent(msg['content']),
			});
		} else if (role === 'assistant') {
			seenNonSystem = true;
			result.push(convertAssistantMessage(msg, toolNamesById));
		}
	}

	flushTools();
	const instructions =
		leadingInstructions.length > 0
			? leadingInstructions.join('\n\n')
			: undefined;
	return { instructions, messages: result, hasSystemInMessages };
}

export function convertChatTools(
	rawTools: ChatCompletionsRequest['tools'],
): ToolSet | undefined {
	if (!rawTools || rawTools.length === 0) return undefined;
	const tools: ToolSet = {};
	for (const entry of rawTools) {
		const rawSchema =
			entry.function.parameters &&
			Object.keys(entry.function.parameters).length > 0
				? entry.function.parameters
				: { type: 'object', properties: {} };
		tools[entry.function.name] = tool({
			description: entry.function.description,
			inputSchema: jsonSchema(rawSchema as Parameters<typeof jsonSchema>[0]),
		});
	}
	return tools;
}

export function convertChatToolChoice(
	rawChoice: ChatCompletionsRequest['tool_choice'],
): ToolChoice<ToolSet> | undefined {
	if (!rawChoice) return undefined;
	if (typeof rawChoice === 'string') return rawChoice;
	return { type: 'tool', toolName: rawChoice.function.name };
}

export function resolveEffectiveThinking(
	requestedEffort: string | undefined,
	configured: ThinkingLevel,
): ThinkingLevel {
	const trimmed = requestedEffort?.trim().toLowerCase();
	if (!trimmed) return configured;
	if (trimmed === 'none' || trimmed === 'off') return 'off';
	if ((THINKING_LEVELS as readonly string[]).includes(trimmed)) {
		return trimmed as ThinkingLevel;
	}
	return configured;
}
