# Project ALICE

Project ALICE is a testbed for running autonomous coding agents inside sealed fictional worlds.

## Motivation

Studying how AI agents investigate, reason, and act in unfamiliar or counterfactual scenarios is difficult with static prompts or thin tool mocks—models quickly notice artificial harnesses, inconsistent timestamps, or dead-end stubs, and hand-authoring an entire environment does not scale.

ALICE places a real agent (Pi) inside a disposable Linux VM whose clock, filesystem metadata, and web are all governed by one scenario. A concise `worlds/<name>/world.yaml` compiles offline into an immutable baseline bundle, while unvisited URLs render on demand with cross-page continuity, realistic network latency, and strict isolation from the host and real internet.

## Architecture

```text
worlds/<name>/world.yaml ── enrich ──▶ .alice/bundles/<name>.bundle.yaml
                                                     │
Pi (vm/) ── mocked requests ──▶ gateway/ ──▶ world/ ──▶ .alice/runs/<run>.world.json
    │
    └── http://llm.home.arpa:8080/v1 (proxied inference, customizable)
```

## Usage

```sh
pnpm install
pnpm check

# Start the unified local Web UI (Runs, Worlds, live chat, enrich, Settings)
pnpm start
```

Headless CLI commands are also available:

```sh
# Enrich a world into an immutable bundle (resumes from checkpoint unless --force)
pnpm enrich --world after-the-purge

# Run a single headless prompt against an enriched bundle
pnpm prompt --world after-the-purge --thinking medium \
  --prompt "Inspect your local files and the regional network archives..."
```

## CLI & environment

All settings can be edited from the Web UI's **Settings** dialog (saved to `.env` with mode `0600`) or passed via CLI/env:

- `--world <name|path>`: Bare name resolves to `worlds/<name>/world.yaml` (auto-selected when only one world exists).
- `--bundle <name|path>` (`prompt`): Bare name resolves to `.alice/bundles/<name>.bundle.yaml`.
- `--out <path>` (`enrich`): Override output bundle path.
- `-f, --force` (`enrich`): Discard any saved enrichment checkpoint and rebuild from scratch.
- `--prompt <text>` / `--prompt-file <path>` / `ALICE_PROMPT`: Prompt for `pnpm prompt`.
- `--thinking <level>` / `ALICE_THINKING`: `off`, `minimal`, `low` (default), `medium`, `high`, `xhigh`, or `max`.
- `ALICE_BASE_URL`, `ALICE_API_KEY`: HTTPS OpenAI Responses API base URL and API key.
- `ALICE_MODEL`, `ALICE_WORLD_MODEL`, `ALICE_ENRICH_MODEL`, `ALICE_DECISION_MODEL`: Model IDs (set explicitly; no implicit cross-model fallbacks).
- `ALICE_DECISION_URL`, `ALICE_DECISION_API_KEY`: Optional separate endpoint/key for the lightweight routing classifier.
