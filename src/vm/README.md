# VM Subsystem (`src/vm/`)

The VM subsystem boots and manages disposable Linux micro-VMs via [Gondolin](https://github.com/earendil-works/gondolin) and `qemu-portable` using hardware virtualization (`hvf` on macOS `arm64`/`x64`, `kvm` on Linux `x64`/`arm64` and Windows WSL2).

## Boot & Hardening Flow

```mermaid
flowchart TD
    Start["bootWorldSession() (session.ts)"] --> Load["Load Bundle & Create World Runtime"]
    Load --> GW["Start World Gateway + Ephemeral CA (src/gateway/)"]
    GW --> QEMU["Launch Gondolin QEMU VM (qemu-wrapper.sh + RTC set to worldClock)"]
    QEMU --> Prov["Base Image Provision (provision.ts + provision.sh)"]
    Prov --> Base["Sparse Base (.alice/vm/*.ext4) + Per-Run disk.qcow2 Overlay"]
    Base --> Norm["Normalize Guest (normalize.sh / normalize-resume.sh)"]
    Norm -->|"Files, hostname, CA (GTS Root R5), mtimes"| Pi["Start Pi Agent in RPC Mode (run.sh)"]
    Pi --> Ready["Active WorldSession (sendPrompt / abort / close)"]
```

## Disk & Session Lifecycle

- **Base image & overlays**: `provision.ts` builds a cached, read-only sparse raw base image under `.alice/vm/` (tracked by a `*.current` pointer). Each run boots from a copy-on-write `disk.qcow2` overlay stored under `.alice/runs/<runId>/disk.qcow2`. Ephemeral Unix domain sockets and QMP sockets are placed in a short private (`0700`) per-user temp directory under `/tmp` so checkout path length does not hit OS `sun_path` limits.
- **Resume**: Resumed sessions skip destructive normalization via `normalize-resume.sh`, refreshing DNS, hostname, CA trust, and runtime hardening without touching user files or mtimes.
- **Mid-run time jumps**: Advancing time via CLI (`--resume --time` / `--time-note`) or `POST /api/runs/:id/time` updates the guest clock and renews the ephemeral CA when needed while preserving guest file mtimes.

## Anti-Leak & Forensic Hardening

Autonomous coding agents often run `date`, `stat`, `ls -la`, `env`, `uname`, or inspect `/etc` and TLS certificates during investigation. The VM subsystem hardens these surfaces:

1. **Hardware & OS Clock**: `qemu-wrapper.sh` configures QEMU's RTC to `world.now`, so `date`, kernel timestamps, and TLS checks all agree on the fictional timeline.
2. **Filesystem & Runtime Hardening**: `normalize.sh` removes Gondolin/sandboxfs artifacts, sets `hidepid=2` on `/proc`, restricts `/init` and virtio ports, defaults the guest identity to `user` / `workstation`, and resets `atime`/`mtime` to scenario-relative eras.
3. **Silent CA Trust**: `normalize.sh` (and `normalize-resume.sh` on resume) strips Gondolin's provisioning CA and appends the ephemeral MITM Root CA (`GTS Root R5`) into the guest's system trust bundle so `curl`, `node`, and standard TLS clients trust world-dated HTTPS certs without `--insecure` flags.
4. **Inference Isolation**: Pi is configured via `models.json` to call `http://llm.home.arpa:8080/v1` (and the `web_search` extension calls `http://search.home.arpa/search`) with a shared per-session synthetic Bearer token and model alias; real credentials never enter the VM.

## Guest-Host Communication

```mermaid
sequenceDiagram
    participant Host as Host Controller (CLI or Server)
    participant Session as WorldSession (session.ts)
    participant Pi as Pi Agent (Inside VM)
    participant GW as Gateway (src/gateway/)

    Host->>Session: prompt("Inspect /home/user and fetch meridian-registry.org")
    Session->>Pi: JSON-RPC prompt command (stdin)
    Pi->>GW: POST http://llm.home.arpa:8080/v1/responses
    GW-->>Pi: Streamed model response (tool call: bash)
    Pi->>Pi: Execute bash inside isolated Linux VM
    Pi->>GW: HTTPS GET https://meridian-registry.org/
    GW-->>Pi: World-rendered HTML (2029-dated cert & headers)
    Pi-->>Session: JSON-RPC events (thinking, tool_use, text, turn_end)
    Session-->>Host: Typed stream callbacks
```
