# Stabilization register

The following table records the Phase 0 starting point. See the Phase 1 disposition below. Original impact was inferred from [source](EXISTING_REPOSITORY_AUDIT.md), including concurrency risks that may surface **after** row mapping is repaired. Blockers precede multi-device use. S-numbers refer to [exit tests](TESTING_STRATEGY.md).

| ID / priority / owner | Evidence and failure mode | Change and exit |
| --- | --- | --- |
| D01 Blocker • QA | Three scripts inherit PostgreSQL selection. Launch also migrates and seeds. | Isolate before any boot. Reject unexpected endpoints before writes • POS-01 S1 |
| D02 Blocker • database | Unmapped keys across services, host dates, global NUMERIC cast, legacy rewrite, startup DDL. | Explicit typed result contracts, exact decimals, native statements, version ledger • POS-02 S2/S4 |
| D03 Blocker • finance | `saleService:129–134` uses prefix/day count + 1. Gaps can collide, racing clients see identical counts. Unique invoice may abort one, and retry after lost acknowledgment can create another sale. | Lock branch/series/day counter by atomic increment returning allocated value inside sale, seed from verified maximum plus collision review, unique invoice and command key. Preserve voided numbers • POS-04 S4 |
| D04 Blocker • stock | Sale uses guarded relative decrement with rowCount, but movement old/new derive from earlier read. `stockService.adjustStock` reads then sets absolute. Product edit also replaces quantity. Name/brand and barcode checks race. | Lock sorted SKU rows, verify quote/version and active state, separate stock corrections, conditional delta returning final value, derive old from delta, unique normalized active name/brand and nonempty barcode after review • POS-05 S5 |
| D05 Blocker • finance | `voidSale` checks before unconditional update, adds stock and leaves payment records. Concurrent void can restore twice. Repayment reads pending set without locks then inserts and updates. | Serialize account → sale IDs → sorted SKU. Conditional transition once, record reversal/refund disposition, lock and recompute due before FIFO allocation. Reject excess. Deduplicate across reconnects • POS-06 S6 |
| D06 High • identity | First-admin check uses pool helper inside tx. Seeder has separate existence logic. Last-admin check, failed attempts and password validation use unlocked reads. | One installation row lock for all setup paths and admin-set changes, compare credential version, atomic failure increments and session revocation • POS-03 S3 |
| D07 High • finance | Policy values read outside sale transaction, request sets tax rate, client receipt uses preview lines. Binary math and differing discount allocation affect reports. | Lock policy snapshot, persist line allocations and immutable receipt, render committed result only • POS-04 S4/S7 |
| D08 Blocker • recovery | `backupService` busy guard, list-only verify, wrong success wording, nontransactional disk side effects, integer size, no applied retention schedule. | Disable misleading actions until staged recovery works. Durable snapshot payload and retryable materialization. Test lost file and failed audit • POS-07 S8 |
| D09 High • client | IPC shapes use any, checkoutProducts called before promise resolution on two routes, oversized UI and report modules, optional fallback empties. | Narrow projections, generate contracts, split rendering from queries, errors distinct from empty • POS-03 POS-08 S3/S7 |
| D10 Medium • release | SQLite guidance, dependency remnants, developer-specific codemod, inconsistent web build and two lock formats. | Quarantine codemod, prove legacy import needs, pin approved builds, reconcile operator guide • ENG-02 S1/S9 |

`withTx` binds BEGIN/COMMIT/ROLLBACK to one client. Preserve inline audit on critical writes. A lost commit response is ambiguous despite the current rollback wording. Query the durable command outcome before retrying. A DB rollback cannot retract a JSON file already renamed. Stage the complete snapshot in the same DB transaction and export by immutable ID, then reconcile unreferenced files without automatic deletion.

## P1 disposition • 16 December 2026

See the [task register](PHASE1_TASKS.json) and [run evidence](PHASE1_CHECKS.json). Priority above is the original impact.

| IDs | Local evidence | Residual work |
| --- | --- | --- |
| D01 | Guarded private clusters, negative identities, Linux launch scripts and app exercised | Inventory the authorized site independently |
| D02 | Native pg, scoped transactions, migration checksums and catalog checks, interruption rollback and matched upgrade passed | Installed drift, exhaustive DTO/null coverage and deployment grants |
| D03 | Counter after historical suffix 98, 20 distinct requests, 20 duplicate submissions and failed transaction recovery | Persist client intent across process death and agree series and timezone |
| D04 | Locked products, conditional checkout, edit versions, active uniqueness and movement chains passed | Additional mixed disable and edit races, high-volume load |
| D05 | Serialized repayment and conditional void, FIFO and one restock verified | Agree cash reversal and refund accounting before operational use |
| D06 | Bootstrap lock, demotion race, lockout, administrative unlock and password revocation tested | Shared identity and device revocation are later work |
| D07 | Exact amounts, policy locks, receipt values, cent allocation and report snapshots verified locally | Persist complete original receipt branding, test restart reprint and fiscal policy |
| D08 | Staged cross-cluster recovery, private archives, DB-backed product snapshots and automatic due checks tested | Authenticate offsite manifests independently, reconcile unregistered files, rehearse disaster operations |
| D09 | Resolved product filters, tighter projections, transaction snapshots and generated export checks | Remaining broad types and component size, typed ports in P2 |
| D10 | PostgreSQL instructions, retired codemod guard, clean npm lock install and packaged startup | Build-tool audit findings, signed artifacts and other OS coverage |

## P2 disposition • 16 December 2026

| ID | Evidence and residual work | Gate |
| --- | --- | --- |
| POS-08 / T2 | One application and a scoped session per request replace privileged IPC arguments. Some legacy row types remain broad. Finish typed SQL projections and pagination for large catalogs and reports. | Before scaling beyond the local workload |
| POS-08 / T3 | An opaque command marker supports retry across a retained desktop profile. Recovery after lost storage, native printer confirmation and manual archive cutover remain operational work. | Hardware and deployment |
| ENG-02 / T6 | Runtime and archive grants tested. Builder graph still reports eleven moderate findings. Validate server packaging, TLS certificates, protected credentials, retention and signed builds. | Release |
| ENG-03 / T7 | Outbox is ordered per installation. One blocked sequence stops following events. Sessions, command receipts and events accumulate. Define retention, alerting, repair and replay runbooks with the owner. | Deployment |
| TEN-01 / OFF-02 | Literal local scope, process-local subscriptions and quotas, no distributed fencing or disconnected writes. | Separately authorized tenancy and synchronization phases |

## Phase 3 follow-up

| ID | Owner and gate | Exit evidence |
|---|---|---|
| P3-D1 | Release engineering • packaging | Replace affected glob/minimatch chains with supported compatible dependencies. Audit and package on each supported OS. |
| P3-D2 | Reporting • investigation | Original intermittent P2 PDF error remains unexplained. Preserve sanitized correlation and timing, repeat at larger volume with target fonts, check pool and stream cleanup under interruption. |
| P3-D3 | Operator and owner • migration | Approve mapping, fiscal and time policy, rehearse real installation copy under separate authorization and prove grant separation, encryption and offsite recovery. |
| P3-D4 | Identity • site | Add verified membership invitation, owner recovery, MFA and device proof. Review database role inheritance and secret management. Provisioning secret must be withdrawn after setup. |
| P3-D5 | Backend • scale and recovery | Test large outlet counts, worker fairness, slow consumers, ongoing publisher loss and long reporting sessions. Rehearse selective business recovery and encrypted backup rotation. |
| P3-D6 | Product and privacy • later modules | Authorize retention and deletion by record class, jurisdiction and hold. Reconcile pending commands before role transfer. Verify custom-role desktop behavior and date boundaries on target sites. |

## Phase 4 • UX-04, POS-08

| Item | Exposure | Close when |
| --- | --- | --- |
| P4-01 Desktop packaging dependencies | Eleven moderate development findings remain. Forced remediation changes electron-builder incompatibly. | Isolated toolchain upgrade passes packaging, start, file handling and repeat audit. |
| P4-02 Intermittent report failure | Parallel PDF and printed content checks pass locally. Earlier cause remains unknown. | Preserve non-sensitive failure code, pool and renderer timing on recurrence, reproduce and verify correction. |
| P4-03 Accessibility and throughput | Automated visual comparisons and single-host times cover selected states. | Observe real cashier tasks, scanner, printer, touch, forced colors, screen reader, large catalogues and multilingual wrapping. |
| P4-04 Rendering and data volume | POSPage still coordinates settlement. Bridged utilities and full in-memory filtering remain. A studio page mounts only 12 of 1,000 rows. | Profile real volumes, split remaining views incrementally and introduce scoped server paging if justified. |
| P4-05 Scope and availability | HTTP health is sampled. Background changes to management data may require a refresh. Preference persistence does not implement full translation or regional accounting. | Exercise long disconnects and conflicting edits, add richer freshness and validate locale requirements with the owner. |

Prior site gates remain open, including installation ownership mapping, independent recovery custody, trusted deployment and fiscal policy.

| P3-D2 / P4-02 update (18 Dec 2026) | Reporting | **Mitigated, still open.** Found a shared, pre-authentication 24-per-minute export budget that can return 429 for a report depending on window alignment. It is now per credential (ADR-034 follow-up, `http.ts`). Original failure unconfirmed. If it recurs, run `POS_PDF_STRESS=<n> npm run test:api`, which records every status and timing. |
