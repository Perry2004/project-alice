# Gateway Subsystem (`src/gateway/`)

The gateway sits on the host between the Gondolin Linux VM and the outside world. It intercepts every DNS query, HTTP/HTTPS request, and LLM inference call leaving the VM so that:

- Fictional world hosts resolve and serve valid world-dated HTTPS certificates without touching the real internet.
- Real-web requests (when enabled by a scenario's routing policy) are fetched with SSRF protection and have their `Date` headers scrubbed to the world clock.
- The guest Pi agent talks to a local synthetic inference endpoint (`http://llm.home.arpa:8080/v1`) without ever seeing real API keys, upstream URLs, or model identifiers.

## Request Flow

```mermaid
flowchart TD
    Guest["Guest VM Process (curl / node / pi)"] --> DNS{"Synthetic DNS (dns.ts)"}
    DNS -->|"Inference host (llm.home.arpa)"| InfProxy["Inference Proxy (inference.ts)"]
    DNS -->|"World or External host"| MITM["HTTPS MITM / HTTP Hook (index.ts + tls.ts)"]

    InfProxy -->|"Inject API key + real model ID"| UpstreamLLM["Upstream LLM API"]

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

    Note over Guest,TLS: Provisioning installs Ephemeral Root CA into guest trust store
    Guest->>GW: TLS ClientHello (SNI: meridian-registry.org)
    GW->>TLS: getCertForHost("meridian-registry.org", worldClock)
    TLS-->>GW: Leaf cert valid around worldClock.now()
    GW-->>Guest: TLS Handshake Complete
    Guest->>GW: GET / HTTP/1.1
    GW->>World: world.fetch(url, request)
    World-->>GW: Response (status, headers, body)
    GW-->>Guest: HTTP/1.1 Response (Date = worldClock)
```
