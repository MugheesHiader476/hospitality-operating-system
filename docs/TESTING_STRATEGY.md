# Testing and verification strategy

Use requirement IDs and the suites below to link tests, fixtures, runs and release evidence. Use deterministic test data for workflow scenarios. Use authorized, genuinely labeled field records for claims about cameras, forecasting or real operations. Record version, timestamp, environment, data lineage, sample count, confidence intervals, exclusions, pass/fail criteria and artifacts per run.

| Suite | Scope and evidence |
| --- | --- |
| T1 Domain and optimization | Unit and generative tests for state machines, quantity/amount bounds, transitions, branch-local times, capacity, approval/priority rules and deterministic logic. Compare allocation against an exhaustive oracle on bounded layouts and candidate solvers on realistic traces. |
| T2 PostgreSQL and contracts | Run migrations, database constraints, tenant/branch row policy, idempotence, REST/WebSocket/event schema and provider contract tests on real PostgreSQL. Stress single-table, combinations, overlapping times, duplicate keys, cancellation, rescheduling, walk-in/online/queue collisions, retries and authority handoff with independent transactions. Check the final claims after commits, crashes and retries. |
| T3 UI and operational flow | Browser and mobile E2E for guest booking, check-in, queue, seating, layout, task, KDS, orders, payments and dashboards. Keyboard, touch, focus order, screen reader, status/colors, viewport/internationalization and reconnect tests. |
| T4 Vision and camera | Test enrolled camera input, replay and USB/recorded feeds, tracking consistency using IDF1 or HOTA, posture/table association, temporal event recognition, threshold calibration, shadow operation and health across multiple streams and failure conditions. |
| T5 Dataset and prediction | Dataset checksums, rights/label lineage, annotation agreement, model input/output, split leakage and reproducibility checks. Forecast backtests use walk-forward boundaries and venue holdouts, compare against baseline, report MAE/bias/coverage by horizon and case. |
| T6 Security and privacy | Automated and manual checks for scoped access across DB/API/storage/reports/streams/exports/AI, least privilege, revocation, credential redaction, secure session behavior, input abuse protections, retention, approved camera destinations and provider verification. |
| T7 Load and reliability | Measure booking and dashboard latency under representative concurrent branches, cameras and staff. Interrupt WAN and LAN, crash a writer/worker during commits, simulate delayed/duplicate events, service failures and provider outages, verify clocks and replay. Restore encrypted backups into an isolated environment and verify claims, orders and payments by checksum and domain invariants. |
| T8 Pilot acceptance and regression | Observe real authorized lunch/dinner shifts with venue staff, record false positives and missing workflows, verify human correction, continuity and response to degraded views. Run regression gates on release. Log candidate versions, traffic and field conditions. |

## Proposed targets and evaluation

| Target | Measurement and workload |
| --- | --- |
| Table occupancy accuracy ≥95% | Per-table labeled five-second evaluation windows, sampled across held-out venues, time of day, occlusion and table type. Report occupancy class confusion, balanced accuracy and per-class recall as well as target accuracy. Include unknown coverage and an all-window score counting abstentions as misses. |
| Exact table guest count accuracy ≥95% | Exact matches per labeled table window against independent ground truth, stratified by party size and visibility. Report all-window and answered coverage, plus absolute error, including zero counts. |
| Waiter interaction F1 ≥90% | Match one-to-one events by table and annotated temporal overlap using a locked tolerance. Include staff pass-bys as hard negatives and report precision and recall separately. |
| Normal dashboard update within 3 seconds | Provisional p95 from committed/reliably captured event to authorized client render, measured separately for core facts and edge events. Capture begin/end at synchronized clocks and report backpressure and stale recovery. |
| Reservation allocation within 1 second under normal load | Provisional p95 from receipt at authoritative API to committed result, excluding client travel and separately reporting conflicts. Benchmark parties and mix of seating/combination or contention scenarios. |
| Zero double bookings in tested concurrency scenarios | Run repeated colliding writers, combinations, restarts and timeouts. Count overlapping active claims and inconsistent receipts from the committed database and emitted events. |
| Camera disconnection detection within 15 seconds where feasible | Clock fault injection to staff-visible unhealthy state for a supported profile, with outage, freeze and reconnect tests. Report detector and propagation latency and failure conditions. |
| Wait-time prediction MAE below 5 minutes | Later target. Compute from guest-visible estimate time to actual verified seating, including censoring or a separate report for abandoned queues. Report bias and interval calibration by party size and branch. |

Initial workload for benchmark design is a provisional branch with 40 tables, 8 concurrent camera streams, 20 connected staff clients and a 20 simultaneous booking request burst. Add a multi-branch profile, a sustained baseline derived from pilot volume, and a sustained and disruptive stress profile for hot inventory. Tune workload and report percentile definitions, run duration, warm-up and hardware after pilot traffic assumptions are confirmed. Set the evaluation sample size and matching thresholds before reviewing test outcomes. Bootstrap or report confidence intervals by venue or session to account for temporal dependence. No targets are recorded as achieved in Phase 0.

## SecureStore regression contract

**Do not execute the current tests against inherited settings.** Audit only. All S cases below are proposed.

| Script in pos-app/tests | Observed behavior | Replacement |
| --- | --- | --- |
| `services.cjs` | Electron module stub, real init, migrations and seeds, role/category assertions, fixed administrator login expectation without creating that account, session and lists. `db:stress` just aliases npm test. | Provision isolated cluster, run seeded and interactive setup separately, validate actual product fields and commands. Add independent-connection races |
| `ui-smoke.cjs` | Temporary POS_DATA_DIR and actual main bootstrap. Existing sign-in causes early success. Fresh path mutates accounts, product, sale, debt, reports and backup. Assumes one row and PascalCase NetTotal. | Force both paths in distinct fixtures. Assert committed DTO, payment amounts and report contents. Keep synthetic artifacts private, suppress input and body dumps |
| `package-smoke.cjs` | Launches Linux unpacked executable with inherited PG settings, polls window log, claims private SQLite initialization. | Verify isolated DB fingerprint and packaged preload policies, run synthetic checkout/restart and assert persisted receipt. Check actual installed targets separately |

**Isolation fixture** — Start a disposable PostgreSQL cluster per run on a private network with no production route, generated restricted credentials, random run UUID and disposable data/export directories. No inherited connection, seed, provider or backup secrets. Provision a marker through a separate test supervisor. Before migrations, seed, application boot or child-process tools require expected endpoint, engine, database, restricted role and marker match by read-only handshake. Missing or wrong evidence aborts. Pass the same verified target explicitly to all children. Use independent database connections for races. Dispose only the known fixture via the supervisor. If isolation is unavailable, skip with a visible blocker. Never substitute a shop connection.

| Case | Test and measurable acceptance |
| --- | --- |
| S1 • T2/T6/T7 | Reject missing, wrong and reused targets before a single write. Exercise fresh install, matched legacy and unsupported drift, repeated migrations and forged checksum. Two concurrent runners produce exactly one history row per change. Inject mid-step failure and prove no partial transactional change. |
| S2 • T2 | For each query group in the [mapping audit](EXISTING_REPOSITORY_AUDIT.md), compare exact keys, types, nulls, ID round-trip, updated row counts and authorized columns against PG. Test nonempty and empty, booleans, DATE, bigint, NUMERIC, DST midnight and placeholders. Zero undefined mandatory fields. |
| S3 • T2/T6 | Two initial setup attempts including unattended path yield one initial admin. Concurrent demotions leave one active. Verify threshold, expiry, disabled, password reset and role change. Deny wrong sender/frame, unauthorized channel, cost field, actor substitution and cross-user invoice. Audit failure rolls back sensitive change. |
| S4 • T1/T2 | Race 20 separate same-day checkouts with sufficient stock, assert 20 distinct committed numbers. Repeat same key 20 times including lost reply for one result. Changed payload conflicts. Test prefix gaps, midnight, stale price, exact/over/under tender, discount cap, tax tie and overflow. At 2 decimals, gross 1000 minor less 100 discount and 10% tax on 900 yields 990 due before tender. Tender 1000 yields change 10. Compare ledger, receipt and report. |
| S5 • T2/T7 | Two independent buyers for last unit yield one sale and one movement. Race edit, adjust, disable and void with opposite SKU order. After each run verify old + delta = new, chain continuity, sum and no negative quantities. No duplicate active barcode. |
| S6 • T2/T7 | Two dues 300 and 500 minor, repayment 450 allocates 300 then 150, leaves 350. Duplicate replay leaves 350. Race excess, void and repayment. One valid reversal, one inventory return where eligible, zero unaccounted payments. |
| S7 • T3/T6 | Review, commit, restart and reprint. Compare original item snapshots after price edits. Reconcile PDF and XML cells against independent ledger by date, repayment, void and profit, including special characters. No silent zero on failed read. No private data in logs. |
| S8 • T2/T7 | Reject corrupt, untrusted, missing-sidecar and incompatible archives. Simulate missing tools, failed safety copy, disk full, orphan snapshot and competing job. Restore approved synthetic dump into **another isolated** cluster. Compare counts, hashes and domain totals. Record measured RPO/RTO. No active-target overwrite. |
| S9 • T3/T6/T7 | P1 verify clean locked build, both TS projects, Linux launchers, packaged isolation and receipt workflow on each supported platform. P2 replay same command suite separately through IPC and HTTP, compare errors, audit and totals. P4 validate focus, print and responsive rendering. |

Repeat contention schedules with seeded interleavings and record repeat count, retry rate and worst stalls. Require zero invariant breaches across all runs. Inject failure before commit, after commit before reply and during projection. Treat unreachable suites as missing evidence. Keep test ID, requirement, source hash, schema version, environment, expected vs actual and redacted artifact digest in each release record.

## Integrated handoff scenarios

- P5/P10 T1–T3 — Submit two courses, split three portions across tickets, deliver one then two. One reservation of ingredients, no duplicate consumption on replay. Cancel before prep vs discard after prep. Transfer tables mid-service. Split a bill with a one-unit rounding residue, partial cash, provider retry and partial refund. Check exact conservation and pending tasks.
- P6/P7 T1/T2 — Five guests, only a four-seat table free, unapproved 4+2, approved 4+2 and a six-seat option, accessible-seat constraint and simultaneous queue acceptance. No over-capacity or partial claim. Agree with bounded exhaustive oracle. Preserve original allocation on failed move.
- P9–P12 T3–T6 — Spoofed source, expired grant, occlusion, camera failure, duplicate/out-of-order evidence and contradictory events leave authoritative state unchanged. User can correct under audit. Check dashboard freshness and scoped assistant citations.
- P13–P15 T6–T8 — Revoke staff while offline, partition during capture or booking, restore earlier epoch and replay outbox. No old writer commits after handoff, no duplicate effects, all scopes isolated. Field targets above require authorized genuine evidence.

## P1 executed baseline • 16 December 2026

The earlier script observations describe the original checkout. Current commands and exact outcomes are recorded in [the run matrix](PHASE1_CHECKS.json). From pos-app use `npm run test:guard`, `npm test`, `npm run test:ui` and `npm run test:package`. Every database child independently verifies the disposable identity before startup. No operator database or pre-existing account is needed. Use Node 24, PostgreSQL 18 server and client tools and a Linux desktop with pdftotext. Each script aborts on its first failed assertion. Null test counts indicate a runner without case-count output.

The [report](PHASE1_EXECUTION.md) maps S1–S9 evidence, real failures, query families and omissions. Independent PostgreSQL backends wait on a held lock before release. The 20-call tests use a bounded 12-client pool. Invariants cover duplicate invoices, payment and tender equality, completed and pending states, stock chains, line presence and sale audit. Isolated staging uses another cluster, a second private socket, registered synthetic dumps and row checksums. Do not infer site capacity, business acceptance, production recovery objectives or hardware behavior from these exercises.

## Phase 2 evidence

Use [the Linux instructions](../pos-app/README.md) for dependencies. All database suites start through `tests/isolated.cjs`. Contract checks verify generated artifacts, permissions, import boundaries and mode configuration. The service suite preserves P1 financial and restore checks. Network tests use real HTTP and authenticated WebSocket clients, held PostgreSQL locks and observed blocked backends, abrupt disconnects, publisher interruption and restart. Test-only failures and forced lease expiry are confined to synthetic clusters. The temporary database failure closes and reopens the application pool. It does not simulate hardware loss. The desktop suite drives a separate API process after removing database settings from Electron. Package checks cover window readiness. See [actual invocations and outcomes](PHASE2_CHECKS.json) and [scope of evidence](PHASE2_EXECUTION.md).

## Phase 3 • repeatable evidence

Run from `POS-System-/pos-app` using [the Linux prerequisites](../pos-app/README.md). Keep the guarded disposable PostgreSQL supervisor for all database validation. Never pass an inherited business connection or invoke fixture children independently. [Execution evidence](PHASE3_CHECKS.json) separates baseline3, development attempts, p3final, recheck3, accept3 and tenantEvidence.

| Gate | Rehearsal | Assertion |
|---|---|---|
| POS-01/02/07 | `npm test`, `npm run test:evolution`, `npm run schema:inventory` | Earlier 13-table import, exact v3, rollback, advisory concurrency, invalid mapping, retries, unchanged digests, validated constraints, regenerated physical catalogs |
| TEN-01 POS-09 | `npm run test:tenants` | Two businesses, three outlets, shared identity, identical product and customer names, unrelated invoice sequences, property overrides and empty new catalogue |
| RBAC-01/02 SEC-01/02 | `npm run test:boundaries`, `npm run test:api`, `npm run test:tenants` | Permission registry, missing proof, denied access, altered IDs, transaction reuse, branch worker fan-out, session rotation and revocation |
| POS-04–08 OFF-02 | Same suites plus `npm test` | Held SQL locks and independent blocked clients before release, concurrent sales, stock, void, repayments, durable replay and stream recovery |
| SEC-06 POS-07 | `npm run test:tenants` | Scoped customer markers in workbooks, PDF text and error handling, branch JSON, archive refusal and full second-cluster restore |
| POS-03/08 | `npm run test:ui`, `npm run test:desktop-api`, `npm run test:package`, `npm run test:package-api` | Linux desktop smoke, API process split and data replacement on branch change. Package checks cover startup only. |

Report command exit separately from assertion counts. Scope-header rejection exercises the whole branch route guard. Object substitutions and actual branch-specific reads exercise selected service paths. Do not infer coverage of all resource permutations. Keep synthetic timing samples separate from any field benchmark.

## P4 • T3, T6 and T8

Use [exact commands and exits](PHASE4_CHECKS.json) from POS-System-/pos-app. The existing identity guard and disposable PostgreSQL supervisor must run before any database test. Never point the harness at an installation. The desktop tests use actual main, preload, renderer, and API or guarded compatibility transport. Package tests cover startup. The evidence distinguishes individual assertions, grouped PASS lines and whole commands.

- `npm run test:studio` rebuilds the offline studies, uses a separate sandboxed test window without preload, checks selection and grid order, drawer focus and Escape, and writes preview captures.
- `npm run test:visual` builds and runs the guarded desktop/API workflow, waits for bundled fonts, disables transitions for capture, records screen and scope behavior, and verifies paired dimensions, axe, viewport overflow, zoom and image fingerprints. Linux requires the existing desktop toolchain, PostgreSQL, pdftotext, ImageMagick convert and identify and a usable display. Captures and observations are replaced on rerun. Archive the current evidence first if needed.
- Review both themes and actual changes at full resolution, especially tender, scroll areas, critical text and errors. Regenerate fingerprints only after explaining and inspecting an intended change, with `node tests/visual-verify.cjs --accept-reviewed`. Never update to conceal a failure.
- Preserve raw coverage limits. Repeat printed sums and concurrent tenant PDFs, including forced failures, on packaging or service changes. Check assistive hardware and real touch targets before deployment.
