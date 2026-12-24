import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import husky from 'husky';

if (existsSync('.git')) {
	const git = (...args) =>
		execFileSync('git', args, { encoding: 'utf8' }).trim();
	const hooks = git('rev-parse', '--git-path', 'hooks');
	if (
		hooks === '.husky/_' ||
		(hooks === '.git/hooks' &&
			(!existsSync(hooks) ||
				readdirSync(hooks).every((name) => name.endsWith('.sample'))) &&
			!git('config', '--name-only', '--list').match(/^core\.hookspath$/im))
	) {
		const note = husky();
		if (note) console.warn(note);
	} else console.warn('Keeping existing Git hooks; run pnpm check manually.');
}
