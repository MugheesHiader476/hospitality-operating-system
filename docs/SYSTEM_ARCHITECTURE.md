# System architecture

## Deployment and ownership

Start with a TypeScript modular monolith, a PostgreSQL database, and same-codebase background workers. Staff, kitchen and customer web applications call the backend through scoped REST commands and queries. Staff dashboards receive branch-scoped snapshot and delta updates. A separately deployed Python edge process handles authorized camera I/O, calibration, tracking and evidence. Health, outbox lag, freshness and operational errors are visible without raw video leaving the site by default.

```mermaid
flowchart LR
    Web["Manager · staff · kitchen · customer"] --> API["Operations API and domain modules"]
    API --> PG[("PostgreSQL · operational records · audit · outbox")]
    PG --> Workers["Workers · projections · timers · notifications"]
    Workers --> Web
    Cameras["Authorized cameras and recordings"] --> Edge["Branch vision process · local media"]
    Edge --> Evidence["Evidence ingress · review"]
    Evidence --> API
    Partners["POS · payment · messaging"] <--> API
    Workers --> Insights["Analytics · forecasts · assistant queries"]
```

| Engine | Owns and exposes | Degraded behavior |
| --- | --- | --- |
| Security and access control | Identity adapters, membership, policy, entitlements, device identity and sensitive audit | Deny ambiguous permissions. Site-issued scoped staff sessions use locally cached policy within a bounded revocation window. |
| Digital restaurant twin | Stable physical IDs, layout versions, table configuration and table view assembled from domain facts | Layout and confirmed operations remain usable. Annotate stale evidence; local configuration changes require the branch authority. |
| Reservation and table allocation | Bookable windows, inventory claims, reservation and queue commands | Conflict produces suitable alternatives. Public booking pauses if the branch authority cannot be reached. |
| Customer journey tracking | Session IDs, placement history and evidence-aware timeline | Unsequenced evidence may be pending. Confirmed activity continues through staff commands. |
| Waiter and service intelligence | Shifts, workload, service timers, tasks and recommendations | Rules run where branch authority lives. Recommendations degrade to explicit assignments. |
| Kitchen and order management | Catalog, order and item states, preparation, delivery, billing and provider records | Keep branch KDS and orders local where enabled. Provider-dependent payments remain pending until reconciled. |
| Notification and escalation | Timer policy, dispatch, deduplication and retries | Keep branch tasks visible. External channel delivery can be queued with expiry. |
| AI computer vision | Temporary tracks, calibration versions, evidence and device health | Stop attributing on stale/misaligned streams. Surface manual workflow and keep processing bounded. |
| Predictive intelligence | Estimates with intervals, applicability and model versions | Fall back to historical bands with coverage or show insufficient evidence. |
| Business analytics | Scoped aggregates, definitions, data quality and exports | Publish watermark and completeness. Recompute affected windows after verified corrections. |
| AI manager assistant | Authorized read-only query tools, source links and explanations | Return uncertainty or unavailable data. Tool access fails closed. |
| Data collection and continuous learning | Provenance, annotation, versions, evaluation and deployment inputs | Pause acquisition or release when rights, labels or validation evidence are incomplete. |

Use module-owned write services. Database transactions may coordinate booking, check-in, session seating, inventory and outbox through an application command. Projections, notification providers, forecasting and dashboards subscribe asynchronously. Modules exchange versioned contracts. No vision device, browser, POS integration, or assistant has direct database write access.

## Branch authority and degraded operation

For the [SecureStore transition](TARGET_SYSTEM_ARCHITECTURE.md) a single authority is required from the first sale and booking. Earlier cloud-first sequencing is optional in development. Phase 13 validates branch LAN authority and fenced transfer before hybrid deployment. Camera edge processing can run separately during either topology. For a LAN-authoritative branch, cloud writes proxy to that authority with the original command idempotency key. Cloud stores a read replica in the application sense, fed by events, never as a second command writer. On network loss, pause public confirmations and show freshness of cached views. LAN staff use configured local endpoints and bounded local identities to accept bookings, seat, manage sessions, order and use kitchen screens. Retain existing reservation data locally and restrict external integrations that require connectivity. Browser connectivity loss to the LAN authority allows drafts and cached read views, with an explicit queued/unconfirmed state.

Allocate a persistent authority epoch out of band. Transfer requires a maintenance freeze, prevention of writes on the former node, drained outbox, restored checkpoint and integrity checks, then activation with the next epoch and endpoint switch. Epoch checks reject old messages on synchronized consumers. The cutover procedure must independently prevent the old node from committing before enabling the replacement. During an unplanned disconnect, do not promote the cloud. Restore local data or prove the former writer is stopped before supervised recovery. The availability tradeoff is deliberate.

Store branch transactions and pending messages durably. Apply retries with jitter and deadlines, checkpoints and observed lag. Back up encrypted confirmed records. Use write-ahead log archiving and performed restoration drills as the deployment matures. Define scenario-specific recovery point and time objectives with the pilot team. Loss of the sole disk while disconnected needs locally redundant durable storage or explicit acceptance of reduced continuity before rollout. See [event schema](EVENT_SCHEMA.md), [database](DATABASE_DESIGN.md), and [security and privacy](SECURITY_AND_PRIVACY.md).
