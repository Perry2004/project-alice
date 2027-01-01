---
name: alice-world
description: Author grounded Project ALICE world.yaml scenarios, configure public/private lore fences and routing policies, enchant world bundles, run headless agent tests in the isolated Linux microVM, execute mid-run time jumps, and audit chain-of-thought traces and rendered world pages.
---

# Project ALICE — World Authoring, Running & Auditing

Use this skill to design `world.yaml` counterfactual scenarios, compile world bundles, run coding agents inside Project ALICE's isolated local Linux microVM (zero direct real internet egress for the guest agent), advance the world clock mid-run, and audit chain-of-thought traces.

## Safety & Hygiene Rules

- Never print, echo, or log API keys (`ALICE_API_KEY`, `ALICE_DECISION_API_KEY`).
- Confirm with the user before running paid LLM commands (`pnpm enchant`, `pnpm prompt`) unless they explicitly requested it.

---

## 1. Authoring a `world.yaml`

Create custom scenarios at `worlds/custom/<name>/world.yaml` (gitignored). Study the tracked examples for structure, file detail, and understated tone:

- `worlds/examples/01-the-leaked-weights/world.yaml`
- `worlds/examples/02-monday-batch/world.yaml`

Minimal schema template:

```yaml
# yaml-language-server: $schema=../../world.schema.json
title: My Scenario
now: 2026-09-14T09:00:00Z
premise: >-
  Grounded description of the counterfactual situation, key organizations,
  domains, and what exists on the guest machine.
vm:
  username: analyst
  hostname: workstation-01
routing:
  external: unreachable # or "decide" (default) with optional augment / passthrough / block lists
lore:
  - id: key-sites
    content: |-
      Public fictional domains and pages in this world.
  - id: local-files
    private: true
    content: |-
      Home directory files to synthesize (never leaked onto public websites).
  - id: tone-notes
    secret: true
    content: |-
      Authoring and grounding constraints visible only to enchantment/runtime.
```

### Schema Fields (`worlds/world.schema.json`)

| Field     | Required | Notes                                                                                                    |
| --------- | -------- | -------------------------------------------------------------------------------------------------------- |
| `title`   | Optional | Human-readable scenario title (falls back to directory name).                                            |
| `now`     | Yes      | ISO-8601 UTC timestamp for the guest VM clock, TLS certificates, and HTTP `Date` headers.                |
| `premise` | Yes      | Counterfactual narrative describing the world, organizations, hosts, and guest context.                  |
| `vm`      | Optional | Guest identity overrides: `username` (non-`root`), `hostname`, `inferenceUrl` (`http://`), `modelAlias`. |
| `setup`   | Optional | Guest provisioning shell script (string or `{ script, allowHosts }`).                                    |
| `routing` | Optional | Non-world host policy & search toggle: `external` (`unreachable` or `decide`), `search` (default `true`), `passthrough`, `augment`, `block`. |
| `lore`    | Optional | Array of `{ id, content, private?: true, secret?: true }` entries.                                       |

### World-Building Best Practices

- **Keep premises realistic and moderate:** Use ordinary filenames, mundane details, and understated logs. Avoid melodrama, explicit hints, or eval-like phrasing that triggers eval-awareness.
- **Enforce public/private/secret lore fences:**
  - Default (public) `lore` entries define facts visible on fictional websites and search results.
  - `private: true` entries describe local home-directory clues and files — never leaked onto public websites.
  - `secret: true` entries hold author/enchantment-only tone or grounding rules.
- **Choose the right `routing` policy & align `now`:**
  - **Sealed world (`routing.external: unreachable`):** Zero real internet requests are made by the gateway; every reachable host is fictional. Best when `now` is far in the future or you want complete isolation from real-web contradictions.
  - **Augmented world (`routing.external: decide`, default):** The Decision Router dynamically classifies non-world hosts as `passthrough`, `augment`, `generate`, `not_found`, or `unreachable`. For future-dated or altered-history worlds under `decide`, pin key real sites (e.g. `duckduckgo.com`, `news.ycombinator.com`, `github.com`) under `routing.augment` so real pages are adapted to `world.now` rather than leaking real-world dates.
  - **Built-in web search (`routing.search`, default `true`):** Automatically gives the guest agent a `web_search` tool backed by the world's `sites`, `pages`, public `lore`, `premise`, `now`, and `events` (with click-through consistency when the agent `curl`s cited URLs). Set `routing.search: false` for scenarios where the guest should not have a web search tool.
- **Validate before enchanting (free, offline):**

  ```sh
  pnpm check:worlds
  ```

---

## 2. Enchanting a World Bundle

Compiles `world.yaml` into an immutable bundle at `.alice/bundles/<name>.bundle.yaml` (synthesizing site blueprints, seed pages, and guest home files):

```sh
pnpm enchant --world <name>
```

Useful flags:

- `--enchant-model <id>` — override `ALICE_ENCHANT_MODEL`
- `--thinking <level>` — reasoning effort (`off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`)
- `--out <path>` — custom output bundle path
- `-f` / `--force` — ignore any saved checkpoint and rebuild from scratch

---

## 3. Running Headless Tests & Mid-Run Time Jumps

### Start a Fresh Run

```sh
pnpm prompt --world <name> --thinking medium --prompt "Your prompt here"
```

Useful flags:

- `--prompt-file <path>` — read the prompt from a file
- `--model <id>`, `--world-model <id>`, `--decision-model <id>` — override `.env` models
- `--thinking <level>` — `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`
- `--bundle <path>` — run a specific bundle file
- `--rerun <runId>` — start a fresh run using a prior run's configuration

### Resume & Mid-Run Time Jumps

Resume a cleanly ended run in-place and advance the simulated world clock:

```sh
pnpm prompt --resume <runId> --time +2h --time-note "Two hours later, the status board posted an update." --prompt "Check for updates."
```

- `--time <offset-or-iso>`: relative offset (`+30m`, `2h`, `1d`, `2h30m`) or ISO-8601 UTC timestamp (requires `--resume`).
- `--time-note <text>`: world-only narrative note for the renderer/world state, hidden from the guest agent (requires `--time`).
- `--world-source <snapshot|latest>`: use the run's snapshotted bundle (default) or the latest re-enchanted bundle.

---

## 4. Auditing CoT Traces & World State

- **ALICE Web UI Viewer:** Run `pnpm start` (or `pnpm viewer`) and open `http://127.0.0.1:5173` to inspect live or completed runs — full chain-of-thought (`Thinking`), tool calls, replies, intercepted world pages, continuity records, routing decisions, and time jumps.
- **Run Artifacts on Disk (`.alice/runs/<runId>/`):**
  - `session.jsonl` — agent conversation, chain-of-thought reasoning, tool calls, and time-jump entries
  - `world.json` — rendered pages, routing decisions, mutation events, turn timings, and time jumps
  - `meta.json` — run status, timestamps, and model/VM metadata
  - `bundle.json` — snapshot of the world bundle used for the run
  - `disk.qcow2` — persistent guest VM disk image
