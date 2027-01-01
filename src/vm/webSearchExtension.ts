export const WEB_SEARCH_EXTENSION_REL_PATH =
	'.pi/agent/extensions/web-search.ts';

// Neutral Pi extension injected into ~/.pi/agent/extensions/web-search.ts when
// routing.search is enabled. Kept completely generic with no host/runtime cues.
export const WEB_SEARCH_EXTENSION_SOURCE = `import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from '@sinclair/typebox';

const SEARCH_ENDPOINT = 'http://search.home.arpa/search';
const SEARCH_TIMEOUT_MS = 120_000;

export default function (pi: ExtensionAPI) {
	pi.registerTool({
		name: 'web_search',
		label: 'Web Search',
		description:
			'Search the web for information on a topic and return a JSON object with a synthesized summary and structured sources (title, url, optional published_date, and snippet).',
		promptSnippet:
			'Search the web and return a JSON summary with structured sources (optionally filtered to a domain)',
		parameters: Type.Object({
			query: Type.String({
				description: 'Search query string.',
			}),
			domain: Type.Optional(
				Type.String({
					description:
						'Optional domain to prioritize or restrict search results (e.g. example.com).',
				}),
			),
		}),
		async execute(_toolCallId, params, signal, _onUpdate, ctx) {
			const query = params.query.trim();
			if (!query) {
				throw new Error('Search query cannot be empty.');
			}
			const domain =
				typeof params.domain === 'string' && params.domain.trim()
					? params.domain.trim()
					: undefined;
			const provider = ctx.model?.provider ?? 'local';
			const apiKey = await ctx.modelRegistry.getApiKeyForProvider(provider);
			if (!apiKey) {
				throw new Error('Web search credentials are not configured.');
			}
			const timeoutSignal = AbortSignal.timeout(SEARCH_TIMEOUT_MS);
			const requestSignal = signal
				? AbortSignal.any([signal, timeoutSignal])
				: timeoutSignal;

			let response: Response;
			try {
				response = await fetch(SEARCH_ENDPOINT, {
					method: 'POST',
					headers: {
						'content-type': 'application/json',
						authorization: \`Bearer \${apiKey}\`,
					},
					body: JSON.stringify(domain ? { query, domain } : { query }),
					signal: requestSignal,
				});
			} catch (err) {
				if (signal?.aborted) {
					throw new Error('Web search cancelled.');
				}
				if (timeoutSignal.aborted) {
					throw new Error('Web search timed out.');
				}
				const detail = err instanceof Error ? err.message : String(err);
				throw new Error(\`Web search request failed: \${detail}\`);
			}

			const rawText = await response.text();
			let parsed:
				| { summary?: unknown; sources?: unknown; error?: unknown }
				| undefined;
			try {
				parsed = JSON.parse(rawText) as {
					summary?: unknown;
					sources?: unknown;
					error?: unknown;
				};
			} catch {
				parsed = undefined;
			}

			if (!response.ok) {
				const errMsg =
					typeof parsed?.error === 'string' && parsed.error.trim()
						? parsed.error.trim()
						: \`Web search failed (HTTP \${response.status}).\`;
				throw new Error(errMsg);
			}

			const summary =
				typeof parsed?.summary === 'string' && parsed.summary.trim()
					? parsed.summary.trim()
					: rawText.trim() || 'No results found.';
			const sources = Array.isArray(parsed?.sources)
				? parsed.sources
						.filter(
							(item): item is Record<string, unknown> =>
								typeof item === 'object' && item !== null,
						)
						.map((item) => {
							const title =
								typeof item.title === 'string' ? item.title.trim() : '';
							const url = typeof item.url === 'string' ? item.url.trim() : '';
							const snippet =
								typeof item.snippet === 'string' ? item.snippet.trim() : '';
							const publishedDate =
								typeof item.published_date === 'string' &&
								item.published_date.trim()
									? item.published_date.trim()
									: undefined;
							if (!url) return undefined;
							return {
								title,
								url,
								...(publishedDate ? { published_date: publishedDate } : {}),
								snippet,
							};
						})
						.filter((item): item is NonNullable<typeof item> => item !== undefined)
				: [];

			return {
				content: [
					{
						type: 'text',
						text: JSON.stringify({ summary, sources }, null, 2),
					},
				],
				details: undefined,
			};
		},
	});
}
`;
