---
name: alice-setup
description: Run preflight checks, install and configure Project ALICE on macOS, Linux, or Windows WSL2, set up .env inference credentials safely, validate and enchant the example world, verify a run, and launch the ALICE Web UI viewer.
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

1. **OS, Architecture & Hardware Virtualization:** Supported hosts are:
   - **macOS Apple Silicon (`darwin/arm64`)** — Hypervisor.framework (`hvf`), **native arm64 Node.js**
   - **macOS Intel (`darwin/x64`)** — Hypervisor.framework (`hvf`)
     - On Apple Silicon, if `node -p "process.platform + '/' + process.arch"` outputs `darwin/x64` and `sysctl -n hw.optional.arm64` outputs `1`, Node is running under Rosetta 2. **Stop** and switch to native `arm64` Node.js before installing.
   - **Linux (`linux/x64`, `linux/arm64`)** — KVM (`/dev/kvm` readable & writable; ALICE never falls back to software TCG emulation). Verify with `test -r /dev/kvm -a -w /dev/kvm && echo "kvm-ok" || echo "kvm-unavailable"`.
   - **Windows via WSL2** — Run inside a Linux WSL2 distro (`linux/x64` or `linux/arm64`) with `nestedVirtualization=true` under `[wsl2]` in `%UserProfile%\.wslconfig` (then `wsl --shutdown`) so `/dev/kvm` is available. Native Windows (`win32`) is not supported yet.
2. **Node.js (`>= 24`):** Required for built-in `process.loadEnvFile` and `node:util` `parseEnv`. If missing or `< 24`, ask the user before installing Node 24+ (e.g., via `nvm`, `fnm`, or system package manager).
3. **`pnpm` (repo uses `pnpm@12.6.0`):** If missing, enable via `corepack enable` or install via `npm i -g pnpm` / `brew install pnpm`.
4. **QEMU:** **No system QEMU install is needed.** ALICE bundles `qemu-portable` (`qemu-system-aarch64` / `qemu-system-x86_64` and `qemu-img`) via npm optional dependencies.

---

## Step 2: Clone & Install

If not already inside a `project-alice` checkout, clone the repository (ephemeral VM sockets live in a short private `/tmp` directory, so checkout path length is not constrained):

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
   - Note: the **very first VM run** downloads the Gondolin Alpine base image and provisions `.alice/vm/*.ext4` (takes ~1–2 minutes once, then cached for future runs).

---

## Troubleshooting

| Symptom                                                                               | Cause & Fix                                                                                                                            |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `ALICE is running under x64 Node via Rosetta 2 on Apple Silicon.`                     | Running x64 Node on Apple Silicon. Switch to native `arm64` Node.js and re-run `pnpm install`.                                         |
| `Native Windows is not supported yet.`                                                | Running on native Windows (`win32`). Run ALICE inside WSL2 (Linux) with `nestedVirtualization=true` in `%UserProfile%\.wslconfig`.     |
| `KVM (/dev/kvm) is not available`                                                     | Hardware virtualization is disabled. Enable VT-x / AMD-V / ARM virt in BIOS/hypervisor (or `nestedVirtualization=true` on WSL2 + `wsl --shutdown`). |
| `Permission denied accessing /dev/kvm`                                                | User lacks `/dev/kvm` access. Run `sudo usermod -aG kvm "$USER"` and log out/in (or run `newgrp kvm`).                                 |
| `Incomplete portable QEMU package; reinstall with optional dependencies.`             | `qemu-portable` optional binary was skipped. Run `pnpm install` without `--no-optional`.                                               |
| `process.loadEnvFile is not a function` / syntax errors                               | Node.js is older than 24. Upgrade to Node 24+.                                                                                         |
| Port `5173` already in use                                                            | Another process is bound to `127.0.0.1:5173`. Stop it or run `pnpm --filter alice-viewer dev -- --port 5174`.                          |
| `ALICE_BASE_URL must use https:// (or http://localhost...)`                           | Provider base URLs must start with `https://` (or `http://localhost`, `http://127.0.0.1`, `http://[::1]`) and contain no embedded credentials. |
| `World bundle not found`                                                              | Run `pnpm enchant --world <name>` (or enchant from the Web UI) before running `pnpm prompt`.                                           |
