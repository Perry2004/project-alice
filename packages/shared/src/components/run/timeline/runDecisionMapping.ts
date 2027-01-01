import type {
	DecisionRecord,
	RunTrace,
	ToolBlock,
} from '../../../lib/types.ts';

export function groupDecisionsByTurn(
	decisions: NonNullable<RunTrace['worldState']>['decisions'],
	turns: RunTrace['turns'],
) {
	const map = new Map<number, typeof decisions>();
	if (decisions.length === 0 || turns.length === 0) return map;

	const turnsWithTs = turns.map((turn) => ({
		index: turn.index,
		ts: turn.timestamp ? Date.parse(turn.timestamp) : Number.NaN,
	}));

	for (const d of decisions) {
		let targetIndex = d.turnIndex;
		if (targetIndex === undefined) {
			const ts = Date.parse(d.at);
			targetIndex = turnsWithTs[0]?.index ?? 1;
			if (!Number.isNaN(ts)) {
				for (const t of turnsWithTs) {
					if (!Number.isNaN(t.ts) && t.ts <= ts) {
						targetIndex = t.index;
					}
				}
			}
		}
		const bucket = map.get(targetIndex);
		if (bucket) bucket.push(d);
		else map.set(targetIndex, [d]);
	}
	return map;
}

function scorePersistedToolUrlMatch(urlStr: string, tool: ToolBlock): number {
	const argText =
		typeof tool.arguments.command === 'string'
			? tool.arguments.command
			: `${tool.summary} ${JSON.stringify(tool.arguments)}`;
	const trimmedUrl = urlStr.replace(/\/+$/, '');
	if (
		argText.includes(urlStr) ||
		(trimmedUrl && argText.includes(trimmedUrl))
	) {
		return 4;
	}
	try {
		const parsed = new URL(urlStr);
		const hostPath = `${parsed.host}${parsed.pathname}`.replace(/\/+$/, '');
		if (parsed.pathname !== '/' && argText.includes(hostPath)) {
			return 3;
		}
		if (argText.includes(parsed.host)) {
			return 2;
		}
	} catch {
		// ignore invalid url
	}
	if (tool.result?.rawText) {
		if (
			tool.result.rawText.includes(urlStr) ||
			(trimmedUrl && tool.result.rawText.includes(trimmedUrl))
		) {
			return 1;
		}
	}
	return 0;
}

function scorePersistedSearchToolMatch(
	urlStr: string,
	tool: ToolBlock,
): number {
	if (tool.name !== 'web_search') return 0;
	try {
		const parsed = new URL(urlStr);
		const q = parsed.searchParams.get('q')?.trim().toLowerCase() ?? '';
		const domain =
			parsed.searchParams.get('domain')?.trim().toLowerCase() ?? '';
		const toolQuery =
			typeof tool.arguments.query === 'string'
				? tool.arguments.query.replace(/\s+/g, ' ').trim().toLowerCase()
				: '';
		const toolDomain =
			typeof tool.arguments.domain === 'string'
				? tool.arguments.domain
						.trim()
						.toLowerCase()
						.replace(/^www\./, '')
				: '';
		if (q && toolQuery === q) {
			if (!domain && !toolDomain) return 4;
			if (domain && toolDomain === domain) return 4;
			return 3;
		}
		if (q && toolQuery && (toolQuery.includes(q) || q.includes(toolQuery))) {
			return 2;
		}
	} catch {
		// ignore invalid url
	}
	return 1;
}

export function mapTurnDecisionsToTools(
	toolBlocks: ToolBlock[],
	decisions: DecisionRecord[],
): {
	byToolId: Map<string, DecisionRecord[]>;
	unmapped: DecisionRecord[];
} {
	const byToolId = new Map<string, DecisionRecord[]>();
	const unmapped: DecisionRecord[] = [];
	if (decisions.length === 0) return { byToolId, unmapped };

	if (toolBlocks.length === 0) {
		return { byToolId, unmapped: decisions };
	}

	const claimedUrlsByTool = new Map<string, Set<string>>();
	const assign = (toolId: string, d: DecisionRecord) => {
		const list = byToolId.get(toolId);
		if (list) list.push(d);
		else byToolId.set(toolId, [d]);
		let claimed = claimedUrlsByTool.get(toolId);
		if (!claimed) {
			claimed = new Set();
			claimedUrlsByTool.set(toolId, claimed);
		}
		claimed.add(d.url);
	};

	for (const d of decisions) {
		const isSearch = d.method.toUpperCase() === 'SEARCH';
		let bestScore = 0;
		const candidates: ToolBlock[] = [];
		for (const tool of toolBlocks) {
			const score = isSearch
				? scorePersistedSearchToolMatch(d.url, tool)
				: scorePersistedToolUrlMatch(d.url, tool);
			if (score > bestScore) {
				bestScore = score;
				candidates.length = 0;
				candidates.push(tool);
			} else if (score > 0 && score === bestScore) {
				candidates.push(tool);
			}
		}
		if (candidates.length > 0) {
			const unclaimed = candidates.find(
				(t) => !claimedUrlsByTool.get(t.id)?.has(d.url),
			);
			const chosen = unclaimed ?? candidates[0];
			if (chosen) assign(chosen.id, d);
		} else if (toolBlocks.length === 1 && toolBlocks[0]) {
			assign(toolBlocks[0].id, d);
		} else {
			unmapped.push(d);
		}
	}
	return { byToolId, unmapped };
}
