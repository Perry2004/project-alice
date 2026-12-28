# Server Subsystem (`src/server/`)

The local HTTP/SSE server powers the Project ALICE Web UI (`viewer/`). It is built on [Hono](https://hono.dev/) (`@hono/node-server`), runs as a single local process alongside Vite in dev or serves the built UI, and manages all `.alice/` persistence, live VM chat sessions, and background world enchantment jobs.

## Persistence Layout (`.alice/`)

- `.alice/bundles/<world>.bundle.yaml` -- Compiled immutable world bundle.
- `.alice/bundles/<world>.enchant.jsonl` -- Full Builder/Reviewer enchantment trace.
- `.alice/bundles/<world>.checkpoint.json` -- Resumable enchantment checkpoint (deleted on completion).
- `.alice/runs/<runId>.jsonl` -- Append-only run event log (session metadata, user prompts, thinking, assistant messages, tool executions).
- `.alice/runs/<runId>.world.json` -- Runtime world state snapshot (cached/generated/augmented pages and visit log).
