# Project ALICE

Project ALICE is a testbed for running autonomous coding agents inside sealed fictional worlds.

## Motivation

Studying how AI agents investigate, reason, and act in unfamiliar or counterfactual scenarios is difficult with static prompts or thin tool mocks—models quickly notice artificial harnesses, inconsistent timestamps, or dead-end stubs, and hand-authoring an entire environment does not scale.

ALICE places a real agent (Pi) inside a disposable Linux VM whose clock, filesystem metadata, and web are all governed by one scenario. A concise `worlds/{examples,custom}/<name>/world.yaml` compiles offline into an immutable baseline bundle, while unvisited URLs render on demand with cross-page continuity, realistic network latency, and strict isolation from the host and real internet.

## Architecture

```text
worlds/{examples,custom}/<name>/world.yaml ── pnpm enchant ──▶ .alice/bundles/<name>.bundle.yaml
                                                                             │
Pi (vm/) ── mocked requests ──▶ gateway/ ──▶ world/ ──▶ .alice/runs/<runId>/world.json
    │
    └── http://llm.home.arpa:8080/v1 (proxied inference, customizable)
```

## Usage

```sh
pnpm install
pnpm check

# 1. Enchant a world into an immutable bundle
ALICE_ENCHANT_MODEL=gpt-6.1-terra pnpm enchant --world after-the-purge

# 2. Run Pi headlessly against the bundle
ALICE_WORLD_MODEL=gpt-6-luna ALICE_MODEL=gpt-6.1-terra \
  pnpm prompt --world after-the-purge --thinking medium \
  --prompt "Inspect your local files and the regional network archives..."

# 3. Launch the local web UI (viewer + API server)
pnpm start
```

## CLI & environment

- `--world <name|path>`: Bare name resolves to `worlds/{examples,custom}/<name>/world.yaml`.
- `--bundle <name|path>` (`prompt`): Bare name resolves to `.alice/bundles/<name>.bundle.yaml`.
- `--out <path>` (`enchant`): Override output bundle path.
- `--prompt <text>` / `--prompt-file <path>` / `ALICE_PROMPT`: Prompt for headless `prompt` runs.
- `--resume <runId>` / `--rerun <runId>` (`prompt`): Resume an ended run in-place (optionally with `--time <offset-or-iso>` and `--time-note <text>`) or start a fresh run with its configuration.
- `--thinking <level>` / `ALICE_THINKING`: `off`, `minimal`, `low` (default), `medium`, `high`, `xhigh`, or `max` (applies to inference, enchantment, and rendering).
- `ALICE_BASE_URL`, `ALICE_API_KEY`: HTTPS OpenAI Responses API base URL and API key (can be set in `.env` or the shell).
- `ALICE_MODEL`, `ALICE_WORLD_MODEL`, `ALICE_ENCHANT_MODEL`, `ALICE_DECISION_MODEL`: Model IDs.
- `ALICE_VM_IDLE_TIMEOUT_MS`: Auto-shutdown timeout for idle VMs in the web UI (default `900000` / 15m; `<= 0` disables).
