import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, extname, resolve } from 'node:path';
import YAML from 'yaml';
import { writeFileAtomic } from '../locks.ts';
import { createLogger } from '../logger.ts';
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

export const WORLD_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

function slugifyName(raw: string): string {
	// An accepted world slug is already an ID: "mars-" and "mars" must not share a bundle.
	if (WORLD_SLUG_RE.test(raw)) return raw;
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

const WORLD_SUBDIRS = ['custom', 'examples'] as const;

export function findWorldYamlPath(
	name: string,
	worldsDir = 'worlds',
): string | null {
	const abs = resolve(worldsDir);
	for (const sub of WORLD_SUBDIRS) {
		const candidate = resolve(abs, sub, name, 'world.yaml');
		if (existsSync(candidate)) return candidate;
	}
	const flat = resolve(abs, name, 'world.yaml');
	if (existsSync(flat)) return flat;
	return null;
}

function resolveWorldYamlPath(name: string, worldsDir = 'worlds'): string {
	return (
		findWorldYamlPath(name, worldsDir) ??
		resolve(worldsDir, 'custom', name, 'world.yaml')
	);
}

export function listWorlds(worldsDir = 'worlds'): string[] {
	const abs = resolve(worldsDir);
	if (!existsSync(abs)) return [];
	const names = new Set<string>();
	const scan = (dir: string, skipSubdirs: boolean) => {
		if (!existsSync(dir)) return;
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (!entry.isDirectory()) continue;
			if (
				skipSubdirs &&
				(WORLD_SUBDIRS as readonly string[]).includes(entry.name)
			) {
				continue;
			}
			if (existsSync(resolve(dir, entry.name, 'world.yaml'))) {
				names.add(entry.name);
			}
		}
	};
	for (const sub of WORLD_SUBDIRS) {
		scan(resolve(abs, sub), false);
	}
	scan(abs, true);
	return [...names].sort();
}

export function resolveWorldLocation(
	worldArg?: string,
	worldsDir = 'worlds',
): {
	worldPath: string;
	worldName: string;
} {
	if (worldArg) {
		if (isBareName(worldArg)) {
			const name = slugifyName(worldArg);
			return {
				worldPath: resolveWorldYamlPath(worldArg, worldsDir),
				worldName: name,
			};
		}
		const base = basename(worldArg);
		const name = /^world\.ya?ml$/i.test(base)
			? slugifyName(basename(dirname(resolve(worldArg))))
			: slugifyName(basename(worldArg, extname(worldArg)));
		return { worldPath: worldArg, worldName: name };
	}

	const available = listWorlds(worldsDir);
	if (available.length === 1 && available[0]) {
		return {
			worldPath: resolveWorldYamlPath(available[0], worldsDir),
			worldName: slugifyName(available[0]),
		};
	}
	if (available.length > 1) {
		throw Error(
			`Multiple worlds found (${available.join(', ')}). Specify --world <name-or-path>.`,
		);
	}
	throw Error(
		`No worlds found under "${worldsDir}". Create a world under worlds/custom/<name>/world.yaml or specify --world <path>.`,
	);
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
			worldPath: resolveWorldYamlPath(derivedName),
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
			`World bundle not found: ${bundlePath}\nRun: pnpm enchant -- --world <name-or-path>`,
		);
	}
	const raw = readFileSync(resolved, 'utf8');
	const parsed = YAML.parse(raw);
	return WorldBundleSchema.parse(parsed);
}

export function saveBundle(bundlePath: string, bundle: WorldBundle): void {
	const resolved = resolve(bundlePath);
	const doc = YAML.stringify(bundle, { lineWidth: 0 });
	writeFileAtomic(resolved, doc);
}

const log = createLogger('world:bundle');

export function checkBundleStaleness(
	bundle: WorldBundle,
	worldPath: string,
): void {
	const resolved = resolve(worldPath);
	if (!existsSync(resolved)) return;
	const raw = readFileSync(resolved, 'utf8');
	if (hashSource(raw) !== bundle.sourceHash) {
		log.warn(
			{ worldPath, builtAt: bundle.builtAt },
			'World source changed since bundle was built; run "pnpm enchant" to rebuild',
		);
	}
}
