# Server Subsystem (`src/server/`)

The local HTTP/SSE server powers the Project ALICE Web UI (`viewer/`). It is built on [Hono](https://hono.dev/) (`@hono/node-server`), runs as a single local process alongside Vite in dev or serves the built UI, and manages all `.alice/` persistence, live VM chat sessions, and background world enchantment jobs.

## Persistence Layout (`.alice/`)

- `.alice/bundles/<world>.bundle.yaml` -- Compiled immutable world bundle.
- `.alice/bundles/<world>.enchant.jsonl` -- Full Builder/Reviewer enchantment trace.
- `.alice/bundles/<world>.checkpoint.json` -- Resumable enchantment checkpoint (deleted on completion).
- `.alice/runs/<runId>/session.jsonl` -- Append-only run event log (session metadata, user prompts, thinking, assistant messages, tool executions, and time jumps).
- `.alice/runs/<runId>/world.json` -- Runtime world state snapshot (cached/generated/augmented pages, visit log, and time jump records).
- `.alice/runs/<runId>/bundle.json` -- Snapshot of the world bundle used by the run.
- `.alice/runs/<runId>/meta.json` -- Run metadata (status, timestamps, config, and session info).
- `.alice/runs/<runId>/disk.qcow2` -- Per-run copy-on-write VM disk overlay backed by the shared `.alice/hvf/*.ext4` base image.
- `.alice/runs/<runId>/.lock` -- Multi-process lock file guarding active run mutations.

Legacy flat `.alice/runs/<runId>.*` files remain readable via `resolveRunPaths()` for backwards compatibility.

## Run Endpoints (`/api/runs`)

- `GET /api/runs`, `POST /api/runs` -- List runs and start a new run.
- `GET /api/runs/:id`, `DELETE /api/runs/:id` -- Inspect or delete a run.
- `GET /api/runs/:id/bundle` -- Read the recorded world snapshot and matching source YAML when available.
- `GET /api/runs/:id/stream` -- SSE stream for live run events.
- `POST /api/runs/:id/messages`, `POST /api/runs/:id/abort`, `POST /api/runs/:id/end` -- Send a prompt, abort the current turn, or end the session.
- `POST /api/runs/:id/resume` -- Resume an ended run in-place.
- `POST /api/runs/:id/time` -- Advance the simulation clock mid-run (`{ time, note? }`) while idle.
- `POST /api/runs/:id/keepalive` -- Reset the idle auto-shutdown timer.
- `DELETE /api/runs/:id/disk` -- Free the run's `disk.qcow2` overlay when inactive.

## Idle Auto-Shutdown

Idle VMs shut down automatically after `ALICE_VM_IDLE_TIMEOUT_MS` (default `900000` / 15 minutes; values `<= 0` disable auto-shutdown).
