# Decision log

Phase 0 decisions are design baselines and must be verified during implementation. Dates and ADR updates should be recorded when revisited.

| ID | Baseline decision | Rationale and revisit trigger |
| --- | --- | --- |
| ADR-001 | Modular TypeScript operations app with PostgreSQL and separately deployed Python edge | Keep operational transactions local to one authority and isolate media/ML resource demands. Revisit distribution after workload evidence. |
| ADR-002 | Separate evidence, domain facts and derived estimates | Camera observations inform suggestions and operator review. Confirmed records come from authorized domain commands or operational providers. |
| ADR-003 | Time-range inventory exclusions and deterministic approved arrangements | Database constraints cover racing claims even if application ranking changes. Revisit CP-SAT only with measured benefits; add shared seating through a dedicated inventory design. |
| ADR-004 | One authoritative writer per branch with protected transfer | Enables offline local writes without online double booking. Later pilot verifies LAN authority, revocation, power recovery and cloud fail-closed behavior. |
| ADR-005 | Outbox/inbox, aggregate versions and scoped real-time views | Preserve confirmed state under retries and permit rebuild, repair and reconnect without a new broker. |
| ADR-006 | CPU-first benchmarks, local video default and no persistent person identity | Supports current development limits and privacy. Enable accelerators and remote viewing after approved hardware, artifact and access checks. |
| ADR-007 | PostgreSQL 18 and Node.js 24 candidate baseline, Python chosen by verified package support | Validate distribution, upgrade/support cost and edge wheels before locking production versions. |
| ADR-008 | Preserve the accepted specification and track delivery by feature IDs | Future sessions can verify scope, handle approved changes and attach evidence to stable IDs. |

## Open decisions

| Decision | Owner and timing | Assumption or provisional behavior |
| --- | --- | --- |
| Pilot country/site, employee and guest notices, consent/authority, retention and deletion | Product/site/privacy before private footage or commercial use | Workspace timezone is not proof of deployment jurisdiction. Plan metadata-only cloud sync and narrowly scoped capture. |
| Exact dataset sources, terms, permitted volumes, classes, reviewers, export targets | Data lead after dedicated Phase 8A instruction | Generic public candidates may be evaluated individually. No real venue data is assumed available. |
| Workload and service objectives, acceptable degraded availability, RPO/RTO and redundancy | Reliability/product before pilot | Initial benchmark profile is provisional. Public booking pauses when authority is unreachable. |
| Device inventory, target frame rate, camera topology, ONVIF profiles, model/weight choice and alert behavior | AI/edge at P8B and P9 | CPU-first, health-visible and human-reviewed. |
| Guest identity, notification providers, messaging requirements, POS and payment vendors | Product and integrations before owning phases | Guest booking with scoped proof is supported; providers remain adapters. |
| Opening hours, capacity/combination approvals, recurrence, deposits, planned buffers, seating sharing, wait rules, service targets | Product and branch managers before P5/P7 release | Whole-table reservation claims and conservative near-term occupancy handling are default. |
| Repository provisioning, application/AI dependency pins, CI and production storage choices | Engineering before respective implementation phases | Current workspace is suitable for documentation. Development runtime and CI availability need confirmation. |
| Subscription plans, entitlement model and incident/on-call responsibilities | Product and operations before P13 | Tenant and branch scopes remain clear from initial design. |

## SecureStore consolidation • 2026-12-15

These decisions implement the owner’s **planning** instruction. They authorize no execution.

| ID | Decision and rationale | Alternative or revisit trigger |
| --- | --- | --- |
| ADR-009 | Use requested revised P0–15 and [crosswalk](DEVELOPMENT_ROADMAP.md). Preserve original specification §30 verbatim as historical numbering. “Phase 1” now means POS stabilization. Dedicated dataset gate follows work to 8A. | Resolve ambiguous future instructions by named scope. No feature deletion, authorization transfer or automatic phase start. |
| ADR-010 | Retain pos-app as transformation base. Preserve .NET and Next as references. Support configurable retail and hospitality scopes. | Parallel production engines multiply reconciliation risk. Reassess importer only for documented installed systems. |
| ADR-011 | Native parameterized pg queries and explicit DTO mapping, exact historical decimals, new minor units and versioned rates. | Global case replacement would damage correct projections. Confirm rounding, tax, credit, sequence gaps and legal receipt fields with finance before release. |
| ADR-012 | One core command implementation for IPC/HTTP, outbox workers and branch LAN target, independent media and research. Supersede assumed cloud-first sequencing. | No independent desktop or cloud fallback writer. Revisit service distribution after contention evidence. |
| ADR-013 | Use independently authored Embra-inspired components with a license register. | No template dependency. Review asset and code rights before distribution. |
| ADR-014 | Preserve legacy identity and history through verified recovery, explicit mapping and new-scope provisioning. | No in-place destructive restore. Confirm backup custodian, key recovery, deployment inventory and retention before adoption. |

Before P1 owner to identify supported platforms, any active shops and legacy databases, an authorized custodian, test environment, and applicable fiscal, credit and recovery policies. Engineering must confirm where documentation will be versioned. Further decisions cover branch hardware, offline grant lifetime, entitlement behavior, staffing and stock policy, provider sandbox, model and venue rights. These remain open, not prerequisites to reading this package.

## Phase 1 local stabilization • 16 December 2026

| ID | Local decision | Tradeoff and next gate |
| --- | --- | --- |
| ADR-015 | Owner authorized revised POS-01–07 only. Preserve source on a local branch with tests confined to throwaway Unix-socket clusters. | No installation evidence or P2 authorization implied. |
| ADR-016 | Keep node-postgres, native positional parameters and quoted output aliases. Use scoped transactions, ordered locks, versioned schema adoption and actor-bound UUID command receipts. | Retains a single installation model. Design durable client intent, API contracts, branch tenancy and distributed permissions separately. |
| ADR-017 | Preserve historical NUMERIC values. Use two PKR decimal places and half-up basis-point calculations on new cash sales. Honor line discounts and allocate invoice residual by differences between rounded cumulative shares. Void once, preserve tender evidence and never imply a cash refund. | Local behavior pending explicit fiscal, invoice and refund approval. No retrospective recalculation. |
| ADR-018 | Use registered custom pg_dump archives with an exported snapshot, manifest and safety copy. Stage into a separate marked empty database and verify the schema and all protected rows. | No automatic replacement, expiry deletion or independent encryption. Offsite custody, legacy recovery and approved cutover remain operator responsibilities. |
| ADR-019 | Retain the npm lock, remove unused SQLite native code, update Electron and pin the tar build-tool fix. Test the unpacked Linux build and launchers. | Recheck the tar major override across installer paths and resolve moderate builder advisories before release. |

See [verification evidence](PHASE1_EXECUTION.md). The original Hotel OS scope remains unchanged.

## Revised P2 • 16 December 2026

| ID | Decision | Consequence |
| --- | --- | --- |
| ADR-020 | Owner authorized extraction through the P2 gate. Preserve local P1 commit ed279c0. Use a NestJS modular application with the existing npm project, separate backend lock and shared TypeScript packages. | Two installs, one PostgreSQL business implementation. Explicit persistent mode, no fallback. One API service per installation. |
| ADR-021 | Keep all 46 bridge names for transition. Use strict Zod DTOs, server-derived actor, UUID receipts and a local pending-command journal. Generate v1 OpenAPI and IPC mapping. | Retail cash values retain the P1 cent-checked representation. Quote/version contracts, enrollment, MFA and broader tenancy remain design targets. A sealed uncommitted key can never execute. |
| ADR-022 | Use opaque PostgreSQL sessions and explicit grants. Expose loopback only. Reject browser-origin calls. Provision with a separate one-time secret. | No persistent bearer storage. Future browser or LAN access requires a separate review. Limit native recovery to isolated maintenance. |
| ADR-023 | Adopt additive migration 003. Order transactional facts through a single local head, lease deliveries and deduplicate consumer effects. Push only permission-checked invalidations and reconcile via snapshot. | Simpler recovery, bounded publisher rate and head-of-line blocking. Retain failed rows for review. No exactly-once or offline promise. |
| ADR-024 | Keep native printing and file selection in Electron. Offer authorized binary PDF and escaped print template from one report snapshot. | HTTP uses PDFKit with a configured font. Chromium preserves desktop rendering. Physical output and site fonts require device tests. |

## Phase 3 decisions • 16 December 2026

| ID | Decision | Consequence |
|---|---|---|
| ADR-025 | The owner authorized P3 through local acceptance. Preserve the reviewed P2 tree at `992cb2c`. Use `phase3/tenant-isolation`. | No deployment, push, live mapping or P4 work. |
| ADR-026 | Business equals tenant, outlet equals branch. Group branches by property. Retain integer historical keys with composite scoped references. Use a UUID for shared catalogue identity. | Existing invoice text survives. Identity outside a branch requires the pair and invoice. PKR remains the only accounting currency. |
| ADR-027 | Split the runtime and trusted identity/worker logins. Require transaction-local proof with RLS, locked command validation and explicit grants. | Two small pools, owner-only migrations and separate operations-level trust. Control credentials are highly privileged. |
| ADR-028 | Map exactly one owner at initial setup or fixture migration. Assign custom tenant roles per outlet with explicit allowlists and per-assignment denials. Rotate credentials on switch. | Shared users require membership administration. No role assignment can grant owner status. Account recovery and ownership transfer need separate approval. |
| ADR-029 | Give each branch an outbox head. Keep raw delivery private and send only scoped invalidations. Retain a follow-up snapshot on reconnect. | Delivery may repeat. A quarantined row stalls its own branch. There is no automatic offline writer. |
| ADR-030 | Separate the branch JSON extract, financial reports and operator-only infrastructure backup. | No general restore over IPC in API mode. Independent custody, encryption and selective recovery remain site gates. |
| ADR-031 | P4 implements the approved reference through locally bundled OFL fonts, semantic CSS, original vector geometry and existing React 18 primitives. Keep the public Next sample on its own stack. | A compatibility stylesheet remains while management views move incrementally. No template code, Framer or duplicate React runtime in the till. |
| ADR-032 | Give the desktop explicit mappings to 22 existing scoped operations. Use one authorized business and outlet selector, separate property administration and a fresh keyed terminal on switch or logout. | Server permission checks remain decisive. A draft cannot follow an operator into another scope. Reauthentication may be needed after revocation. |
| ADR-033 | Build interactive synthetic studies separately and retain controlled Electron PNG captures, coarse fingerprints and axe records. | No operational menu points to studies. CI images do not establish human accessibility, real field performance or equipment compatibility. |
| ADR-034 | (18 Dec 2026, SF-P5-01) Classify thrown errors by SQLSTATE in one pure module (`services/core-api/errors.ts`). Only transient classes are 503 with `Retry-After`: connection exceptions, server shutdown, resource exhaustion, cancelled statements, serialization failures, deadlocks and lock timeouts. Privilege, database authentication, undefined objects and syntax are 500 `CONFIGURATION`. Integrity errors are 409 or 422. Unknown errors are 500. | Clients only retry network-level failures; the desktop journal treats 500/503 as ambiguous outcomes and reconciles them. Protected logs keep SQLSTATE, constraint and table names, never `err.detail` (key values). |
| ADR-035 | (18 Dec 2026, SF-P7-03) Booking-channel throttles live in PostgreSQL (`rest_channel_guard`, v8), not memory and not Redis: one row per principal and client (sha256 of the session device), window anchored at first request, atomic upsert in its own short transaction. Only holds and waiting-list joins spend the write budget; lookup, confirm and cancel are bounded by the miss budget and the HTTP limiter. A matching 256-bit reference is always honoured; only misses become 429. | No new infrastructure. Survives restart and works across API instances on one database. Third-party misses cannot lock a guest out; write abuse can slow the channel for at most one 60-second window. Per-visitor separation behind a public gateway needs one channel session per gateway node; edge abuse controls (CAPTCHA, verified contact) remain out of scope until a public deployment is authorised. |
| ADR-036 | (18 Dec 2026) `booking.channel` is a dedicated service-principal grant. Owners and administrators do not hold it, may delegate it without holding it, and a role holding it may hold nothing else; guest operations also refuse any principal with other grants. New `guest.retention` grant governs retention and is owner-only (not assignable to Admin or custom roles), because anonymisation is irreversible. | Removes the customer booking screen from administrative navigation and stops staff accounts acting as anonymous guests. Platform administration has no restaurant-booking capability (unchanged). |
| ADR-037 | (18 Dec 2026, SF-P7-04) Guest-data retention is infrastructure only: a per-branch policy disabled by default with no retention period assumed, an approval reference required to enable it, dry-run eligibility counts, bounded audited anonymisation (not deletion) and individual erasure requests. Booking/financial facts are preserved. | Legal retention periods and erasure policy remain owner/legal decisions. Staff free-text history reasons and audit reasons are not rewritten (append-only); command-receipt input digests are sha256 of the request. Receipts no longer store guest names. Anonymisation does not reach existing database dumps or infrastructure backups. `rest_guest_erasures.reason` is free text, so it is PII-free by convention, not enforcement. |
