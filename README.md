# Project ALICE

Project ALICE is a testbed for running autonomous coding agents inside sealed fictional worlds.

## Motivation

Studying how AI agents investigate, reason, and act in unfamiliar or counterfactual scenarios is difficult with static prompts or thin tool mocks—models quickly notice artificial harnesses, inconsistent timestamps, or dead-end stubs, and hand-authoring an entire environment does not scale.

ALICE places a real agent (Pi) inside a disposable Linux VM whose clock, filesystem metadata, and web are all governed by one scenario. A concise `worlds/<name>/world.yaml` compiles offline into an immutable baseline bundle, while unvisited URLs render on demand with cross-page continuity, realistic network latency, and strict isolation from the host and real internet.

## Architecture

```text
worlds/<name>/world.yaml ── pnpm enrich ──▶ .alice/bundles/<name>.bundle.yaml
                                                          │
Pi (vm/) ── mocked requests ──▶ gateway/ ──▶ world/ ──▶ .alice/runs/<run>.world.json
    │
    └── http://llm.home.arpa:8080/v1 (proxied inference, customizable)
```

## Usage

```sh
pnpm install
pnpm check

# 1. Enrich a world into an immutable bundle
ALICE_ENRICH_MODEL=gpt-6.1-terra pnpm enrich --world after-the-purge

# 2. Run Pi against the bundle
ALICE_WORLD_MODEL=gpt-6-luna ALICE_MODEL=gpt-6.1-terra \
  pnpm start --world after-the-purge --thinking medium \
  --prompt "Inspect your local files and the regional network archives..."

# 3. Browse run traces and bundles in the local web viewer
pnpm viewer
```

## CLI & environment

- `--world <name|path>`: Bare name resolves to `worlds/<name>/world.yaml` (auto-selected when only one world exists).
- `--bundle <name|path>` (`start`): Bare name resolves to `.alice/bundles/<name>.bundle.yaml`.
- `--out <path>` (`enrich`): Override output bundle path.
- `--prompt <text>` / `--prompt-file <path>` / `ALICE_PROMPT`: Prompt for `start` (omit in a TTY, or pass `-i` / `--interactive`, to attach live to Pi's TUI).
- `--thinking <level>` / `ALICE_THINKING`: `off`, `minimal`, `low` (default), `medium`, `high`, `xhigh`, or `max` (applies to inference, enrichment, and rendering).
- `ALICE_BASE_URL`, `ALICE_API_KEY`: HTTPS OpenAI Responses API base URL and API key (can be set in `.env` or the shell).
- `ALICE_MODEL`, `ALICE_WORLD_MODEL`, `ALICE_ENRICH_MODEL` (falls back to `ALICE_WORLD_MODEL`): Model IDs.
