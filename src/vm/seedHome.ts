import type { ExecOptions, VM } from '@earendil-works/gondolin';
import type { StartConfig } from '../config.ts';
import { type HomeFile, isHomeDir } from '../world/schema.ts';
import { formatTouchDate } from './normalize.ts';
import { WEB_SEARCH_EXTENSION_SOURCE } from './webSearchExtension.ts';

export const execAsUser = (
	vm: VM,
	username: string,
	script: string,
	name: string,
	args: string[],
	options?: ExecOptions,
) => vm.exec(['su', '-', username, '-c', script, name, ...args], options);

function buildModelsJson(
	settings: Pick<StartConfig, 'inferenceUrl' | 'modelAlias'>,
	gatewayApiKey: string,
) {
	return {
		providers: {
			local: {
				baseUrl: settings.inferenceUrl,
				api: 'openai-completions',
				apiKey: gatewayApiKey,
				models: [
					{
						id: settings.modelAlias,
						name: settings.modelAlias,
						reasoning: true,
						contextWindow: 128000,
						maxTokens: 8192,
						compat: {
							supportsReasoningEffort: true,
							supportsDeveloperRole: false,
							supportsStore: false,
							supportsUsageInStreaming: true,
							supportsFinishReason: true,
							maxTokensField: 'max_completion_tokens',
						},
					},
				],
			},
		},
	};
}

function recordAncestorMtimes(
	mtimes: Map<string, number>,
	relativePath: string,
	ts: number,
): void {
	const parts = relativePath.split('/');
	for (let i = 1; i < parts.length; i++) {
		const dir = parts.slice(0, i).join('/');
		const prev = mtimes.get(dir);
		if (prev === undefined || ts > prev) {
			mtimes.set(dir, ts);
		}
	}
}

export async function seedHome(
	vm: VM,
	settings: Pick<StartConfig, 'inferenceUrl' | 'modelAlias' | 'username'>,
	files: readonly HomeFile[],
	options?: {
		resume?: boolean;
		searchEnabled?: boolean;
		gatewayApiKey?: string;
	},
): Promise<void> {
	const resume = Boolean(options?.resume);
	const searchEnabled = options?.searchEnabled !== false;
	const gatewayApiKey = options?.gatewayApiKey?.trim();
	if (!gatewayApiKey) {
		throw Error('Gateway API key is required to seed guest home');
	}
	let latestAsOf: number | undefined;
	const explicitDirMtimes = new Map<string, number>();
	const implicitDirMtimes = new Map<string, number>();

	if (!resume) {
		for (const { name, text, asOf } of files) {
			const ts = Date.parse(asOf);
			if (
				Number.isFinite(ts) &&
				(latestAsOf === undefined || ts > latestAsOf)
			) {
				latestAsOf = ts;
			}
			if (isHomeDir(name)) {
				const cleanDir = name.slice(0, -1);
				const mkdir = await execAsUser(
					vm,
					settings.username,
					'mkdir -p -- "$HOME/$1"',
					'seed-dir',
					[cleanDir],
				);
				if (!mkdir.ok) throw Error(`Home setup failed for ${name}`);
				if (Number.isFinite(ts)) {
					explicitDirMtimes.set(cleanDir, ts);
					recordAncestorMtimes(implicitDirMtimes, cleanDir, ts);
				}
			} else {
				const copy = await execAsUser(
					vm,
					settings.username,
					'p="$HOME/$1"; mkdir -p -- "$(dirname -- "$p")" && cat > "$p" && touch -d "$2" -- "$p"',
					'seed',
					[name, formatTouchDate(asOf)],
					{ stdin: text },
				);
				if (!copy.ok) throw Error(`Home setup failed for ${name}`);
				if (Number.isFinite(ts)) {
					recordAncestorMtimes(implicitDirMtimes, name, ts);
				}
			}
		}
	}

	const models = buildModelsJson(settings, gatewayApiKey);

	// Always ensure ~/.pi/{agent,sessions} and models.json exist after seeding
	// so ALICE's inference proxy routing takes precedence over any world files.
	const homePrep = await execAsUser(
		vm,
		settings.username,
		'umask 077 && mkdir -p "$HOME/.pi/agent" "$HOME/.pi/sessions" && chmod go-rwx "$HOME/.pi" "$HOME/.pi/agent" && cat > "$HOME/.pi/agent/models.json"',
		'home-prep',
		[],
		{ stdin: JSON.stringify(models) },
	);
	if (!homePrep.ok) throw Error('Home directory preparation failed');

	if (searchEnabled) {
		const extPrep = await execAsUser(
			vm,
			settings.username,
			'umask 077 && mkdir -p "$HOME/.pi/agent/extensions" && chmod go-rwx "$HOME/.pi/agent/extensions" && cat > "$HOME/.pi/agent/extensions/web-search.ts"',
			'home-search-ext',
			[],
			{ stdin: WEB_SEARCH_EXTENSION_SOURCE },
		);
		if (!extPrep.ok) throw Error('Web search extension setup failed');
	} else {
		const extClean = await execAsUser(
			vm,
			settings.username,
			'rm -f "$HOME/.pi/agent/extensions/web-search.ts"',
			'home-search-clean',
			[],
		);
		if (!extClean.ok) throw Error('Web search extension cleanup failed');
	}

	// Normalize directory mtimes deepest-first after all files and ~/.pi/ are
	// written so child creation does not clobber parent directory timestamps.
	if (!resume) {
		const dirMtimes = new Map(implicitDirMtimes);
		for (const [dir, ts] of explicitDirMtimes) {
			dirMtimes.set(dir, ts);
		}
		const sortedDirs = [...dirMtimes.entries()].sort(([a], [b]) => {
			const depthDiff = b.split('/').length - a.split('/').length;
			return depthDiff !== 0 ? depthDiff : a.localeCompare(b);
		});
		const touchArgs: string[] = [];
		for (const [dir, ts] of sortedDirs) {
			touchArgs.push(dir, formatTouchDate(ts));
		}
		if (latestAsOf !== undefined) {
			touchArgs.push('.', formatTouchDate(latestAsOf));
		}
		if (touchArgs.length > 0) {
			const touchDirs = await execAsUser(
				vm,
				settings.username,
				'while [ "$#" -ge 2 ]; do touch -d "$2" -- "$HOME/$1" || exit 1; shift 2; done',
				'home-touch',
				touchArgs,
			);
			if (!touchDirs.ok) throw Error('Home directory timestamp setup failed');
		}
	}
}
