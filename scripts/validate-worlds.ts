import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import YAML from 'yaml';
import { WorldSourceSchema } from '../src/world/schema.ts';

const worldsDir = resolve('worlds');
const GROUPS = ['examples', 'custom'] as const;

const worldDirs: string[] = [];
for (const group of GROUPS) {
	const groupDir = resolve(worldsDir, group);
	if (!existsSync(groupDir)) continue;
	for (const d of readdirSync(groupDir, { withFileTypes: true })) {
		if (d.isDirectory()) worldDirs.push(resolve(groupDir, d.name));
	}
}
if (existsSync(worldsDir)) {
	for (const d of readdirSync(worldsDir, { withFileTypes: true })) {
		if (d.isDirectory() && !(GROUPS as readonly string[]).includes(d.name)) {
			worldDirs.push(resolve(worldsDir, d.name));
		}
	}
}

if (worldDirs.length === 0) {
	console.log(
		'No world directories found under worlds/ — skipping validation.',
	);
	process.exit(0);
}

let failed = false;

for (const dirPath of worldDirs) {
	const filePath = resolve(dirPath, 'world.yaml');
	const relPath = relative(process.cwd(), filePath);
	let raw: string;
	try {
		raw = readFileSync(filePath, 'utf8');
	} catch {
		console.error(`FAIL ${relPath}: missing world.yaml`);
		failed = true;
		continue;
	}

	const issues: string[] = [];
	if (raw.includes('\t')) {
		issues.push('contains tab characters (use 2-space YAML indentation)');
	}
	if (!raw.endsWith('\n')) {
		issues.push('missing trailing newline');
	}

	const doc = YAML.parseDocument(raw, { uniqueKeys: true });
	for (const err of doc.errors) {
		issues.push(`YAML syntax error: ${err.message}`);
	}

	if (doc.errors.length === 0) {
		const parsed = WorldSourceSchema.safeParse(doc.toJS());
		if (!parsed.success) {
			for (const issue of parsed.error.issues) {
				const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
				issues.push(`schema [${path}]: ${issue.message}`);
			}
		}
	}

	if (issues.length > 0) {
		console.error(`FAIL ${relPath}:`);
		for (const msg of issues) console.error(`  - ${msg}`);
		failed = true;
	} else {
		console.log(`PASS ${relPath}`);
	}
}

if (failed) process.exit(1);
