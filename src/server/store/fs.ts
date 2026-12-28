import { readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SAFE_ID_RE = /^[a-zA-Z0-9._-]+$/;

export const REPO_ROOT = process.env['ALICE_REPO_ROOT']
	? resolve(process.env['ALICE_REPO_ROOT'])
	: resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

export const isFile = (path: string) =>
	statSync(path, { throwIfNoEntry: false })?.isFile() === true &&
	realpathSync(path) === path;

export const validId = (id: string) =>
	id !== '.' && id !== '..' && SAFE_ID_RE.test(id);

export function listIds(dir: string, suffix: string): string[] {
	if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
	return readdirSync(dir)
		.filter((f) => f.endsWith(suffix))
		.map((f) => f.slice(0, -suffix.length))
		.filter((id) => validId(id) && isFile(resolve(dir, `${id}${suffix}`)));
}

export interface RawJsonlEntry {
	type?: string;
	timestamp?: string;
	modelId?: string;
	thinkingLevel?: string;
	message?: {
		role?: string;
		model?: string;
		thinkingLevel?: string;
		content?: unknown;
		usage?: { totalTokens?: number; reasoning?: number };
	};
}

export function parseJsonlLines(raw: string): RawJsonlEntry[] {
	const entries: RawJsonlEntry[] = [];
	for (const line of raw.split('\n')) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		try {
			const entry = JSON.parse(trimmed);
			if (typeof entry?.type === 'string') entries.push(entry);
		} catch {
			// Skip malformed line gracefully
		}
	}
	return entries;
}
