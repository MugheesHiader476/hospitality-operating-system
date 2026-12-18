# Phase 2 • Core API extraction

## A. Protection checkpoint

16 December 2026. The owner authorized P2 only. Workspace handover documents remain outside the nested repository. Compared all 37 modified and seven untracked paths on phase1/stabilization to the P1 inventory. No additional changes found. Reviewed the candidate paths and staged only those files. The credential check flagged the AUTH_CHANGE_PASSWORD channel name. A word-boundary check and inspection distinguished it from a secret assignment. Preserved original b6e1db5d7d2e5bc4b895c86ba6648f7e0e7514b9 and created local P1 checkpoint ed279c021ad80dbf8297535c16afb3a76aaa5a4e before switching to phase2/core-api. See [checksums, preserved artifacts and pre-extraction runs](PHASE2_CHECKS.json). No ignored artifacts were committed. No push.

Re-read isolation supervisor, checked socket/role/database/marker proof and seven denials before tests. Re-ran all suites on disposable PostgreSQL 18.7. Only full npm audit returned nonzero. Phase 1 remains partially complete. The [registry](PHASE2_TASKS.json) follows instruction sections.

| P1 task | Constraint at P2 entry | Disposition |
| --- | --- | --- |
| 07 | Query inventory | Component gate for exercised repositories, retain S2 |
| 08 | Nullable projections | Component gate for remote DTO allowlists |
| 10 | Entity branches | Preserve regression cases, uncommon site data remains a deployment gate |
| 13 | Fiscal policy | Owner approval, keep P1 arithmetic |
| 17 | Volatile client intents | Gate network retries on durable outcomes and reconciliation |
| 23 | Singleton session | Extraction blocker for HTTP until per-session identity tested |
| 26 | OS assurance | Deployment and device verification |
| 27 | Site credentials and grants | Deployment gate, separate backend access |
| 28 | Partial validation | Block remote exposure until contract checks |
| 29 | Development dependency findings | Packaging gate, see H |
| 31 | Archive deletion | Owner retention policy |
| 33 | Offsite custody | Deployment gate and later operations |
| 36 | Reprint and export coverage | Component regression, physical printing needs hardware |
| 39 | Coverage percentage | Further branch measurement, preserve mandatory tests |
| 42 | Broad legacy types | Component DTO and validation gate |
| 43 | Authorization | P2 explicitly authorized, no P3 |
| 44 | Nonzero full audit | Packaging gate, tracked under 29 |
| 45 | Hardware and owner policy | Require actual site approval, no production access |

Extraction order follows dependency direction. First freeze the database adapter and pg migrations, then remove Electron imports in logs, reporting and backups. Establish shared services, identity, authorization and contracts before exposing any controller. Wire the desktop only after the same application entry can authorize independent clients. Rehearse migrations and conflicting commands on disposable fixtures. No staged deployment.

## B. Implementation

The maintained root remains `POS-System-/pos-app`. [Backend architecture](BACKEND_ARCHITECTURE.md#implemented-p2-dependency-graph) maps the ten extracted services, state, guarantees and test coverage. Electron keeps the UI, preload, IPC, native dialogs, printing and explicit legacy adapter. `packages/pos-core` owns retail rules. `packages/database`, `authentication`, `permissions`, `security`, `contracts`, `api-client`, `events`, `infrastructure` and `utils` support that core. `shared` retains P1 money, dates and bridge types. `services/core-api` supplies NestJS DI, HTTP, WebSocket, PDF and schema generation. No separate financial implementation exists in the controller or client.

The desktop lock adds Zod 4.6.7, ws 8.23.2 and ws types 8.18.2. The separate server lock pins NestJS common, core and platform-express 11.2.13, reflect-metadata 0.2.2, rxjs 7.8.2, PDFKit 0.21.0 and development types. The locks retain node-postgres and bcryptjs. [Install and run instructions](../pos-app/README.md) cover both installs and distinct environments. No broker, ORM, paid provider or external deployment.

## C. API inventory

The [generated OpenAPI contract](../pos-app/services/core-api/openapi.json) lists all 51 REST operations with security, DTOs, responses, request examples and problems. The [IPC inventory](../pos-app/services/core-api/ipc-registry.json) maps all 46 existing channels. Of these, 43 have HTTP adapters. The three local operations are registered restore, file-picker restore and raw product snapshot read. The eight additional operations are health, version, readiness, sync, diagnostics, command status, command reconciliation and export acknowledgment.

| Resource group | Access and verification |
| --- | --- |
| `GET /v1/health`, `/version`, `/ready`, `/provisioning`, `POST /v1/sessions` | Public checks and login. POST provisioning requires a separate secret and an uninitialized installation. |
| Current session, password, commands | Self only, actor revalidated. Tested logout, version changes, owner-only receipts, replay, cancellation and delayed requests. |
| Products, categories, settings, sync and sales | Authenticated scoped reads and checkout. Cashiers get filtered fields and own invoices. Product and policy changes, voids and cross-cashier records require extra Admin grants. |
| Members, roles, stock, accounts, reports, exports, diagnostics, audit, snapshots and backup jobs | Administrator. Checked operation-level denials, report totals, stale product version, valid archive and refused archive path. |
| WebSocket events | Authenticated upgrade and per-topic authorization. No mutation handler. |

[Wire conventions and compatibility decisions](API_CONTRACTS.md#executable-retail-subset-for-pos-08) include the literal local scope and UUID headers. Errors use application/problem+json and server-generated correlation. OpenAPI is a checked file, with no interactive production endpoint. C07 verifies route count and generated file consistency. C08 tests actual clients and response projections.

## D. Database and financial integrity

PostgreSQL 18.7 on isolated SCRAM Unix sockets, maximum pool size 12. The migration ledger retains 001 and 002. [Migration 003](DATABASE_MIGRATION_STRATEGY.md#pos-08-migration-003) adds sessions, writer authority, outbox and inbox only. Upgrade tests preserve the original 13 business tables through v2 and v3 and verify the old 7.25 sale, 5.25 balance, 4.25 historical profit and next reserved invoice suffix 000099. Incompatible schema and duplicate upgrade fail safely. A separate restore cluster reconciled 20 protected tables. Safety copy plus staging and reconciliation took 191 ms in C03 on a small fixture.

C03 retained P1 exact-money, 20 checkout and 20 replay barriers, invoice allocation, stock, void, repayment and audit rollback checks. C08 observed at least two blocked PostgreSQL backends before releasing each race. Two distinct cashiers reading the last item yielded one 201 and one 409. Both clients subsequently read zero. Same-key concurrent checkout returned one sale ID. Two stock additions both applied. Concurrent voids restored once. Only one competing full repayment succeeded. Checks compare stock against movements, invoice uniqueness, tender net of change against payments, event links and stream head. No tested oversell, duplicated bill or historical rewrite.

## E. Identity

[The local policy](PERMISSION_MATRIX.md#p2-local-grants) defines Admin and Cashier grants. Credentials stay outside the renderer. C08 uses a migration owner, separate runtime and read-only dump login. One authorized setup won a two-request race. Both administrator sessions and two cashier identities operated independently. Logout, password, role and status changes, five bad attempts, unlock, invalid token, expired session, provisioning secret, login quota and fixation checks passed. The contract sweep observed 45 anonymous and 31 cashier denials. All 46 sender and frame checks were retained. Device labels are not trusted identities.

## F. Event reliability

[Event types, delivery and recovery](EVENT_ARCHITECTURE.md#p2-operational-stream) cover twelve v1 fact types. PostgreSQL captures committed facts in the writer transaction. C08 forced deferred triggers before rolling back and checked an unchanged cursor afterward. A leased event survived restart. After expiry and a failed handler, two competing workers produced one successful claim. Interrupted consumption rolled back the effect and inbox marker. Duplicate delivery produced one effect. Changed or malformed content was refused. Eight delivery failures exposed a quarantined head through diagnostics. No automatic removal. Socket clients receive scoped invalidations and refresh committed state. Tests covered cashier sale ownership, product and dashboard updates, setting refresh, forbidden subscriptions, revocation and reconnect. These are local delivery checks.

## G. Electron

In API mode a separately started server owns writes. Electron refuses database settings, verifies readiness and API version and never falls back. The trusted bridge bounds argument size and queue depth and discards actor hints. Local command markers hold keys and digests. A lost HTTP response after commit, socket loss while waiting on a row, an unavailable service before submission, expired session, server restart and a closed database pool were exercised. Existing receipts were recovered and an absent key was sealed against late use. A changed bill after an earlier committed request was refused for review. Profile deletion, simultaneous device loss, power failure and unobserved responses after a local marker is cleared remain outside this evidence.

C09 and C10 drove real Linux Electron windows through setup, login, navigation, product selection, checkout, discount, tax, change, receipt attribution, password changes, users, repayment, PDF, workbook and backup. C10 used a separate Node process without desktop database configuration. The API supplies financial receipt data. React renders the receipt. The print adapter opens the native dialog. Electron creates the desktop PDF in a sandbox with JavaScript disabled and controls save paths. C08 separately checked an HTTP PDF by extracting invoice text with pdftotext. C11 and C12 checked unpacked Linux x64 startup in both modes and legacy launchers. No physical printing or signed installer claim.

## H. Security and dependency findings

[Security findings](SECURITY_FINDINGS.md#p2-local-review--16-december-2026) explain all eleven moderate builder entries. C13 and C15 found zero in the desktop runtime graph and backend graph respectively. C14 returned 1. No forced downgrade or suppressed advisories. Remaining release checks include packaging, trusted certificates, credentials, protected storage, retention and site-specific grants. No critical finding was identified by these local checks. No penetration-test or production assurance claim.

## I. Execution and failures

[Machine evidence](PHASE2_CHECKS.json) includes pre-extraction runs, intermediate attempts, final commands, two additional C08 repetitions, host metrics, checksums and working-tree inventory. Commands below ran in `POS-System-/pos-app` on Ubuntu 26.04.1 x64, Node 24.21.0, npm 11.19.0, Electron 45.7.0 and PostgreSQL 18.7. Each test supervisor received fresh credentials and checked target identity. Network and local process restrictions required approved execution of npm lookups and disposable database supervisors.

| ID | Command | Exit | PASS lines |
| --- | --- | ---: | ---: |
| C01 | `npm run test:guard` | 0 | 0 |
| C02 | `npm run typecheck` | 0 | 0 |
| C03 | `npm test` | 0 | 9 |
| C04 | `npm run build` | 0 | 0 |
| C05 | `npm run api:build` | 0 | 0 |
| C06 | `npm run api:spec` | 0 | 0 |
| C07 | `npm run test:boundaries` | 0 | 1 |
| C08 | `npm run test:api` | 0 | 10 |
| C09 | `npm run test:ui` | 0 | 2 |
| C10 | `npm run test:desktop-api` | 0 | 3 |
| C11 | `npm run test:package` | 0 | 3 |
| C12 | `npm run test:package-api` | 0 | 1 |
| C13 | `npm audit --omit=dev --fetch-retries=1 --cache /tmp/securestore-npm-cache` | 0 | 0 |
| C14 | `npm audit --fetch-retries=1 --cache /tmp/securestore-npm-cache` | 1 | 0 |
| C15 | `npm audit --prefix services/core-api --cache /tmp/securestore-npm-cache --fetch-retries=1` | 0 | 0 |
| C16 | `git diff --check` | 0 | 0 |

The pre-extraction selection had seven successful commands and one failing full audit. The final selection had 15 successful commands, one failing full audit and zero skipped commands. All eight final test commands including the guard exited 0. There were 29 named PASS lines. Some cover multiple assertions and some repeat workflows in different modes. Individual case totals and skip counters are unavailable from the scripts and are recorded as null. Both additional API runs exited 0.

During development an invalid audit fixture omitted the mandatory description. The corrected test forces deferred triggers and verifies rollback. A later change placed an identity query before the repeatable-read export snapshot. It caused HTTP and Electron export failures. Restricting that transaction preamble to identity writes, command reconciliation and mutations restored the snapshot ordering. An initial binary PDF status assertion also failed once. The original failure did not record the actual status. Added safe diagnostics, exercised the renderer independently and reran the complete network suite successfully four times including the final selection. The specific cause of that single status failure remains unconfirmed.

## J. Local performance

C08 measured a warm local fixture with one product, two administrators' sessions and two cashier sessions. Four clients each made 25 sequential catalog reads concurrently. Client harness and API ran in one Node process on an Intel Core i5-8400H at 2.50 GHz with eight logical CPUs and 15,972,769,792 bytes reported memory. PostgreSQL ran separately. Results for this run follow.

| Sample | Count | p50 ms | p95 ms | p99 ms |
| --- | ---: | ---: | ---: | ---: |
| GET products, including response parsing | 100 | 5.22 | 9.49 | 16.51 |
| Mixed transaction durations across the suite, including forced lock waits | 107 | 3.14 | 309.34 | 566.85 |
| Published events from occurrence through publisher acknowledgment, including recovery exercises | 40 | 65.74 | 346.31 | 581.93 |

The reads took 147.16 ms overall, 679.51 requests per second with zero errors. Node consumed 190.17 CPU ms and held 213,835,776 RSS bytes at sample end. Four pool connections existed then. A product request to first WebSocket invalidation took 66 ms. This short sample excludes network distance, TLS and other devices. Transaction and event samples include synthetic contention. No site capacity or field performance inference.

## K. Handover and acceptance

The nested checkout is on `phase2/core-api` at the P1 checkpoint. P2 remains uncommitted. The [workingTree map](PHASE2_CHECKS.json) lists 17 modified paths, 16 deleted old paths relocated to shared packages and 47 untracked files. Parent documents remain outside that repository. The C# application and Next.js prototype were untouched. No production database, push, external deployment or P3 implementation.

- Architecture and regression gates passed in the tested Linux scope, including the independent server, contracts, scoped sessions, events and real desktop workflows.
- Integrity and local security checks passed in the guarded fixtures. Full development audit remains a release issue. See [remaining operational work](TECHNICAL_DEBT_REGISTER.md#p2-disposition--16-december-2026).
- **P2 local engineering gate passed. P3 is conditionally ready.** Obtain separate authorization and resolve installation ownership, data mapping and isolation criteria before schema or tenancy changes. Keep the single local scope until those controls are implemented and verified. No offline, LAN, multi-tenant or production readiness claim.
