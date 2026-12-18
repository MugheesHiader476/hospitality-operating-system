# SecureStore POS • Phase 1 execution record

15 December 2026 • Local work only. [Status](PROJECT_STATUS.md) • [Task and defect register](PHASE1_TASKS.json). All fixture records are synthetic. No site, credential in use or business database was inspected.

## Checkpoint 1 • scope and baseline

Parent `hoteldataset/` has the accepted design, AGENTS and handover files outside Git. The clean nested `POS-System-/` main and origin/main started at `b6e1db5d7d2e5bc4b895c86ba6648f7e0e7514b9`, 226 tracked paths. Created `phase1/stabilization` locally. Commands below run from `POS-System-/pos-app/`. No .NET, Next.js, external release, dataset, hotel schema or extraction work.

Ubuntu 26.04.1 LTS x86_64, Node 24.21.0, npm 11.19.0, PostgreSQL 18.7 server and tools, local Linux display with sandboxed Electron, pdftotext. Original npm lock SHA-256 `f08e92dd72df2d486534a2361698c9eaaab2e2ba9f27b7e36e72b6bd561b901c`, Electron 39.8.10, builder 26.8.1, Vite 7.3.5. The scripts use assertions and process exits. No per-case pass, fail or skip totals are emitted. Exit 1 aborts the script at its first failure, so later assertions have no evidence from that run.

| Original check | Exit | Evidence |
|---|---|---|
| `npm ci --ignore-scripts --no-audit --no-fund --fetch-retries=1 --cache /tmp/securestore-npm-cache` and `node node_modules/electron/install.js` | 0 each | 475 packages. Sandbox DNS failed first with retries 0 and during Electron fetch. Network retry approved. |
| `node tests/isolated.cjs guard` | 0 | Sandbox denied PostgreSQL process launch first. Approved local run proved owner, marker and private socket, rejected seven unsafe configurations. |
| `npm run typecheck` and `npm run build` | 0 each | Static checks missed runtime errors. |
| `node tests/isolated.cjs baseline` | 1 | Original service runner expected a preexisting login at services.cjs line 29. |
| `node tests/isolated.cjs ui` | 1 | Original UI reached createProduct and failed at line 54. |
| `node_modules/.bin/electron-builder --linux --dir -c.npmRebuild=false && node tests/isolated.cjs package` | 0 | Window signal only. Original SQLite wording unreliable. |
| `node tests/isolated.cjs probe` | 0 | Temporary observational probe. Setup and login succeeded. Setting key missing, opening stock failed with SQLSTATE 23502, returned productid instead of expected key, checkout rejected undefined price. Dump succeeded, restore blocked its own safety copy with busy message. |
| `npm audit --json --fetch-retries=1 --cache /tmp/securestore-npm-cache > /tmp/securestore-phase1-audit.json` | 1 | 32 findings including 2 critical, 19 high, 9 moderate and 2 low. Earlier sandbox DNS failure gave no evidence. |

The temporary baseline and probe modes were retired after reproduction. Only the guarded current suites are shipped. Bootstrap uses a random private directory, generated SCRAM role, no TCP listener, fresh source and marked recovery DBs. Static baseline was unchanged except for isolation infrastructure.

## Checkpoint 2 • stabilization in progress

Replaced SQL translation and case assumptions, added transactional migration history, guarded commands, money calculations, row locking, session checks, archive integrity and isolated staging. Initial build and type checks passed after correcting request types. First new service run caught an optional field discrepancy between initial result and JSON replay. First two new UI checks caught PKR formatting rounding the fractional digits away even in the PDF. Normalized command outcomes and set two explicit display decimals. Reruns and upgrade evidence follow.

## Checkpoint 3 • defect-driven reruns

`npm test` failed in sequence on replay shape, then a real terminated PostgreSQL backend (unhandled checked-out client error), then an IPC inventory mismatch from two unused constants. Returned the stored JSON representation on both paths, attached client error handling, removed the unused constants, and cleared the matching in-process throttle on administrative unlock. The next `npm test` exited 0, including the isolated dump and actual restore. Earlier `node tests/isolated.cjs ui` failures on decimal formatting were followed by a passing `npm run test:ui`. `node tests/isolated.cjs upgrade` exited 0 against DDL captured from the original commit. `npm run test:package` exited 0 with builder 26.18.0. Later `npm test` and `npm run test:ui` exited 0 after adding drift checks and report changes. Expanded service run `npm test` exited 0 with an independent second cluster, a missing dump tool during safety copy, exact combined discounts, and 168 ms for the successful safety copy, restore and reconciliation on the tiny local fixture. This measures one exercise only.

Initial compile iterations also caught incomplete request and DTO changes. TypeScript caught the optional collection field during report hardening. `npm run typecheck` passed after aligning the type to the mandatory projected column. No original business data, installed database or real user session was used.

# Final execution report • 16 December 2026

## A. Scope and disposition

**Partially complete.** Local PostgreSQL and Electron stabilization is implemented. No site release or backend extraction is authorized. Original and final HEAD `b6e1db5d7d2e5bc4b895c86ba6648f7e0e7514b9` on local branch `phase1/stabilization`. Changes remain unstaged and uncommitted. [Exact modified and created file inventory](PHASE1_CHECKS.json) records 37 modified and seven new nested paths. The additions are `electron/database/commands.ts`, `shared/money.ts`, `tests/fixture.cjs`, `tests/guard.cjs`, `tests/isolated.cjs`, `tests/legacy.sql` and `tests/upgrade.cjs` under pos-app.

Modified the two READMEs, root environment template, desktop database, security, service, preload and IPC paths, package manifest and lock, historical codemod guard, types, checkout, management screens and three original test scripts. Agriculture seed categories, existing tables, cash and account checkout, settings, inventory, administrator and cashier workflows remain. Recovery now stages a separate database. Direct destructive replacement is unavailable. No operator data, live service, push, deployment, C#, Next.js, camera or dataset work.

Outside Git the workspace updates AGENTS.md and the existing status, feature registry, decision log, roadmap, debt, security, testing, migration and preservation documents. Added this report, PHASE1_TASKS.json and PHASE1_CHECKS.json. Preserve these separately from the nested repository.

## B. Defects and scope decisions

The local task review records 29 verified and 18 partially verified entries. The [47-entry machine-readable registry](PHASE1_TASKS.json) maps the prompt sections to findings, affected paths, symptoms, root causes, tests, evidence and limits. D01–D10 and F1–F8 retain their original impact ratings in the parent registers. A verified local scenario does not close unrelated release criteria.

| Finding and severity | Original behavior and correction | Regression result |
| --- | --- | --- |
| D01, F1 critical | Smoke tests could inherit real connection settings. Database and backup paths had embedded defaults. Explicit configuration, generated identities and marker checks now isolate startup. | All final database children proved isolation first. |
| D02 critical | SQL rewriting and folded keys broke settings, product IDs, prices and invoice totals. Replaced adapter and projections, added ledger, scoped transactions, checked parser bounds and pool error handling. | Original 23502 and undefined price reproduced. Installation, upgrade, interruption and key assertions passed. |
| D03–D05 critical | Count-based numbers, retries, stale inventory, unlocked pending bills and repeated voiding risked integrity. Added counters, receipts, ordered locks and conditional writes. | Real overlap, replay, last-unit, edit, FIFO and void tests passed. Original races were identified by source inspection. No fabricated before-fix race results. |
| D06, F2–F4 high | Bootstrap, lockout, revocation, cashier cost filtering and policy scope were inconsistent. Added locking, auth versions, awaited allowlists and trusted policy checks. | Setup, two-admin demotion, denial, unlock, actor and invalidation checks passed. |
| D07, D09, F6–F7 high | Binary previews, report allocation, hidden fractional digits and broad export/log surfaces. Shared cents, committed receipt values, snapshot exports, explicit display precision and bounded IPC. | PDF assertion caught rounding. Readable PDF, spreadsheet, UI and sender checks passed on rerun. |
| D08 critical, F5 high | Recovery refused its own safety backup. A listing was insufficient to prove integrity. One lock now covers verification, safety copy and isolated staging. | Cross-cluster restore and negative cases passed. |
| D10 medium, F8 high | SQLite instructions and obsolete dependencies conflicted with the pg app. Retired codemod, updated guide and locked dependency graph. | Clean install and Linux launch passed. Development dependency audit remains open. |

## C. Database and preservation

PostgreSQL 18.7 ran as temporary non-networked clusters with fresh SCRAM credentials, private directories and dedicated non-superuser database owners. The supervisor discards inherited connection variables and checks directory identity, socket, marker, database owner and disabled TCP through read-only psql. Child checks repeat before importing app modules. Source and recovery used separate sockets and clusters in the final service run. Teardown stops owned servers and checks the marker and postmaster state before removing generated resources.

**S1 and S2.** Verified simultaneous fresh migrations and seeding, two ordered history entries, compatible adoption, a partial schema refusal, duplicate-key rollback and retry, repeat migration and seeding, a changed column, a changed checksum, and FK rejection. The legacy fixture loads original SQL from b6e1db5d. Before and after upgrade, per-table counts and deterministic digests of original fields agreed for all 13 tables. New attributes alone were excluded. The synthetic conflict was corrected only after proving failed migration left the prior snapshot and no ledger.

| Legacy table group | Before and after migration |
| --- | --- |
| Roles, users, categories, customers | One row each with all original IDs and links preserved |
| Products | Two rows, original selling price 7.25, cost 3 and stock 9 on the invoiced SKU |
| Sales, sale items, payments, movements | One row each, invoice suffix 98, net 7.25, paid 2, due 5.25, profit 4.25 and movement 10 to 9 |
| Settings, audit logs, backup logs, product backups | Seven settings including OLD prefix and one row in each history table |
| First new sale after upgrade and seed | Sale ID 2 and suffix 99. Prior net stayed 7.25 |

Query coverage includes initialization, schema catalog, seeds, first-run setup, credentials and role changes, settings, category and product CRUD excluding deletion, barcode, activation, stock history, customers and account lookup, checkout, invoice detail, payment and FIFO, void, audit, backup history, dashboard, daily, product, cashier, range, PDF and workbook paths. Typed checks include null, Boolean, bigint, NUMERIC, literal question mark, date rollover at New York midnight on a DST transition date and ISO timestamp. A synthetic audit failure preserved stock, movements, sale, items, payments, audit count, counter and command receipt state. Terminating the current disposable backend rolled back a write. The same pool continued serving queries.

Remaining query coverage limits include legacy accounts without numbers, every malformed historical measure, expired timed unlock, every seeder environment path, production privilege failures, very large aggregates and full projection permutations. No line or branch coverage percentage was measured.

## D. Financial and concurrency results

For new transactions use integer minor units, basis points and half-up rounding at discount and tax calculation. Apply configured tax to discounted value. Invoice residual is distributed by the difference between rounded cumulative shares after line-specific reductions. Historical rows stay intact. The product and cashier policy is checked in the trusted transaction. Only cash is supported. The series uses local PostgreSQL business date and configured prefix, then an atomic transactional counter seeded from the maximum numeric suffix including voids. No gapless promise. Agree a site timezone before deployment.

| S4–S7 test | Observed result |
| --- | --- |
| 2.55 with 10% tax, tender 3 | Tax 0.26, net and payment 2.81, change 0.19, cost 1.25 and profit 1.30 |
| Two products, gross 11, line reduction 1, bill reduction 1 | Discounts 1.50 and 0.50. Product revenue 4.50 each, profit 2.50 each. Tax 0.90, net 9.90 and change 0.10 |
| Zero after full permitted discount, 0.01 sale, 0.05 half-cent tax tie, maximum NUMERIC(12,2) conversion | Exact local assertions passed. Maximum conversion is a helper test. Rejected excess precision, overflow, negative values, unsupported tender, excessive cashier discount, stale price, invalid quantity, tax mismatch and inactive SKU |
| 20 distinct calls, then 20 identical submissions | 20 unique invoice numbers, then one sale ID. Changed payload refused. First and repeated response agree after JSON normalization |
| Overlapping deltas, checkout, edit, last unit, opposite SKU order | Mixed stock reached 80. One stale edit rejected. Exactly one last-unit purchase succeeded. Chain and no-negative checks passed |
| Account bills 3 and 5, repayment 4.50 and replay | Oldest settled, second collected 1.50 and due 3.50. Additional 2.55 bills tested partial tender, excess and simultaneous settlement |
| Concurrent void, duplicate void and repayment versus void | One restock per void. Pending balance excluded after void. Payment records preserved. No automated cash refund |
| Electron UI | First cash sale 50. Second sale 50 with 10 upfront and 40 repaid. Extracted summary net 100 and XML net cell 100. Third sale two units at 50 with 10% discount, 10% tax, tender 100, change 1, stock 6. Receipt matched stored invoice, total, tax, discount and cashier |

The race harness holds a conflicting lock and waits for at least two blocked PostgreSQL sessions before release. The pool limit is 12 including the barrier client. Twenty callers do not mean twenty simultaneously executing backends. Tests verify stock continuity, tender less change against payments, invoice uniqueness, audit and item presence after stress scenarios. No unexplained monetary difference in the exercised comparisons. Pending business decisions include refunds, fiscal rounding, invoice series and credit policy. Changed payloads with the same operation ID fail. A committed original response can be recovered by replaying its actor, kind, UUID and payload. Renderer intent keys are in memory. After a process crash operators must reconcile before creating a new intent.

## E. Security and IPC inventory

All 46 registered routes reject an untrusted sender and a different frame. Scope below refers to shared/types.ts names and the corresponding trusted service functions. Every call passes the sender, frame, URL, request-size and maintenance checks. Read-only paths generally do not add business audit rows. Sensitive writes use transaction-bound audits. Sign-out is local. Authorization still relies on IPC for some trusted service entry points.

| Routes | Authentication, validated input and data scope | Audit or evidence |
| --- | --- | --- |
| AUTH setup status, create initial admin, login, logout, session status, change password | Public bootstrap only before an admin exists. Credentials are bounded. Session status and password change require a current user. Ignore supplied actor ID. No hash or internal auth version returned | Setup, login, lock, unlock and password writes. Checked session expiry, inactive user, logout and version invalidation |
| PRODUCTS all, search, by ID and CATEGORIES all | Active session, bounded search and positive ID. Cashier receives checkout fields only | Compared list, detail and search. No purchase cost in cashier results |
| PRODUCTS create, update, deactivate, activate, low stock and STOCK products, adjust, history | Admin. Validate names, category, barcode, prices, quantity, edit version, movement reason and adjustment UUID. Cost and history admin only | Movement, product change and snapshot audit |
| SALES complete, today and by invoice | Active cashier or admin, session actor, cart and policy validation. Cashier history is own only. Exclude line cost and private notes | Sale completion in transaction. Actor forgery and cross-user invoice denied |
| SALES range, void and DEBTS list, record payment | Admin, valid dates, IDs, amount, reason and UUID. Account information and cost reports restricted | Repayment and void audits. Conditional state checks |
| REPORTS dashboard, daily, products, cashiers, export PDF and Excel | Admin, dates where applicable, native destination dialogs, no saved path returned by IPC | Request and success audit for exports. Formula-like text escaped and private paths excluded |
| USERS all, create, update, unlock, ROLES all and AUDIT logs | Admin. Validate username, role, active status, target, password and bounded limit. No password hash returned | Account mutations audited. Concurrent demotions retained one active administrator |
| SETTINGS get, set | Active session with restricted cashier fields. Admin writes known validated rates, timeout, identity, toggles and subfolder | Settings changes audited. Invalid tax and path denied |
| BACKUP create, restore, restore from file, verify, history and PRODUCT BACKUPS get, read | Admin. Registered file names, checksums, native picker with location check, product ID and separate recovery marker. History uses base names | Creation and successful staging audited. Verification timestamp and failed dump status recorded |

Runtime audit found zero advisories. Full audit fell from 32 to 11 moderate entries in the builder chain around glob and minimatch. Removed unused better-sqlite3 and typings. Electron 45.7.0, builder 26.18.0, Vite 7.3.8 and tar 8.0.2 were verified in the Linux workflow. The explicit tar override crosses the builder and node-gyp declared major ranges. Recheck all installer platforms and remove it once upstream supports the corrected version. Avoided npm's breaking builder downgrade. Inflight, rimraf, glob and boolean deprecation warnings remain. Reviewed npm lock license metadata. Direct packages declare MIT except lucide-react (ISC) and TypeScript (Apache-2.0). This is an inventory only. Third-party notices, binary provenance and signing remain open.

## F. Recovery

**S8.** Automatic due check created a single automatic copy across two checks. A manual custom-format pg_dump used an exported repeatable-read snapshot. The private archive, manifest and both SHA-256 values were registered. Verification compared bytes, metadata and pg_restore listing. A missing sidecar, changed metadata, truncated and same-length changed bytes, path traversal and source database target all failed. A competing backup was refused during staging. Omitting pg_dump from a test-only tool directory forced safety-copy failure and released the lock. A subsequent valid safety backup and real single-transaction pg_restore into the independently provisioned empty cluster succeeded. Reuse of the now nonempty target failed. Active business totals remained unchanged. Safety and staging events intentionally add metadata to the source.

Final local safety copy, staging and reconciliation took **195 ms** for this small synthetic fixture. Catalog and migration checks passed. Sixteen protected tables matched by count and SHA-256 over ordered row digests, including identities, history, audit, users, policy, movements, payments, commands and counters. Independent queries also matched invoice count and aggregate tender/net, product stock, 3.50 due, ledger count, schema table count and enforced a foreign key. A missing new product snapshot file could be read from its checksum-verified database copy. The application never switched databases.

A current registered dump and separately protected metadata are prerequisites. Existing unregistered archives, unavailable source registry, changed data directories, production role separation, disk exhaustion at each write, abrupt power loss, cold startup on restored data and high-volume recovery remain unverified. No signed manifest, application-layer encryption, automatic deletion, key recovery, off-device replication or measured site recovery objectives. The archive is sensitive. An authorized operator must protect it, retain independent trusted copies, quarantine partial files, validate asset paths and review any later cutover.

## G. Test commands and evidence

[Machine-readable run matrix](PHASE1_CHECKS.json) contains exact commands, environment, exits and selected output, including the prior pass, failed compile iteration and final rerun. No per-case counts were supplied by the scripts. Counts are null in the JSON for pass, fail and skipped. No disabled test is counted as passing. The opening checkpoints retain baseline failures. Toolchain at initial inspection also included Python 3.14.4, about 57 GiB available, a local graphical display and no Xvfb. The original node_modules directory was absent. The sandbox blocked the first network dependency and audit attempts and PostgreSQL process launch. Only approved local retries were used. Individual baseline test counts were unavailable.

| Final command in pos-app | Exit | Evidence |
| --- | --- | --- |
| `npm run typecheck` | 0 | Both TS projects |
| `npm run test:guard` | 0 | Seven unsafe targets refused before child work |
| `npm test` | 0 | Node compile, guarded service and separate legacy upgrade runs |
| `npm run build` | 0 | Main, preload and renderer |
| `npm run test:ui` | 0 | Real Linux window, preload, setup/login, navigation, checkout, repayment, user changes, receipt and report PDF, workbook, tax and stock, backup, password and selected log exclusions |
| `npm run test:package` | 0 | Linux unpacked x64 binary and both repository launchers reached window-ready with two roles and two migrations. Startup only |
| `npm audit --omit=dev --fetch-retries=1 --cache /tmp/securestore-npm-cache` | 0 | Zero runtime advisories |
| `npm audit --fetch-retries=1 --cache /tmp/securestore-npm-cache` | 1 | 11 moderate development advisories |
| `git diff --check` | 0 | No whitespace errors |
| `bash -n run.sh && bash -n ../run-linux.sh && bash -n '../Start SecureStore POS'` | 0 | Shell syntax |


The test and tooling syntax check `for file in tests/*.cjs scripts/*.cjs; do node --check "$file" || exit 1; done` exited 0.

Other verification steps and intermediate failures follow.

- `npm install --ignore-scripts --no-audit --no-fund --fetch-retries=1 --cache /tmp/securestore-npm-cache` exited 0 after sandbox DNS errors with retries 0. `npm audit fix --ignore-scripts --no-fund --fetch-retries=1 --cache /tmp/securestore-npm-cache --json > /tmp/ss-fix.json` exited 1 with 12 remaining, one high. After pinning tar, repeated install and clean `npm ci --ignore-scripts --no-audit --no-fund --fetch-retries=1 --cache /tmp/securestore-npm-cache` exited 0. Clean install added 457 packages. `node node_modules/electron/install.js` exited 0. `npm audit --json --fetch-retries=1 --cache /tmp/securestore-npm-cache > /tmp/ss-final.json` exited 1 with 11 moderate. Final lock SHA-256 `80c7f31da58e7a5b7eb5afdf004b9efd88ac6e1f921746468c5058a27ed189ca`.
- Final log hardening initially left an unused error parameter. `npm run typecheck` and `npm test` exited 2 at compilation. The latter reached no database checks. Removed the unused parameter and repeated the full matrix above. The baseline bootstrap probe also used a clean PostgreSQL instance. The desktop session emitted nonfatal DBus connection diagnostics. The UI used native rendering, with save dialogs redirected to test files. No operating system print dialog or printer was used.
- Checked the change set across 44 nested paths, including a targeted scan of added text for credential literals, embedded database URIs, sandbox overrides, legacy SQL, destructive restore switches and local developer paths. No matches under the selected patterns. This check cannot prove the absence of secrets. No production network connection was needed.

## H. Remaining gates

| Gate | Disposition |
| --- | --- |
| Database | Exercised fresh, original-schema upgrade and drift gates passed on PostgreSQL 18.7. Installed engine, schema, extensions, privileges, data state, launch configuration and deployed versions unknown |
| Financial | Exercised comparisons passed. Owner confirmation needed for fiscal policy, cash refund disposition, historic exceptions, business timezone and series |
| Concurrency | Tested independent actors and service calls passed. Interrupted transaction and response replay covered. Durable renderer recovery after process death and unrestricted multi-device use remain open |
| Security | Tested IPC denials and configuration checks passed. Build audit remains nonzero. Site access, historical rotation if applicable, identity provisioning and signing require owner involvement |
| Recovery | Real second-cluster drill passed. Production backup custody, full-loss rehearsal, retention, disk-full and recovery targets remain open |
| Testing and regression | Linux workflow passed. No exhaustive query branch coverage, unattended bootstrap race, restart reprint, native file-picker exercise, physical receipt printer, cash drawer, scanner, Windows installer, signed AppImage or deb validation |

There was no permission to access a genuine installation or business data. Keep production migration, cutover, credential rotation, destructive changes, publishing and pushes behind separate approval. Preserve the Phase 0 master specification. No hospitality behavior was added.

## I. Phase 2 readiness

**Conditionally ready for an authorized extraction effort.** Existing cash, stock, settlement, migration and recovery tests provide a regression baseline. The next phase still requires an explicit owner instruction.

| Area | Readiness | Boundary to address |
| --- | --- | --- |
| Transport-independent rules and NestJS extraction | Conditionally ready | Shared money and command helpers, scoped pg executor and domain tests exist. Extract actor and permission context from singleton session and handlers before adding another transport |
| Versioned API and expanded authentication | Conditionally ready for design | Freeze DTOs and error contracts, validate per route, preserve receipts and define device and revocation semantics. HTTP parity has not been run |
| Native integrations | Conditionally ready for separation | Main owns lifecycle and pool. Preload and IPC own the desktop bridge. Reports import BrowserWindow and dialog, backup uses app paths and pg tools, logging uses userData and POSPage owns print UI. Introduce explicit ports under P2 authorization |
| Multi-device, tenancy and restaurant operation | Blocked for operation | Single installation, local trust and process locks remain. No branch isolation, multi-device identity, distributed recovery, tenant schema or restaurant workflows exist |

Stop here. Phase 2 has not started.
