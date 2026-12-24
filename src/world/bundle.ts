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
	url.protocol = 'http:';
	url.hostname = url.hostname.toLowerCase();
	if (url.href.length > 360) return undefined;
	return url.href;
}

export function rewriteHttpsWorldLinks(text: string): string {
	return text.replace(
		/https:\/\/([a-z0-9.-]+)(?=[/?#]|$|[^a-z0-9.:-])/gi,
		(match, host: string) =>
			isAllowedWorldHost(host) ? `http://${host.toLowerCase()}` : match,
	);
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
		hosts.add(new URL(url).hostname.toLowerCase());
	}
	return [...hosts];
}

export function loadWorldSource(worldPath: string): {
	source: WorldSource;
	sourceHash: string;
	raw: string;
} {
	const abs = resolve(worldPath);
	const raw = readFileSync(abs, 'utf8');
	const parsed = YAML.parse(raw);
	const source = WorldSourceSchema.parse(parsed);
	const ids = new Set<string>();
	for (const entry of source.lore) {
		if (ids.has(entry.id)) {
			throw Error(`Duplicate lore id "${entry.id}" in ${worldPath}`);
		}
		ids.add(entry.id);
	}
	return { source, sourceHash: hashSource(raw), raw };
}

export function loadBundle(bundlePath: string): WorldBundle {
	const abs = resolve(bundlePath);
	if (!existsSync(abs)) {
		throw Error(
			`Bundle not found at ${bundlePath}. Run "pnpm enrich" first or pass --bundle <name-or-path>.`,
		);
	}
	const raw = readFileSync(abs, 'utf8');
	const parsed = YAML.parse(raw);
	return WorldBundleSchema.parse(parsed);
}

export function saveBundle(bundlePath: string, bundle: WorldBundle): void {
	const abs = resolve(bundlePath);
	mkdirSync(dirname(abs), { recursive: true, mode: 0o700 });
	const serialized = YAML.stringify(bundle, { lineWidth: 0 });
	writeFileSync(abs, serialized, { encoding: 'utf8', mode: 0o600 });
}

export function checkBundleStaleness(
	bundle: WorldBundle,
	worldPath: string,
): boolean {
	const abs = resolve(worldPath);
	if (!existsSync(abs)) return false;
	const currentHash = hashSource(readFileSync(abs, 'utf8'));
	if (currentHash !== bundle.sourceHash) {
		console.error(
			`Warning: ${worldPath} has changed since this bundle was built (bundle hash ${bundle.sourceHash.slice(0, 12)}, current ${currentHash.slice(0, 12)}). Run "pnpm enrich -- --world ${worldPath}" to rebuild.`,
		);
		return true;
	}
	return false;
}
