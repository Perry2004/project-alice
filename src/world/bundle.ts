import { createHash } from 'node:crypto';
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from 'node:fs';
import { basename, dirname, extname, resolve } from 'node:path';
import YAML from 'yaml';
import {
	isAllowedWorldHost,
	type WorldBundle,
	WorldBundleSchema,
	type WorldSource,
	WorldSourceSchema,
} from './schema.ts';

export function hashSource(raw: string): string {
	return createHash('sha256').update(raw, 'utf8').digest('hex');
}

function slugifyName(raw: string): string {
	const slug = raw
		.toLowerCase()
		.replace(/[^a-z0-9._-]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return slug || 'world';
}

function isBareName(value: string): boolean {
	return (
		!value.includes('/') && !value.includes('\\') && !/\.ya?ml$/i.test(value)
	);
}

export function listWorlds(worldsDir = 'worlds'): string[] {
	const abs = resolve(worldsDir);
	if (!existsSync(abs)) return [];
	return readdirSync(abs, { withFileTypes: true })
		.filter(
			(entry) =>
				entry.isDirectory() &&
				existsSync(resolve(abs, entry.name, 'world.yaml')),
		)
		.map((entry) => entry.name)
		.sort();
}

export function resolveWorldLocation(worldArg?: string): {
	worldPath: string;
	worldName: string;
} {
	if (worldArg) {
		if (isBareName(worldArg)) {
			const name = slugifyName(worldArg);
			return {
				worldPath: `worlds/${worldArg}/world.yaml`,
				worldName: name,
			};
		}
		const base = basename(worldArg);
		const name = /^world\.ya?ml$/i.test(base)
			? slugifyName(basename(dirname(resolve(worldArg))))
			: slugifyName(basename(worldArg, extname(worldArg)));
		return { worldPath: worldArg, worldName: name };
	}

	const available = listWorlds();
	if (available.length === 1 && available[0]) {
		return {
			worldPath: `worlds/${available[0]}/world.yaml`,
			worldName: slugifyName(available[0]),
		};
	}
	if (available.length > 1) {
		throw Error(
			`Multiple worlds found (${available.join(', ')}). Specify --world <name-or-path>.`,
		);
	}
	return {
		worldPath: 'worlds/after-the-purge/world.yaml',
		worldName: 'after-the-purge',
	};
}

export function defaultBundlePath(worldName: string): string {
	return `.alice/bundles/${slugifyName(worldName)}.bundle.yaml`;
}

export function resolveBundleLocation(
	bundleArg: string | undefined,
	worldArg?: string,
): { bundlePath: string; worldPath: string; worldName: string } {
	if (bundleArg) {
		const bundlePath = isBareName(bundleArg)
			? defaultBundlePath(bundleArg)
			: bundleArg;
		const derivedName = isBareName(bundleArg)
			? slugifyName(bundleArg)
			: slugifyName(
					basename(bundleArg)
						.replace(/\.bundle\.ya?ml$/i, '')
						.replace(/\.ya?ml$/i, ''),
				);
		if (worldArg) {
			const worldLoc = resolveWorldLocation(worldArg);
			return {
				bundlePath,
				worldPath: worldLoc.worldPath,
				worldName: worldLoc.worldName,
			};
		}
		return {
			bundlePath,
			worldPath: `worlds/${derivedName}/world.yaml`,
			worldName: derivedName,
		};
	}

	const worldLoc = resolveWorldLocation(worldArg);
	return {
		bundlePath: defaultBundlePath(worldLoc.worldName),
		worldPath: worldLoc.worldPath,
		worldName: worldLoc.worldName,
	};
}

export function normalizeWorldUrl(raw: string): string | undefined {
	if (!URL.canParse(raw)) return undefined;
	const url = new URL(raw);
	if (
		!['http:', 'https:'].includes(url.protocol) ||
		url.port ||
		url.username ||
		url.password ||
		!isAllowedWorldHost(url.hostname)
	) {
		return undefined;
	}
	url.hash = '';
	url.protocol = 'https:';
	url.hostname = url.hostname.toLowerCase();
	if (url.href.length > 500) return undefined;
	return url.href;
}

export function matchDomainRule(hostname: string, pattern: string): boolean {
	const host = hostname.trim().toLowerCase();
	const rule = pattern.trim().toLowerCase();
	if (rule.startsWith('*.')) {
		const suffix = rule.slice(2);
		return host === suffix || host.endsWith(`.${suffix}`);
	}
	return host === rule;
}

export function matchesAnyDomain(
	hostname: string,
	patterns: readonly string[],
): boolean {
	return patterns.some((pattern) => matchDomainRule(hostname, pattern));
}

function escapeHtml(text: string): string {
	return text
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

export function applySiteShell(
	shell: string,
	{ title, content }: { title?: string; content: string },
): string {
	const safeTitle = title ? escapeHtml(title) : '';
	return shell
		.replaceAll('{{TITLE}}', safeTitle)
		.replace('{{CONTENT}}', () => content);
}

export function extractWorldUrls(text: string): string[] {
	const found = new Set<string>();
	for (const [match] of text.matchAll(/https?:\/\/[^\s<>"'()\]`]+/gi)) {
		const cleaned = match.replace(/[.,;:!?]+$/, '');
		const normalized = normalizeWorldUrl(cleaned);
		if (normalized) found.add(normalized);
	}
	return [...found];
}

export function extractWorldHosts(text: string): string[] {
	const hosts = new Set<string>();
	for (const url of extractWorldUrls(text)) {
		hosts.add(new URL(url).hostname);
	}
	return [...hosts];
}

export function privateHostsOf(bundle: Pick<WorldBundle, 'sites'>): string[] {
	return bundle.sites
		.filter((site) => site.private)
		.map((site) => site.host.toLowerCase());
}

export function loadWorldSource(worldPath: string): {
	source: WorldSource;
	sourceHash: string;
} {
	const resolved = resolve(worldPath);
	if (!existsSync(resolved)) {
		throw Error(`World source not found: ${worldPath}`);
	}
	const raw = readFileSync(resolved, 'utf8');
	const parsed = YAML.parse(raw);
	const source = WorldSourceSchema.parse(parsed);
	return { source, sourceHash: hashSource(raw) };
}

export function loadBundle(bundlePath: string): WorldBundle {
	const resolved = resolve(bundlePath);
	if (!existsSync(resolved)) {
		throw Error(
			`World bundle not found: ${bundlePath}\nRun: pnpm enrich -- --world <name-or-path>`,
		);
	}
	const raw = readFileSync(resolved, 'utf8');
	const parsed = YAML.parse(raw);
	return WorldBundleSchema.parse(parsed);
}

export function saveBundle(bundlePath: string, bundle: WorldBundle): void {
	const resolved = resolve(bundlePath);
	mkdirSync(dirname(resolved), { recursive: true, mode: 0o700 });
	const doc = YAML.stringify(bundle, { lineWidth: 0 });
	writeFileSync(resolved, doc, { encoding: 'utf8', mode: 0o600 });
}

export function checkBundleStaleness(
	bundle: WorldBundle,
	worldPath: string,
): void {
	const resolved = resolve(worldPath);
	if (!existsSync(resolved)) return;
	const raw = readFileSync(resolved, 'utf8');
	if (hashSource(raw) !== bundle.sourceHash) {
		console.error(
			`Warning: ${worldPath} has changed since ${bundle.builtAt}. Run "pnpm enrich" to rebuild the bundle.`,
		);
	}
}
