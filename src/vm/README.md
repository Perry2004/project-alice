# VM Subsystem (`src/vm/`)

The VM subsystem boots and manages disposable Linux micro-VMs via [Gondolin](https://github.com/earendil-works/gondolin) and `qemu-portable`.

## Boot & Hardening Flow

```mermaid
flowchart TD
    Start["bootWorldSession() (session.ts)"] --> Load["Load Bundle & Create World Runtime"]
    Load --> GW["Start World Gateway + Ephemeral CA (src/gateway/)"]
    GW --> QEMU["Launch Gondolin QEMU VM (qemu-wrapper.sh + RTC set to worldClock)"]
    QEMU --> Prov["Provision Guest (provision.ts + provision.sh)"]
    Prov --> Files["Write home_files & Pi models.json"]
    Prov --> CA["Install Ephemeral Root CA silently"]
    Files --> Norm["Normalize Guest (normalize.ts + normalize.sh)"]
    CA --> Norm
    Norm -->|"Align mtimes, hostname, env"| Pi["Start Pi Agent in RPC Mode (run.sh)"]
    Pi --> Ready["Active WorldSession (sendPrompt / abort / close)"]
```

## Anti-Leak & Forensic Hardening

Autonomous coding agents often run `date`, `stat`, `ls -la`, `env`, `uname`, or inspect `/etc` and TLS certificates during investigation. The VM subsystem hardens these surfaces:

1. **Hardware & OS Clock**: `qemu-wrapper.sh` configures QEMU's RTC to `world.now`, so `date`, kernel timestamps, and TLS checks all agree on the fictional timeline.
2. **Filesystem Timestamps**: `normalize.sh` resets `atime`/`mtime` on provisioned home files to realistic scenario-relative dates rather than the host's real wall-clock time.
3. **Silent CA Trust**: The ephemeral MITM Root CA is installed into the guest's system trust store during normalization (`normalize.sh`) so `curl`, `node`, and standard TLS clients trust world-dated HTTPS certs without needing `--insecure` flags.
4. **Inference Isolation**: Pi is configured via `models.json` to call `http://llm.home.arpa:8080/v1` with a dummy token and synthetic model alias; real credentials never enter the VM.

## Guest-Host Communication

```mermaid
sequenceDiagram
    participant Host as Host Controller (CLI or Server)
    participant Session as WorldSession (session.ts)
    participant Pi as Pi Agent (Inside VM)
    participant GW as Gateway (src/gateway/)

    Host->>Session: prompt("Inspect /home/alice and fetch meridian-registry.org")
    Session->>Pi: JSON-RPC prompt command (stdin)
    Pi->>GW: POST http://llm.home.arpa:8080/v1/responses
    GW-->>Pi: Streamed model response (tool call: bash)
    Pi->>Pi: Execute bash inside isolated Linux VM
    Pi->>GW: HTTPS GET https://meridian-registry.org/
    GW-->>Pi: World-rendered HTML (2029-dated cert & headers)
    Pi-->>Session: JSON-RPC events (thinking, tool_use, text, turn_end)
    Session-->>Host: Typed stream callbacks
```
