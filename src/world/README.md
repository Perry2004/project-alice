# World & Enchant Subsystem (`src/world/`)

The world subsystem defines how a fictional scenario is validated, compiled offline into an immutable baseline bundle (**enchantment**), and served dynamically at runtime when the guest agent browses the web.

## Runtime Request Pipeline (`createWorld()`)

Every HTTP/HTTPS request arriving from the gateway passes through a 3-stage decision and rendering pipeline:

```mermaid
flowchart TD
    Req["Incoming Request (URL, method, headers)"] --> Cache{"In Bundle or Run Cache?"}
    Cache -->|"Hit"| ServeCached["Serve Cached Page + World Date"]
    Cache -->|"Miss"| RuleCheck{"Explicit Routing Rule?"}

    RuleCheck -->|"World Host"| Generate["renderer.ts: Synthesize Page on Demand"]
    RuleCheck -->|"routing.block or external=unreachable"| Blocked["Close Guest Connection (Unreachable)"]
    RuleCheck -->|"Allowed External Host"| RealFetch["fetchRealResource() -> Scrub Date"]

    RealFetch -->|"Static / Binary or routing.passthrough"| ServeReal["Serve Real Resource"]
    RealFetch -->|"routing.augment"| RealAug["augment.ts: Inline Edit"]
    RealFetch -->|"No Explicit Rule (external=decide)"| Decision["router.ts: Decision Router LLM"]

    Decision -->|"passthrough"| ServeReal
    Decision -->|"augment"| RealAug
    Decision -->|"generate"| Generate
    Decision -->|"not_found"| NotFound["404 Not Found"]
    Decision -->|"unreachable"| Blocked

    Generate --> Persist["Save to WorldStateStore (world.json)"]
    ServeReal --> Persist
    RealAug --> Persist
    NotFound --> Persist
    Persist --> Response["Return HTTP Response to Gateway"]
```

## Enchantment (`src/world/enchant/`)

Enchantment transforms a short declarative `world.yaml` into a rich, self-consistent `.alice/bundles/<name>.bundle.yaml` using a two-agent **Builder <-> Reviewer** dialogue loop:

```mermaid
flowchart LR
    Source["worlds/{examples,custom}/&lt;name&gt;/world.yaml"] --> Init["Initialize Draft & Checkpoint"]
    Init --> Builder["Builder Agent (agents/builder.ts)"]
    Builder -->|"read / write tools"| Draft["Working World Draft (seed_pages, home_files, lore)"]
    Builder -->|"Submit for Review"| Validate["Structural Validator (validate.ts)"]
    Validate -->|"Errors"| Builder
    Validate -->|"Valid"| Reviewer["Reviewer Agent (agents/reviewer.ts)"]
    Reviewer -->|"Request Revisions"| Compact{"Context Large?"}
    Compact -->|"Yes"| Compactor["Compactor (compaction.ts)"] --> Builder
    Compact -->|"No"| Builder
    Reviewer -->|"Approve"| Bundle[".alice/bundles/&lt;name&gt;.bundle.yaml"]
```

- **Checkpointing**: Every completed turn is saved to `.alice/bundles/<name>.checkpoint.json`. Interrupted runs resume automatically unless `--force` is passed.
- **Traceability**: All Builder/Reviewer messages, reasoning, and tool calls are streamed to `.alice/bundles/<name>.enchant.jsonl` and viewable live in the Web UI's **Enchant Trace** tab.
- **World Search & Click-Through Consistency (`runtime/search.ts`)**: Handles guest `web_search` queries using the configured `world` role model, enforcing `routing.external`, `routing.block`, `world.now`, and lore visibility fences. Results are cached in `world.json` (`searchCache`) and invalidated on mutations or time jumps, while cited URLs are persisted as `searchStubs` so subsequent `curl` fetches bind to the cited title/snippet/date in `router.ts`, `renderer.ts`, and `augment.ts`.
- **Mid-Run Time Jumps**: Forward-only clock advances (`src/world/runtime/time.ts`, `clock.ts`) evict cached pages with seed tombstones, clear `searchCache` while retaining non-evicted `searchStubs`, preserve events and discovered hosts, pass world-only time notes to the renderer, and persist jump records in `world.json` and `session.jsonl`.
