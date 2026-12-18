# Extracting the business services • POS-08, ENG-02/03

This opening section preserves the P0 plan. See [the implemented P2 graph](#implemented-p2-dependency-graph) for current behavior.

NestJS is a candidate for DI, transport adapters, guards, schema documentation and module tests. A lighter TypeScript composition root has less startup and packaging cost. Benchmark both on the supported branch devices before pinning. Keep decorators and Electron imports out of domain code. Start with one transactional boundary, no network calls inside the transaction.

1. P1 characterizes existing IPC request, actor, response, receipt and ledger effects. Make repository rows explicit. Place clocks, policy, audit, identity, receipt rendering and file storage behind interfaces. Keep the cash workflow usable throughout.
2. P2 extract a catalog read first, then pricing, sale, debt, movement, user and report cases behind `execute(context, command, unitOfWork)`. Context contains verified principal, scope, device, grants, trace, command key and authority epoch. Keep transactions and domain permission checks in the use case. Repositories take its client. No global pool reads during a command.
3. Local IPC initially invokes those use cases in process. HTTP validates the same contract. Compare on independent identical test stores, never submit a real sale twice. Once a branch server is designated, Electron main becomes its authenticated client and keeps print/file ports. Remove direct DB credentials and prohibit local writer fallback. Roll back a transport only to a compatible build under the same authority.
4. P3 add tenant and branch policies to each repository and use case before other tenants or remote clients. No unscoped compatibility endpoints. Outbox and projections use isolated roles. [API](API_CONTRACTS.md) and [events](EVENT_ARCHITECTURE.md) define retry behavior.

## Command execution

Validate schema and authenticate → derive tenant/branch from grants and resource → begin and set transaction-local scope → check active writer epoch → reserve unique command receipt with canonical request hash → lock policy and aggregate parents in fixed order → check version and state → write facts, required audit, outbox and final receipt → commit → respond. On same-key replay reauthorize and return prior outcome, different hash conflicts. For conflicts/deadlocks retry whole transaction with bounded jitter, not individual effects. Distinguish definite rollback from unknown result. Never wait on a provider, printer or WebSocket while locked.

Use consistent order for overlapping resources. Lock configuration then physical tables ordered by UUID then session/order and bill parents, account, original sales and payments, stock in stable order and invoice counter last. Discover candidates first, verify again after locks. Worker and administrator flows follow the same order. Acquire stream sequence at commit after business locks. Verify lock wait and pool exhaustion under T7.

## Pricing and settlement

- P1 preserve characterized retail policy. Legacy `saleService` uses gross subtotal, fixed discount if positive else percentage, plus line discounts, role cap then tax on reduced value. It rounds with JS numbers and product reports proportionally redistribute the combined discount. Request tax and renderer draft must yield to versioned server policy. Collect golden cases before changing behavior. Historical posted values remain fixed.
- Proposed new policy pending finance approval — exact extended line price including modifiers → permitted line reductions → allocate header discount by eligible post-line value → configured service charge and taxable base → per-line tax → total. Record inclusive/exclusive basis, exempt items and rounding point. Use exact ratios, round half away from zero at approved currency boundary, distribute residual minor units by largest remainder and stable line ID. Refund against original allocations. Reject overflow, negative net or stale quote. Reapproval required for policy changes.
- Cash tender minus change equals applied amount. Split by items, quantity or shares under bill lock. Sum of allocated net equals original total. A payment may fund several bills. Pending authorization contributes zero. Persist provider intent before dispatch, verify signed callbacks and canonical amount/currency/reference, dedupe events and resolve unknown outcomes before retrying. Never store card details. Deposit converts once. Cash credit requires an approved account and balance event. Finalize each bill once when fully covered or explicitly posted to approved credit. A settled sale and its original receipt are immutable. Credit repayments update the receivable projection through appended allocations. Distinguish sale-day net, payment-day collections, refunds, voids, outstanding and cost snapshots.

## Dining and inventory rules

| Command group | Prerequisites and effects |
| --- | --- |
| Open | P5 creates takeaway order or manual dine-in session reference. P6 adds versioned placement. P7 links reservation or walk-in, arrival, hold conversion and seating. Use [allocation rules](RESERVATION_ALLOCATION.md). A transfer locks old and new resources, rechecks capacity and claims, ends old placement and flags cleaning while session, timers and bills continue. |
| Submit/add | Many open orders per session, item/course and revision per ticket. Validate current menu, modifier groups, allergies/instructions, approved price and recipe. Freeze snapshots, reserve stock and route to stations atomically. A repeat command cannot create an extra course. |
| Prepare | Staff/KDS accept → fire → prepare → ready → collect → deliver by quantity. Timestamp each stage. Delivered ≤ collected ≤ ready ≤ prepared ≤ fired ≤ accepted ≤ ordered less applicable cancellations. Track post-prep discard separately. First delivery and complete delivery are distinct. Reopen via reasoned revision with prior progress retained. |
| Consume | Stocks have base units. Recipe per portion = part quantity × ordered portions / recipe yield, adjusted for modifiers and exact conversion. Reserve on submit, consume once at preparation start. Purchased packaged articles can use a direct unit recipe. No second deduction at sale. Release unconsumed reservations on cancellation. Record prepared discard against previous consumption without charging stock twice. Spoilage outside production posts a new negative movement. |
| Bill and close | Additional items require unbilled quantities and valid session. Lock shares before tender, validate amount and policy, post sale and receipt once. Post-settlement changes need authorized refund or compensating credit with reason. Retail void can return saleable units once. A refund alone never restocks prepared food. Departure and turnover follow separate staff commands. |
| Service | Assignment follows active shift and zone. Measure seating to attendance, order acceptance to ready, ready to delivery and departure to reset from confirmed events. Persist SLA deadlines, acknowledge, escalate once per rule level, record correction and recompute affected metrics. Preserve uncertainty and contested intervals. |

Retail profile preserves existing SKU pricing, stock, account policy and receipts. Hospitality profile starts with empty tenant-specific categories, configured menu, tax/service rules, anonymous cash walk-ins, optional verified guest contact and credit disabled until approved. No crop seed, fixed currency, compulsory family field, inherited retail credit or automatic SKU-to-menu conversion.

## Implemented P2 dependency graph

ADR-020 selects NestJS for the owner-authorized extraction. The preceding target design includes later phases. Paths below are relative to `POS-System-/pos-app`.

```text
React -> isolated preload -> guarded, serialized IPC -> Electron main
  API mode -> api-client (memory token, journal) -> HTTP + WebSocket
  legacy mode -> LegacyClient ------------------------------+
NestJS main -> guards -> contracts -> Application <---------+
                                      | sessions + permissions
                                      | pos-core services -> shared money, dates and DTOs
                                      | scoped Pg executor -> transaction -> records + audit
                                      |                                -> deferred outbox
                                      | storage root + log sink              |
                                      + report snapshot -> document ports    v
                                                                        publisher -> sockets
```

`Application.context` authenticates and scopes each call. `execute` repeats authorization at entry, validates DTOs and projects the result. Share SQL through `packages/database` and scoped `Db` clients. The pool is process-wide. Actor, grants, session, source and correlation are request-scoped. `withTx` pins a client, rejects nesting and revalidates the actor on commands. No HTTP calls inside financial transactions. The bounded transaction timing ring and diagnostics support local verification. Run a single supervised server per installation. Multiple publisher leases coordinate in PostgreSQL, while WebSocket connections and throttles are process-local.

| Service in packages/pos-core | Operations, state and guard | Dependencies, atomic guarantees and checks |
| --- | --- | --- |
| authService | Provision, log in, read setup. Local secret or controlled legacy bootstrap. Bounded failure map. | Users, roles, bcrypt and audit. Bootstrap lock and account row lock. API and services races |
| userService | Admin lists, creates, updates and unlocks. Self password change. | Role validation, password rules, final active admin lock, version changes. Services and HTTP session tests |
| productService | Catalog, lookup, search, categories. Admin writes and stock detail. | Product versions, uniqueness, category, movements, backup and audit in transaction. HTTP stale edit and lifecycle |
| saleService | Authenticated checkout and own invoices. Admin range, all sales and void. | Ordered product locks, policy, counters, customers, lines, tender, movements, audit and command receipt. Service and wire races |
| debtService | Admin account view and FIFO repayment | Lock unpaid sales, post payments and receipt, reject excess. Service, wire and UI tests |
| stockService | Admin history and reasoned adjustment | Lock product, enforce quantity, movement and audit. Service and wire tests |
| reportService | Admin dashboard, daily, product, cashier, workbook and sales export | Parameterized historical sales and line allocation. Repeatable-read exports. Typed native file adapter and optional HTTP PDF renderer. HTTP, service and UI tests |
| backupService | Admin archive, verify and history. Staging and raw snapshot read restricted to local maintenance | Private configured root, filesystem, pg tools, snapshot, fingerprints and registry. Process scheduler and exclusion lock. Separate-cluster restore and HTTP archive checks |
| auditService | Append through caller transaction or independent record, admin bounded reads | Audit table and actor. Failure propagates. Trigger rollback and denial tests |
| settingsService | Scoped read, admin update | Validated settings, ordered upserts, audit. Checkout locks pricing rules. Services, HTTP and UI |

All ten use the common logging and safe error infrastructure where applicable. No business service imports Electron or opens native dialogs. Product snapshots delegate file work to backup infrastructure. Existing SQL stays near its owning service. The native shell owns save paths and print actions. See [extraction order and evidence](PHASE2_EXECUTION.md). Future occupancy, orders and kitchen actions must supply their own validated state transitions. Camera and AI suggestions cannot invoke financial writes. No device trust, tenancy, offline replication or hospitality schema was introduced.

### Extension points for separately authorized phases

| Future owner | Contract and boundary to extend |
| --- | --- |
| Tenant, branch, restaurant configuration | Replace literal scope in verified `Context`, grants, repositories, foreign keys, command receipts, storage and cursor with enforced membership. Require cross-scope denial tests before serving a second installation. |
| Floor plan, tables, reservations, allocation and waiting list | Give each command a validated input and typed outcome. Use the scoped `Db` unit of work for resource locks, occupancy conflicts and durable transitions. Allocation proposals do not reserve resources. |
| Dining sessions, waiter and kitchen actions | Authenticate the acting staff member through the session port, validate transitions against current state and publish committed facts. The POS remains the financial owner. |
| Menu, ingredients and recipes | Version menu prices and recipes at their source. Invoke an inventory movement in the owning transaction rather than writing stock from a view. |
| Cameras, AI observations and temporal evidence | Introduce separate authenticated service identities, source, confidence, observation time, freshness and review metadata. Validate a separate observation schema before inbox processing. No route from observations to payment, booking or occupancy clearance. |
| Forecasts and operations analytics | Consume permission-filtered projections with cursor and completeness evidence. Forecasts stay advisory. |
| Edge and cloud | Extend `Fact`, command acknowledgment and `consume` with authenticated producer identity, scope, versioned checkpoints and reconciliation policy before replication. |
| Embra-inspired manager, customer, waiter, kitchen and POS clients | Use projected DTOs and explicit client-specific grants. Browser origin, credential and CSRF controls must precede web use. No frontend framework in the service interface. |

## Phase 3 • scoped execution

The v4 API replaces the single-store assumption in P2. One Nest service hosts the same POS services. HTTP guard → authenticated scope and effective grants → strict operation contract → shared application dispatcher → organization or POS service → scoped PostgreSQL transaction. See [trust boundaries](TENANT_ISOLATION_ARCHITECTURE.md), [permissions](PERMISSION_MATRIX.md) and [API changes](API_CONTRACTS.md).

`services/core-api/main.ts` verifies preparation, ledger, signature, role restrictions and writer mode. It does not provision a database at startup. `packages/database/database.ts` selects a control pool for identity operations and workers, a restricted runtime pool for ordinary business operations, and binds a checked-out connection to the transaction. The runtime pool allows 12 connections and control allows 8. A lower join-collapse limit constrains planning for the control joins. Request evidence is recorded in [the checks](PHASE3_CHECKS.json).

`authentication/access.ts` resolves choices and rotates sessions. `pos-core/organization.ts` owns tenant, property, outlet, membership, role, preference and device commands. Device IDs are UUIDs for POS, manager, waiter, kitchen, edge, gateway and camera metadata. Registration, last seen and revocation do not establish cryptographic device trust. There are no stream or sync credentials. Future device authentication needs a separate enrollment protocol.

The retail profile retains its historical items. Provisioned retail, restaurant, cafe and hotel profiles start at revision 1 with General and no listings. Precedence is platform defaults, tenant, property, branch, then approved member preferences. Time format and receipt language may be overridden individually. Retention remains administrative. Fiscal, pricing, session and receipt policy use scoped POS settings. Zone is validated against PostgreSQL. Opening schedules, service thresholds, dining configuration, kitchen routing and reservation policies belong to later versioned rules.
