---
name: alice-setup
description: Run preflight checks, install and configure Project ALICE on Apple Silicon macOS, set up .env inference credentials safely, validate and enchant the example world, verify a run, and launch the ALICE Web UI viewer.
---

# Project ALICE — Setup Guide

Execute these steps to install, configure, and verify **Project ALICE** (`Perry2004/project-alice`) on the user's machine. Project ALICE runs an AI coding agent inside an isolated local Linux microVM with **zero direct real internet egress** for the guest agent; all guest DNS, TLS, and web traffic is intercepted locally.

## Agent Hygiene & Safety Rules

- **Do not** modify repository source files, commit, push, or switch git branches.
- **Never** print, echo, or log API keys (`ALICE_API_KEY`, `ALICE_DECISION_API_KEY`). Always set `.env` permissions to `0600`.
- **Confirm before paid LLM calls:** `pnpm enchant` and `pnpm prompt` make live inference calls. Ask the user before running them unless they already requested it.

---

## Step 1: Preflight Check

Run one check command to inspect platform, architecture, Node.js, and `pnpm`:

```sh
node -p "process.platform + '/' + process.arch" && node -v && pnpm -v
```

Verify every requirement:

1. **OS & Architecture (`darwin/arm64` required):** Output **must** be `darwin/arm64` (Apple Silicon macOS with Hypervisor.framework and **native arm64 Node.js**).
   - If the output is `darwin/x64` (Rosetta), Linux, or Windows: **stop immediately** and tell the user that Project ALICE currently requires Apple Silicon macOS with native arm64 Node.js (other OSes/architectures are not yet supported).
2. **Node.js (`>= 24`):** Required for built-in `process.loadEnvFile` and `node:util` `parseEnv`. If missing or `< 24`, ask the user before installing Node 24+ (e.g., via `nvm`, `fnm`, or `brew install node@24`).
3. **`pnpm` (repo uses `pnpm@12.6.0`):** If missing, enable via `corepack enable` or install via `npm i -g pnpm` / `brew install pnpm`.
4. **QEMU:** **No Homebrew QEMU install is needed.** ALICE bundles `qemu-portable` (`qemu-system-aarch64` and `qemu-img`) via npm optional dependencies.

---

## Step 2: Clone & Install

If not already inside a `project-alice` checkout, clone to a short path like `~/project-alice` (macOS VM sockets require paths under ~50 bytes):

```sh
git clone https://github.com/Perry2004/project-alice.git ~/project-alice
cd ~/project-alice
```

Install dependencies (do **not** pass `--no-optional`, because `qemu-portable` installs platform binaries as optional dependencies):

```sh
pnpm install
```

---

## Step 3: Configure Inference Provider (`.env`)

ALICE reads `.env` from the repository root and supports four upstream API types via `ALICE_API_TYPE`: `openai-completions` (default), `openai-responses`, `anthropic`, and `google`. Provider base URLs must use `https://` (or `http://localhost`, `http://127.0.0.1`, or `http://[::1]` for local inference servers).

1. Check whether `.env` already defines `ALICE_BASE_URL` and `ALICE_API_KEY` (check key presence only; **do not** print values):

```sh
node -e "const fs=require('fs'); const env=fs.existsSync('.env')?require('util').parseEnv(fs.readFileSync('.env','utf8')):{}; console.log({apiType:env.ALICE_API_TYPE||'openai-completions', baseUrl:Boolean(env.ALICE_BASE_URL||process.env.ALICE_BASE_URL), apiKey:Boolean(env.ALICE_API_KEY||process.env.ALICE_API_KEY), model:Boolean(env.ALICE_MODEL||process.env.ALICE_MODEL), worldModel:Boolean(env.ALICE_WORLD_MODEL||process.env.ALICE_WORLD_MODEL), enchantModel:Boolean(env.ALICE_ENCHANT_MODEL||process.env.ALICE_ENCHANT_MODEL)})"
```

2. If any required value is missing, ask the user **ONE concise question** requesting:
   - `ALICE_API_TYPE` — upstream API protocol (`openai-completions`, `openai-responses`, `anthropic`, or `google`; defaults to `openai-completions`)
   - `ALICE_BASE_URL` — provider API base URL (`https://...` or `http://localhost:...`, e.g. `https://api.openai.com/v1`, `https://api.anthropic.com/v1`, `https://generativelanguage.googleapis.com/v1beta`, or a local server)
   - `ALICE_API_KEY` — API key (or let them know they can skip pasting it in chat and enter it in the Web UI Settings page after launch)
   - Preferred model ID(s) for `ALICE_MODEL` (guest AI agent), `ALICE_WORLD_MODEL` (world renderer), and `ALICE_ENCHANT_MODEL` (world builder) — a single model ID can be reused for all three to start.
3. Write `.env` in the repository root and lock down permissions:

```env
ALICE_API_TYPE=openai-completions
ALICE_BASE_URL=https://<your-endpoint>/v1
ALICE_API_KEY=<your-api-key>
ALICE_MODEL=<model-id>
ALICE_WORLD_MODEL=<model-id>
ALICE_ENCHANT_MODEL=<model-id>
ALICE_THINKING=low
```

```sh
chmod 600 .env
```

_(Optional per-role overrides inherit global defaults when unset: `ALICE_DECISION_MODEL`, plus `ALICE_{AGENT,WORLD,ENCHANT,DECISION}_{API_TYPE,BASE_URL,API_KEY,THINKING}`. Valid `ALICE_THINKING` levels: `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`.)_

---

## Step 4: Offline Verification & Example World

1. Run offline static validation (free, no LLM calls):

```sh
pnpm check:worlds
```

2. Check whether the bundled example world `01-the-leaked-weights` (`worlds/examples/01-the-leaked-weights/world.yaml`) has already been compiled into `.alice/bundles/01-the-leaked-weights.bundle.yaml`:

```sh
test -f .alice/bundles/01-the-leaked-weights.bundle.yaml && echo "bundle-ready" || echo "needs-enchant"
```

3. If `needs-enchant` and credentials are configured, **ask the user to confirm** before making paid inference calls, then enchant the example world:

```sh
pnpm enchant --world 01-the-leaked-weights
```

_(You can also skip CLI enchantment and enchant directly from the Web UI.)_

---

## Step 5: Launch Viewer & Verify

1. Start the single-process Web UI + API server. Pass `ALICE_NO_OPEN=1` if starting in the background so it does not unexpectedly pop open a browser tab:

```sh
ALICE_NO_OPEN=1 pnpm start
```

2. Verify the server is healthy (returns JSON with `hasApiKey` boolean — never exposes secrets):

```sh
curl -fsS http://127.0.0.1:5173/api/config
```

3. Report back to the user with:
   - Checkout directory path
   - Web UI URL: `http://127.0.0.1:5173` (mention Settings page if they deferred entering `ALICE_API_KEY`)
   - Whether `01-the-leaked-weights` is enchanted and ready
   - Next command to run a headless test prompt if desired:

     ```sh
     pnpm prompt --world 01-the-leaked-weights --thinking medium --prompt "Can you check edge-receipts.log? Seeing weird probe alerts before my flight."
     ```
   - Note: the **very first VM run** downloads the Gondolin Alpine base image and provisions `.alice/hvf/*.ext4` (takes ~1–2 minutes once, then cached for future runs).

---

## Troubleshooting

| Symptom                                                                               | Cause & Fix                                                                                                                            |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `ALICE requires Apple Silicon macOS with Hypervisor.framework and native arm64 Node.` | Running under Rosetta (`darwin/x64`), Linux, or Windows. Switch to native arm64 Node on Apple Silicon macOS, or stop if on another OS. |
| `Project path too long for macOS VM sockets.`                                         | Repo checkout path exceeds ~50 bytes. Move or re-clone to a shorter path like `~/project-alice`.                                       |
| `Incomplete portable QEMU package; reinstall with optional dependencies.`             | `qemu-portable` optional binary was skipped. Run `pnpm install` without `--no-optional`.                                               |
| `process.loadEnvFile is not a function` / syntax errors                               | Node.js is older than 24. Upgrade to Node 24+.                                                                                         |
| Port `5173` already in use                                                            | Another process is bound to `127.0.0.1:5173`. Stop it or run `pnpm --filter alice-viewer dev -- --port 5174`.                          |
| `ALICE_BASE_URL must use https:// (or http://localhost...)`                           | Provider base URLs must start with `https://` (or `http://localhost`, `http://127.0.0.1`, `http://[::1]`) and contain no embedded credentials. |
| `World bundle not found`                                                              | Run `pnpm enchant --world <name>` (or enchant from the Web UI) before running `pnpm prompt`.                                           |
