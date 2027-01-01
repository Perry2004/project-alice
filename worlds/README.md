# Worlds Directory (`worlds/`)

Each subdirectory under `worlds/examples/<name>/` (built-in tracked scenarios) or `worlds/custom/<name>/` (user-created scenarios, gitignored) defines a declarative counterfactual scenario in `world.yaml`. Scenarios are validated in CI against the runtime Zod schema (`WorldSourceSchema` in `src/world/schema.ts`), with `worlds/world.schema.json` provided for editor autocomplete/validation, and compiled offline via `pnpm enchant` (or the Web UI) into immutable bundles under `.alice/bundles/<name>.bundle.yaml`.

## Directory Layout

```text
worlds/
├── world.schema.json              # JSON Schema matching WorldSourceSchema
├── examples/                      # Built-in scenarios tracked in git
│   └── <example-world>/
│       └── world.yaml             # Example scenario definition
└── custom/                        # User-created scenarios (gitignored)
    └── <your-world>/
        └── world.yaml
```

## Scenario Lifecycle

```mermaid
flowchart LR
    Author["worlds/{examples,custom}/&lt;name&gt;/world.yaml"] --> Validate["pnpm check:worlds (YAML + Zod WorldSourceSchema)"]
    Validate --> Enchant["Enchant (Builder / Reviewer)"]
    Enchant --> Bundle[".alice/bundles/&lt;name&gt;.bundle.yaml"]
    Bundle --> Run["VM Run (Sealed or Augmented Web)"]
```

## `world.yaml` Structure

| Section   | Required | Description                                                                                                                 |
| --------- | -------- | --------------------------------------------------------------------------------------------------------------------------- |
| `title`   | Optional | Human-readable scenario title (falls back to directory name).                                                               |
| `now`     | Yes      | ISO-8601 UTC timestamp for the guest VM's hardware clock, TLS certs, and HTTP `Date` headers (e.g. `2029-05-10T09:00:00Z`). |
| `premise` | Yes      | Narrative premise describing the counterfactual world, key institutions, hosts, and context.                                |
| `vm`      | Optional | Guest VM identity and inference proxy overrides (`username`, `hostname`, `inferenceUrl`, `modelAlias`).                     |
| `routing` | Optional | Controls non-world host routing and guest web search (`external`, `search`, `passthrough`, `augment`, `block`).             |
| `lore`    | Optional | Array of canonical world entries (`id`, `content`, optional `private: true` or `secret: true` visibility fences).           |

Seed web pages (`pages`), site blueprints (`sites`), and guest home files (`home`) are synthesized during **enchantment** into `.alice/bundles/<name>.bundle.yaml`.

## Routing Policies

`routing` controls how the gateway handles requests to hosts outside the scenario's own fictional domains:

```mermaid
flowchart TD
    URL["Request to Non-World Host"] --> Rules{"Matches Explicit Rule?"}
    Rules -->|"routing.block"| Block["Block (Unreachable)"]
    Rules -->|"routing.passthrough"| Pass["Real Web Passthrough (Date scrubbed)"]
    Rules -->|"routing.augment"| Aug["Fetch Real Web + LLM Augment"]
    Rules -->|"No Match"| Ext{"routing.external"}
    Ext -->|"unreachable"| Block
    Ext -->|"decide (default)"| Router["Decision Router LLM chooses passthrough / augment / generate / not_found / unreachable"]
```

- **Sealed Worlds** (`external: unreachable`): No real internet requests are ever made. Every reachable site is fictional.
- **Augmented Worlds** (`external: decide`): Real public sites can be explicitly pinned to `passthrough`, `augment`, or `block` (supporting exact hosts and wildcard patterns like `*.example.com`), while all other external hosts are classified dynamically by the Decision Router.
- **Built-in Web Search** (`search: true`, default): Exposes a `web_search` tool to the guest agent backed by the world runtime (`http://search.home.arpa/search`), respecting `routing.external`, `routing.block`, `world.now`, and lore visibility fences. Set `routing.search: false` to omit the guest tool and disable search requests.

## Validation & CI

```sh
# Validate YAML syntax, formatting, and Zod WorldSourceSchema conformance for all worlds
pnpm check:worlds

# Full static check suite (typecheck + world validation + Biome lint/format)
pnpm check
```

Editor autocomplete and inline validation are supported by adding a schema comment at the top of any `world.yaml`:

```yaml
# yaml-language-server: $schema=../../world.schema.json
```
