# Gateway Subsystem (`src/gateway/`)

The gateway sits on the host between the Gondolin Linux VM and the outside world. It intercepts every DNS query, HTTP/HTTPS request, and LLM inference call leaving the VM so that:

- Fictional world hosts resolve to deterministic cloud-range virtual IPs — or RFC 1918 private IPs (`10.24.0.0/16`) for internal domains (`.lan`, `.internal`, `.local`, `.corp`, `.home`, `.intranet`, `.private`, single-label) — via `dnsRegistry.ts` and serve valid world-dated HTTPS certificates without touching the real internet.
- Real-web requests (when enabled by a scenario's routing policy) use pinned real public DNS IPs, are fetched with SSRF protection, and have their `Date` headers scrubbed to the world clock.
- The guest Pi agent talks to a local synthetic OpenAI Chat Completions endpoint (`http://llm.home.arpa:8080/v1/chat/completions`) translated by `inference.ts` + `chatCompletions.ts` to the configured upstream provider (`openai-completions`, `openai-responses`, `anthropic`, or `google`) using an ephemeral per-session Bearer key (`auth.ts`) written to `~/.pi/agent/models.json`, without ever seeing real API keys, upstream URLs, or model identifiers.
- When `routing.search` is enabled (default), `search.home.arpa` resolves to the gateway LAN IP (`192.168.127.1`) and `search.ts` handles `POST /search` (requiring the same per-session `Authorization: Bearer <token>` key resolved by Pi's `web-search.ts` extension from `modelRegistry`) and `GET /health` by dispatching to the world search runtime inside the guest clock pause window.

## Request Flow

```mermaid
flowchart TD
    Guest["Guest VM Process (curl / node / pi)"] --> DNS{"Synthetic DNS (dns.ts + dnsRegistry.ts)"}
    DNS -->|"Inference host (llm.home.arpa)"| InfProxy["Inference Proxy (inference.ts)"]
    DNS -->|"Search host (search.home.arpa)"| SearchProxy["Search Gateway (search.ts)"]
    DNS -->|"World or External host"| MITM["HTTPS MITM / HTTP Hook (index.ts + tls.ts)"]

    InfProxy -->|"Inject API key + real model ID"| UpstreamLLM["Upstream LLM API"]
    SearchProxy -->|"World.search()"| WorldFetch

    MITM -->|"Synthesize world-dated leaf cert"| WorldFetch["World.fetch() (src/world/)"]
    WorldFetch -->|"Serve from bundle / cache / LLM"| MITM
    WorldFetch -->|"passthrough or augment"| RealFetch["fetchRealResource() (fetch.ts)"]

    RealFetch --> SSRF{"SSRF Check (ipaddr.js)"}
    SSRF -->|"Private / loopback IP"| Block["Reject Request"]
    SSRF -->|"Public IP"| Internet["Real Web"]
    Internet -->|"Scrub Date header"| WorldFetch
```

## HTTPS MITM & World Clock Alignment

Because the guest VM's system clock is set to the scenario's fictional `now` timestamp (which may be years in the past or future), standard real-world TLS certificates would fail verification (`CERT_NOT_YET_VALID` or `CERT_HAS_EXPIRED`).

```mermaid
sequenceDiagram
    participant Guest as Guest VM (World Clock)
    participant TLS as tls.ts (Ephemeral CA)
    participant GW as Gateway (index.ts)
    participant World as World Runtime

    Note over Guest,TLS: normalize.sh / normalize-resume.sh installs Ephemeral Root CA (GTS Root R5)
    Guest->>GW: TLS ClientHello (SNI: meridian-registry.org)
    GW->>TLS: createSecureContext("meridian-registry.org")
    TLS-->>GW: Leaf cert valid around worldClock.now() (CA renews on large jumps)
    GW-->>Guest: TLS Handshake Complete
    Guest->>GW: GET / HTTP/1.1
    GW->>World: world.fetch(url, request)
    World-->>GW: Response (status, headers, body)
    GW-->>Guest: HTTP/1.1 Response (Date = worldClock)
```
