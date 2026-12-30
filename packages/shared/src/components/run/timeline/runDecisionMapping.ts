import type { DecisionRecord, ToolBlock } from '../../../lib/types.ts';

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
		let bestScore = 0;
		const candidates: ToolBlock[] = [];
		for (const tool of toolBlocks) {
			const score = scorePersistedToolUrlMatch(d.url, tool);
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
