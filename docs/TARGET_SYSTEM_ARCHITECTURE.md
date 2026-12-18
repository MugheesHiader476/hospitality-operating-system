# Target hospitality operating system

This is a proposed extension of the [twelve engines](SYSTEM_ARCHITECTURE.md) and [domain model](DOMAIN_MODEL.md). Restaurant and hotel dining share one product. Room inventory, accommodation booking and property management remain possible extensions. [Gap map](ARCHITECTURE_GAP_ANALYSIS.md) links scope to delivery.

```mermaid
flowchart LR
  Guest[Customer web] --> Relay[Cloud public API]
  Owner[Owner web] --> Read[Scoped cloud projections]
  Relay -->|original command| Core
  Desk[Electron IPC and printing] --> Core
  Staff[Manager, staff and KDS] --> Core
  Core[Branch core API] --> DB[(Branch PostgreSQL)]
  DB --> Worker[Outbox and sync worker]
  Worker --> Read
  Cam[Enrolled inputs] --> Local[Local media gateway]
  Local -->|grant| Viewer[Authorized viewer]
  Local --> Vision[Python vision]
  Vision -->|evidence| Core
  Read --> Advice[Forecasts and read-only tools]
```

One command writer for each branch, with distinct control-plane authority for identity, entitlements and configuration versions. Cloud ingress resolves a registered branch and proxies critical commands. Cloud projections can answer scoped historical reads with a watermark. See [authority](OFFLINE_SYNC_ARCHITECTURE.md). The diagram shows the LAN target, independent of early single-node development.

## Proposed monorepo, no moves yet

| Future path | Responsibility and extraction source |
| --- | --- |
| `apps/desktop-pos` | Current pos-app main, bridge, renderer, local printer and file dialogs. Keep current paths through P1 |
| `apps/management-web`, `apps/customer-web` | Separate staff and public Next.js entry points. Select prototype patterns only |
| `apps/staff-pwa`, `apps/kitchen-display` | Assigned mobile work and station queue, LAN endpoints and local cache indicators |
| `services/core-api` | NestJS candidate composition root, REST, sockets, use cases and same-release workers |
| `services/edge-agent`, `services/media-gateway`, `services/ai-vision` | Device enrollment, spool/health, authorized video paths and independent Python inference |
| `services/optimization`, `services/forecasting` | Start as modules/jobs. Split only for measured runtime or scaling needs. No separate inventory writer |
| `packages/pos-core`, `packages/hospitality-core` | Sales, accounts and stock invariants. Sessions, booking, ordering and service logic |
| `packages/database`, `packages/authentication`, `packages/permissions` | Native pg repositories, transaction scope, identities and grant evaluation |
| `packages/design-system`, `packages/ui-components` | Tokens, platform adapters and reusable accessible controls |
| `packages/api-client`, `packages/event-contracts`, `packages/shared-types` | Generated request client, versioned schemas, stable value objects. No ORM or secrets in client bundles |
| `ml/dataset-pipeline`, `ml/training`, `ml/evaluation`, `ml/model-registry` | Approved ingest, isolated experiments, blind evaluation and signed promotion metadata |
| `infra/`, `migrations/`, `config/`, `tests/`, `scripts/`, `docs/` | Deployment templates, ordered schema history, validated defaults, contract and recovery fixtures, reproducible tooling and decisions |
| `datasets/`, `models/` | Approved manifest pointers and schemas only. Keep media, credentials, checkpoints and real business data outside Git |

P1 freezes paths, launcher behavior and lock graphs. P2 establishes dependency checks and local package boundaries before moving a single consumer at a time with compatibility exports. Preserve Git history. Select workspace manager after offline reproducibility and native packaging tests. Keep C# and demo as separately buildable references pending owner review. The parent documentation workspace has no recognized Git root. Decide where to version this package before restructuring.

Prefer a modular monolith for transactions, one PostgreSQL deployment per authority boundary and isolated media/ML processes. A broker or Redis adds operational burden. Add Redis only for rebuildable cache, transient rate counters or job wakeups after load evidence. PostgreSQL retains authoritative state, schedules, deduplication and durable queues.
