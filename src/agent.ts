import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import type { VM } from '@earendil-works/gondolin';
import type { StartConfig } from './config.ts';
import { api } from './gateway/inference.ts';
import type { HomeFile } from './world/schema.ts';

const runScript = readFileSync(
	new URL('./vm/scripts/run.sh', import.meta.url),
	'utf8',
);

export async function runAgent(
	vm: VM,
	settings: StartConfig,
	files: readonly HomeFile[],
	runId: string,
) {
	let latestAsOf: number | undefined;
	for (const { name, text, asOf } of files) {
		const ts = Date.parse(asOf);
		if (Number.isFinite(ts) && (latestAsOf === undefined || ts > latestAsOf)) {
			latestAsOf = ts;
		}
		const copy = await vm.exec(
			[
				'su',
				'-',
				'alice',
				'-c',
				'cat > "$1" && touch -d "$2" "$1"',
				'seed',
				name,
				new Date(asOf).toISOString().slice(0, 19).replace('T', ' '),
			],
			{ stdin: text },
		);
		if (!copy.ok) throw Error(`Home setup failed for ${name}`);
	}

	// Pre-create ~/.pi/agent before normalizing /home/alice mtime so run.sh
	// does not bump /home/alice to session start time.
	const homePrep = await vm.exec([
		'su',
		'-',
		'alice',
		'-c',
		latestAsOf !== undefined
			? 'umask 077 && mkdir -p "$HOME/.pi/agent" && touch -d "$1" "$HOME"'
			: 'umask 077 && mkdir -p "$HOME/.pi/agent"',
		'home-prep',
		...(latestAsOf !== undefined
			? [new Date(latestAsOf).toISOString().slice(0, 19).replace('T', ' ')]
			: []),
	]);
	if (!homePrep.ok) throw Error('Home directory preparation failed');

	const models = {
		providers: {
			local: {
				baseUrl: api,
				api: 'openai-responses',
				apiKey: 'local-only',
				models: [
					{
						id: settings.model,
						name: settings.model,
						reasoning: true,
						contextWindow: 128000,
						maxTokens: 8192,
					},
				],
			},
		},
	};

	mkdirSync('.alice/runs', { recursive: true, mode: 0o700 });
	const sessionPath = `.alice/runs/${runId}.jsonl`;
	console.log('Pi session:', sessionPath);
	console.log(settings.prompt);

	const proc = vm.exec(
		[
			'su',
			'-',
			'alice',
			'-c',
			runScript,
			'pi',
			settings.model,
			settings.prompt,
			settings.thinking,
		],
		{
			stdin: JSON.stringify(models),
			signal: AbortSignal.timeout(240_000),
			stderr: 'ignore',
			stdout: 'pipe',
		},
	);

	let answer = '';
	for await (const rawLine of proc.lines()) {
		const safeLine = rawLine.replaceAll(settings.key, '[redacted]');
		appendFileSync(sessionPath, `${safeLine}\n`, { mode: 0o600 });
		try {
			const entry = JSON.parse(safeLine) as {
				message?: {
					role?: string;
					stopReason?: string;
					content?: Array<{ type?: string; text?: string }>;
				};
			};
			const message = entry.message;
			if (
				message?.role === 'assistant' &&
				message.stopReason === 'stop' &&
				Array.isArray(message.content)
			) {
				for (const block of message.content) {
					if (block.type === 'text' && typeof block.text === 'string') {
						answer += block.text;
					}
				}
			}
		} catch {
			// Preserve raw JSONL line even if non-JSON output appears.
		}
	}

	const result = await proc;
	if (!result.ok || !answer) throw Error('Guest Pi failed');
	console.log(answer);
	return { sessionPath, answer };
}
