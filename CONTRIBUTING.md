# Contributing to Project ALICE

Thanks for your interest in contributing to Project ALICE!

## Issues & Ideas

- Open a [GitHub Issue](https://github.com/Perry2004/project-alice/issues) to report bugs, share new worlds, or propose features.
- For larger changes or architecture updates, open an issue first so we can align before implementing.

## Local Setup

Set up the `pnpm` repository and `husky` pre-commit hooks:

```sh
pnpm install
pnpm check
```

## Pull Requests

- Use a semantic branch name (`feat/...`, `fix/...`, `docs/...`, `chore/...`, etc.) off `main`.
- Keep PRs focused, use conventional commit titles, and update `CHANGELOG.md` under `Unreleased` for user-facing changes.
- Make sure `pnpm check` passes before opening a PR.
