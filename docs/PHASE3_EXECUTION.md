# Phase 3 execution report

## 1–3. Baseline and scope

The owner authorized P3 through the acceptance gate. The parent workspace holds project records outside Git. The nested `POS-System-` checkout started on `phase2/core-api` at `ed279c021ad80dbf8297535c16afb3a76aaa5a4e`. Compared all 80 status entries against the P2 inventory and every surviving file against the recorded SHA-256 values. Verified 51 REST operations, 46 IPC mappings, no extra paths and no credential-pattern match. Staged only inventoried paths. Git recognized moves and committed 64 changed paths as `992cb2cdd34d0a57fb453fb8e2c9ff5bfac0be75`. Switched to clean `phase3/tenant-isolation`. No push. P2 hashes remain in [the checkpoint inventory](PHASE2_CHECKS.json).

Read the source, original design, feature registry, preservation and migration constraints, prior task evidence and active authorization. Rechecked Unix socket, SCRAM, owner and marker guard logic and seven target refusals. The first automatic execution review timed out. The sandbox blocked spawning pg_config. An approved retry ran the isolated guard.

| Earlier tasks | P3 disposition |
| --- | --- |
| P1-07 query coverage, 08 mapping, 10 entity paths, 28 validation, 42 typing | Component gates for new scoped DTOs, pooled repository access and ownership references. Retain validation of uncommon installation-specific rows as a deployment gate. |
| P1-17 retries, 23 authentication | P3 blockers until branch-specific receipts and membership revalidation pass. P2 established session and replay mechanics. |
| P1-13 fiscal policy, 31 archive disposal, 45 acceptance | Owner decisions. Preserve PKR, existing invoices and financial semantics. No new tax, purge or refund policy. |
| P1-26 Electron and 36 reporting, P2-41 | Hardware gate for site OS, receipt printing and report fonts. PDF reliability remains a module check. |
| P1-27 configuration, 33 custody, P2-42 recovery, 44 database grants | Production gates for identity, TLS, key recovery and offsite storage. Test limited logins and actual isolated restore now. |
| P1-29 dependencies, 44 final audit, P2-05, 58, 59 | Release gate for the builder graph. Keep runtime and full audit outcomes separate. |
| P1-39 automation, P2-55 scale | Extend local checks now. Defer full coverage and site capacity certification. |
| P1-43 extraction | Superseded by authorized P2 and its preserved checkpoint. |
| P2-25 browser access | Deferred until separate browser design and authorization. Native trusted-client transport stays in place. |

## Verification log

[Commands and checks](PHASE3_CHECKS.json) and [task register](PHASE3_TASKS.json) identify the evidence for this gate.

P2-49 through P2-51 were documented future interfaces. Their future operational, evidence and design work stays deferred. The P3 baseline repeated the 16 P2 commands. Fifteen succeeded. The full audit reported twelve moderate entries at this point. Earlier test results and command history remain in [the P2 report](PHASE2_EXECUTION.md).

## 4–7. Database, upgrade and preservation

| Evidence | Result |
|---|---|
| [Before and after catalogs](DATABASE_SCHEMA.json) and [ER diagrams](DATABASE_ER.md) | 20 public tables on v3 and 30 on v4. 19 use RLS. Every inventoried constraint validated. |
| Added | tenants, properties, branches, tenant_members, branch_roles, branch_members, identity_audit, devices, catalogue and branch_streams |
| Revised | users, pos_sessions, categories, products, customers, sales, saleitems, payments, inventorytransactions, auditlogs, backuplogs, productbackups, settings, command_receipts, invoice_counters, pos_outbox and pos_inbox |
| Preserved structure | roles, pos_authority and schema_migrations. The ledger gains a row and the old head seeds the branch stream. |
| 001–003 → 004 | Prior history verified. A 13-table fixture passed through all four versions. An exact v3 fixture rejected absent and invalid mapping. A forced failure at ledger insertion rolled back. Two concurrent migration calls serialized successfully. A changed owner, zone, name or code was refused on replay. |
| Financial preservation | Compared counts and ordered row digests on 17 original tables excluding only new ownership, catalogue and export fields. The fixture loaded 1,000 products and 1,000 opening movements, then sold one unit. Total 10, paid 4, outstanding 6 and remaining quantity 5 survived. Original invoice, audit and movement data remained intact. Legacy credit 5.25 and next invoice suffix 000099 were separately checked. |

The [dictionary](DATABASE_DATA_DICTIONARY.md) relates 101 proposals to the actual database. Mapping is limited to reviewed synthetic installations. Ledger and schema verification are startup conditions. [Migration and interruption procedure](DATABASE_MIGRATION_STRATEGY.md).

## 8–10. Business hierarchy and access

Each tenant owns properties, each property groups operating branches. The guarded predecessor is retail. A provisioned cafe started with General, its own owner, settings and no inventory. A second property and outlet under the first business use a separate location, timezone and configuration. Restaurant and hotel profiles are accepted in the schema. Their full operations are future work. PKR remains fixed.

Owners manage business details, properties, branches, role definitions and memberships. Admin and Cashier are protected role definitions. Scoped custom assignments can be further restricted. Global account identity, tenant membership, branch assignment and session are distinct. Control and runtime logins are separate. No owner transfer or platform elevation is exposed. Registration, last seen and revocation cover device metadata. See [matrix](PERMISSION_MATRIX.md) and [database trust boundaries](TENANT_ISOLATION_ARCHITECTURE.md).

## 11–12. HTTP and desktop integration

The [API table](API_CONTRACTS.md) describes all 24 additions. The generated v1.1.0 registry contains 75 REST operations and 47 IPC mappings. Existing business routes now resolve the active membership. User, catalogue, financial, report, settings, command, backup and event responses observe ownership and permissions. The single new bridge operation switches authorized scope. Tokens remain in main memory. API mode refuses desktop database credentials, direct restore and legacy fallback. The existing UI shows the active selection, filters navigation and remounts the till on change. The Next.js and C# trees were untouched.

## 13–15. Delivery and authorization evidence

- Commit branch facts with the business transaction. A per-branch head, retry lease and consumer digest protect ordering and replay. A publication stall or duplicate does not authorize a second business effect.
- Three live subscriptions received matching tenant and branch IDs. One branch movement left the other subscribers with only the handshake at the initial check. Forged branch parameters and a denied sales topic were refused. Role downgrade closed a socket. Reconnection with a paused publisher, worker restart, abandoned lease, failed consumer rollback, deduplication and quarantine ran in the network suite. Delayed and out-of-order cursor recognition was checked in the client boundary test.
- The route sweeps refused 68 anonymous requests, 49 insufficient cashier requests and 63 branch header overrides. Tests also substituted product, category, inventory, debt, sale, membership, device, backup and scope IDs. An individual sales denial applied on both transports. Each workbook contained its own customer marker and neither other marker. Authorization coverage combines complete route guard sweeps with selected valid and foreign objects. It does not exhaust all possible request bodies.
- A restricted connection alternated across three authorized scopes for 12 transactions with commit and rollback. No business rows were visible after release of scope or with mismatched proof. Session secrets, membership reads and audit update/delete were refused. Cross-branch FK insertions failed even under the fixture owner. Performance and guard tests used disposable local databases only.

## 16–18. Concurrency, financial integrity and recovery

Held PostgreSQL locks until independent clients blocked, then released them. Competing business creation produced one 201 and one 409. A racing session switch produced 200 and 401. Competing membership assignments serialized. A checkout holding an authorization lock finished before revocation and subsequent calls were refused. Suspension and reactivation did not resurrect old sessions.

Three simultaneous checkouts reused the same UUID across branches with the same prefix, product name and customer name. Each command resolved to its own sale. A repayment of 2 reduced each balance from 6 to 4. Concurrent additions and voids left quantities 23, 22 and 22 at the comparison point. Each dashboard showed 10 net sales. Independent SQL checks found no negative or unbalanced movements, payment mismatches, duplicate scoped invoices, missing finalized events or stream-head discrepancies. Voids retain payment history. No refund policy was added.

A branch export excluded users and other branches. Its name did not authorize verification by another business. The service exposes no full restore. The operator rehearsal used pg_dump and single-transaction pg_restore to an empty marked database on a second private cluster. Compared counts and ordered whole-row digests on all 30 tables and verified the v4 signature. Ownership and grants were excluded from the dump replay. Legacy recovery independently reconciled 20 tables. This does not verify encrypted storage, selective tenant recovery or production cutover.

## 19–20. Regression investigation and audit

| Observed during development | Action and retest |
|---|---|
| Event timeout, then overlapping command barrier timeout | Enumerate explicit worker scopes. Count distinct blocked connections across restricted logins and throttle session touches. Network suite passed. |
| Checkout refresh temporarily disabled Close | Wait for the enabled control. Repeated Electron checks passed. |
| API and UI backup failure 422 | Corrected literal table interpolation in the allowlisted export. Verified JSON ownership, history and unauthorized verification refusal. |
| Foreign movement returned generic validation | Missing scoped product now returns 404. Repeated the foreign object tests. |
| Competing switch loser was inconsistent | Serialized session change, mapped expiry to 401 and asserted exact responses. |
| Optional desktop bridge typing | Guarded access and repeated strict typecheck. |
| First full P3 rerun timed out after reconnect | A write during the paused-publisher interval could follow the first read. Added a second scoped read after reconnect. The network test now explicitly waits for the initial snapshot before committing the change. Both the targeted rerun and acceptance suite passed. |
| P2 intermittent PDF failure | Reviewed session proof, read-only transaction order, pool release, renderer errors and cleanup. The report begins a repeatable-read read-only transaction before context queries. The PDF stream is destroyed on synchronous rendering failure. A missing font produced a sanitized 503, followed by three waves of four successful exports. Extracted PDF text confirmed the branch and total. The original failure has no confirmed cause. |

Linux Electron tested setup, login, navigation, checkout, discount, tax, change, receipt attribution, users, password change, repayment, reports, PDF, workbook and backup. The separate API process and desktop operated without desktop database configuration. A branch switch removed earlier products, sales and receipt. Unpacked Linux launchers and the API-backed executable passed startup checks. Other OSes, physical printers and a full packaged transaction journey were outside the run.

The initial twelve moderate entries included an additional semver issue. Replaced a broad trial override with two targeted pins to 7.8.6. Runtime and backend audits returned zero findings. Full audit exited 1 with eleven moderate development entries in the builder chain. No forced downgrade. [Findings and risk owners](SECURITY_FINDINGS.md).

## 21. Observed local performance

Linux x86_64, Intel Core i5-8400H, 8 logical CPUs, 15,972,769,792 bytes reported RAM, Node 24.21.0, npm 11.19.0 and PostgreSQL 18.7. Isolated Unix sockets and loopback HTTP. Values below come from accept3. Workloads are synthetic.

| Workload | Observation |
|---|---|
| v3 fixture, two concurrent migration calls | 126 ms together, 129 ms on separate inventory run |
| Four authenticated clients, 25 product reads each, one product | 100 reads, zero errors, 193.30 ms total, 517.32 requests/s. Median 6.69 ms, p95 8.91 ms, p99 24.78 ms |
| API suite including intentional contention and recovery | 510 transaction samples with median 1.58 ms and p95 64.60 ms. 39 publication samples with median 79.65 ms and p95 542.67 ms. Socket delay 56 ms. |
| Two businesses and three branches, one listing per outlet | Session check 4.54 ms, scope switch 9.57 ms, product list 4.59 ms, checkout 11.27 ms, dashboard 8.47 ms |
| Three-branch workloads | Three held-and-released checkouts 132.27 ms together. Movement through subscriber observation 60.10 ms. Four runtime connections and zero waiting at sampling. |
| Scoped point lookup | EXPLAIN ANALYZE used products_pkey Index Scan, 0.079 ms |

Single readings include harness, scheduling and barrier costs. They do not establish throughput at site scale. The later customer-marker and denial checks have a separate sample in tenantEvidence.

## 22–23. Commands and outcomes

Run from `POS-System-/pos-app`. The final complete run (accept3) passed 18 of 19 commands. One full development audit failed. No command in that run was skipped or blocked. The two supplemental commands in tenantEvidence also passed after adding individual-denial and workbook-content assertions. The suites report group markers, not complete assertion or skip counts. See [the machine-readable log](PHASE3_CHECKS.json) for one-based command indexes, intermediate failures, exit codes and measured output.

| # | Command | Exit |
|---|---|---|
| 1 | `npm run test:guard` | 0 |
| 2 | `npm run typecheck` | 0 |
| 3 | `npm test` | 0 |
| 4 | `npm run build` | 0 |
| 5 | `npm run api:build` | 0 |
| 6 | `npm run api:spec` | 0 |
| 7 | `npm run test:boundaries` | 0 |
| 8 | `npm run test:api` | 0 |
| 9 | `npm run test:evolution` | 0 |
| 10 | `npm run schema:inventory` | 0 |
| 11 | `npm run test:tenants` | 0 |
| 12 | `npm run test:ui` | 0 |
| 13 | `npm run test:desktop-api` | 0 |
| 14 | `npm run test:package` | 0 |
| 15 | `npm run test:package-api` | 0 |
| 16 | `npm audit --omit=dev --fetch-retries=1 --cache /tmp/securestore-npm-cache` | 0 |
| 17 | `npm audit --fetch-retries=1 --cache /tmp/securestore-npm-cache` | 1 |
| 18 | `npm audit --prefix services/core-api --cache /tmp/securestore-npm-cache --fetch-retries=1` | 0 |
| 19 | `git diff --check` | 0 |

### Run history

| Run | Commands | Passed | Failed |
|---|---|---|---|
| baseline3 | 16 | 15 | 1 |
| evo1 | 1 | 1 | 0 |
| api31 | 1 | 0 | 1 |
| api32 | 3 | 1 | 2 |
| api33 | 2 | 0 | 2 |
| api34 | 2 | 1 | 1 |
| ten1 | 1 | 0 | 1 |
| ten2 | 3 | 3 | 0 |
| ten3 | 3 | 2 | 1 |
| ten4 | 3 | 3 | 0 |
| p3final | 19 | 17 | 2 |
| recheck3 | 5 | 5 | 0 |
| accept3 | 19 | 18 | 1 |
| tenantEvidence | 2 | 2 | 0 |

The compatibility check used `npm ls semver --all`. The offline resolver command `npm install --ignore-scripts --offline --no-audit --no-fund --cache /tmp/securestore-npm-cache` succeeded twice during override narrowing. Exploratory shell inspections are separate from the suite totals.

## 24–25. Changes and local state

Local branch `phase3/tenant-isolation` remains at `992cb2cdd34d0a57fb453fb8e2c9ff5bfac0be75`. No P3 commit or push. There are 48 modified and seven new source-repository paths, all unstaged. Parent project records are outside this Git worktree. File-level SHA-256 evidence is in `phase3Files` and `workspaceFiles` of the checks file. Its own digest is omitted to avoid self-reference.

### Nested repository

- M `.env.example`
- M `README.md`
- M `pos-app/README.md`
- M `pos-app/electron/ipc/handlers.ts`
- M `pos-app/electron/main.ts`
- M `pos-app/electron/preload.ts`
- M `pos-app/package-lock.json`
- M `pos-app/package.json`
- M `pos-app/packages/api-client/client.ts`
- M `pos-app/packages/api-client/journal.ts`
- M `pos-app/packages/authentication/sessions.ts`
- M `pos-app/packages/contracts/routes.ts`
- M `pos-app/packages/database/commands.ts`
- M `pos-app/packages/database/context.ts`
- M `pos-app/packages/database/database.ts`
- M `pos-app/packages/database/migrations.ts`
- M `pos-app/packages/events/outbox.ts`
- M `pos-app/packages/permissions/policy.ts`
- M `pos-app/packages/pos-core/application.ts`
- M `pos-app/packages/pos-core/auditService.ts`
- M `pos-app/packages/pos-core/authService.ts`
- M `pos-app/packages/pos-core/backupService.ts`
- M `pos-app/packages/pos-core/productService.ts`
- M `pos-app/packages/pos-core/reportService.ts`
- M `pos-app/packages/pos-core/saleService.ts`
- M `pos-app/packages/pos-core/settingsService.ts`
- M `pos-app/packages/pos-core/stockService.ts`
- M `pos-app/packages/pos-core/userService.ts`
- M `pos-app/services/core-api/events.ts`
- M `pos-app/services/core-api/grants.sql`
- M `pos-app/services/core-api/http.ts`
- M `pos-app/services/core-api/ipc-registry.json`
- M `pos-app/services/core-api/main.ts`
- M `pos-app/services/core-api/openapi.json`
- M `pos-app/services/core-api/pdf.ts`
- M `pos-app/services/core-api/spec.ts`
- M `pos-app/shared/types.ts`
- M `pos-app/src/pages/POSPage.tsx`
- M `pos-app/src/pages/management/BackupScreen.tsx`
- M `pos-app/src/types/electron.d.ts`
- M `pos-app/tests/api.cjs`
- M `pos-app/tests/boundaries.cjs`
- M `pos-app/tests/desktop-api.cjs`
- M `pos-app/tests/isolated.cjs`
- M `pos-app/tests/network.cjs`
- M `pos-app/tests/package-smoke.cjs`
- M `pos-app/tests/ui-smoke.cjs`
- M `pos-app/tests/upgrade.cjs`
- ?? `pos-app/packages/authentication/access.ts`
- ?? `pos-app/packages/database/v4.ts`
- ?? `pos-app/packages/pos-core/organization.ts`
- ?? `pos-app/tests/evolution.cjs`
- ?? `pos-app/tests/prepare.cjs`
- ?? `pos-app/tests/schema.cjs`
- ?? `pos-app/tests/tenants.cjs`

### Parent workspace records

- `AGENTS.md`
- `docs/PHASE3_EXECUTION.md`
- `docs/DATABASE_DESIGN.md`
- `docs/DATABASE_DATA_DICTIONARY.md`
- `docs/DATABASE_MIGRATION_STRATEGY.md`
- `docs/DATA_PRESERVATION_PLAN.md`
- `docs/TENANT_ISOLATION_ARCHITECTURE.md`
- `docs/PERMISSION_MATRIX.md`
- `docs/BACKEND_ARCHITECTURE.md`
- `docs/API_CONTRACTS.md`
- `docs/EVENT_ARCHITECTURE.md`
- `docs/SECURITY_FINDINGS.md`
- `docs/TECHNICAL_DEBT_REGISTER.md`
- `docs/TESTING_STRATEGY.md`
- `docs/FEATURE_REGISTRY.md`
- `docs/DECISION_LOG.md`
- `docs/DEVELOPMENT_ROADMAP.md`
- `docs/PROJECT_STATUS.md`
- `docs/DATABASE_ER.md`
- `docs/PHASE3_TASKS.json`
- `docs/PHASE3_CHECKS.json`
- `docs/DATABASE_SCHEMA.json`

## 26–27. Gate and remaining risks

The mandatory local database, authorization, operational and test scenarios passed in the verified scope. No critical issue was identified there. The full dependency gate remains open. This is a conditional local handover with no production readiness claim.

**Phase 4 is conditionally ready.** Wait for separate product authorization before Embra design-system work. Keep the [open issues](TECHNICAL_DEBT_REGISTER.md) attached to the handover. They include development dependency findings, the unexplained original PDF error, limited load and desktop hardware coverage, operational trust and recovery, local identity enrollment, site fiscal and timezone confirmation and privacy approval. The current provisioning tool only maps one synthetic predecessor. No real mapping or data access is authorized. Tenant-selective restore, encrypted off-device recovery, field deployment, hospitality workflows, camera ingestion and datasets remain outside this delivery.
