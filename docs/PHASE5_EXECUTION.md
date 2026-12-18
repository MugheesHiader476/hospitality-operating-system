# Phase 5: restaurant POS (recovery and completion record)

**17 December 2026. Backend and integrity gates passed locally. The Electron UI is built and wired but has not been executed at runtime: a host sandbox blocker (below) stops it.** Branch `phase5/restaurant-pos` in `POS-System-`. [Tasks](PHASE5_TASKS.json) · [Checks](PHASE5_CHECKS.json) · [Checkpoint](EXECUTION_CHECKPOINT.md).

## Recovery
| Item | Finding |
| --- | --- |
| Starting state | `ac31ce2` (Phase 4) plus uncommitted Codex Phase 5 work: 22 modified files and 13 new files. Preserved unmodified as WIP commit `988b5b9`. |
| Reported 2-hour `npm run test:restaurant` | **Not reproduced.** No process, orphan cluster, `/tmp/sspg-*` directory or log remained. Bounded reruns took about 7 s. The cause is unknown and the original evidence is unavailable. The runner already had a 150 s child cap. Per-request 15 s fetch timeouts and `STEP` progress lines now make any future stall visible and bounded. The pool already sets `connectionTimeoutMillis` 10 s, `statement_timeout` 30 s and `idle_in_transaction_session_timeout` 30 s. |
| Deterministic defect (separate from the hang) | The first restaurant cash payment returned 503. Cause: `42501 permission denied for table sales`. `REST_PAYMENT` writes `sales.changeamount`, but the runtime role had only `UPDATE(paidamount,paymentstatus,isvoided)`. Fix: column-level `GRANT UPDATE(changeamount) ON sales` in `restaurant-grants.sql`. There is still no table-level UPDATE on the ledger. Commit `49a568a`. |
| Error mapping finding | `services/core-api/http.ts` maps any error with a `.code` (including 42501) to 503 "Service unavailable, check before retrying", so permanent defects look transient. Logged in SECURITY_FINDINGS as SF-P5-01. |

## Implemented (recovered Codex design, verified)
- **Schema v5** (`packages/database/v5.ts`): 22 `rest_*` relations, each with `tenant_id,branch_id` composite keys and FKs, plus an RLS policy `scoped`. Migration checksum and schema fingerprint are verified on start. `saleitems.restaurant_line_id` links bills into the existing sales ledger, so there is no second ledger. Database totals: **52 public tables, 41 with RLS**.
- **Catalogue**: menus with optional branch-local time windows, categories, stations, items (price in minor units, `revision` bumped on every menu or modifier change), modifier groups (min/max), options (charge, exclusion tag, ingredient delta), ingredients (g/ml/each base units with an explicit purchase factor; standard kg/l conversions are enforced; no weight↔volume conversion), versioned recipes with yield.
- **Inventory lifecycle**: per order line `draft → reserved` (submit) `→ consumed` (preparation start) or `→ released` (cancel before preparation). Cancelling after preparation starts records `prepared_waste` and never restocks. Manual receipt, adjustment and waste movements are kept separately. A unique `(line, ingredient, kind)` movement index prevents duplicate deduction. `reserved ≤ on_hand` is a CHECK constraint.
- **Tables and sessions**: partial unique indexes allow one open assignment per table and per session. Readiness runs `ready → dirty` (on departure or transfer) `→ cleaning → ready`. Ready is refused while a departed session is still unclosed. Payment, departure, closure and cleaning are independent.
- **Orders, kitchen and delivery**: item-revision check at entry and at submit. Server-side modifier validation (min/max, duplicates, exclusions, active). Price, cost, recipe and modifiers are snapshotted on the line. One ticket per (order, station), enforced by a unique constraint. Per-unit lines give partial readiness and delivery. Collected and served are recorded separately in `rest_deliveries`. Serving can be corrected only while unbilled.
- **Billing**: whole-session bills or item splits (`bill.split`). Largest-remainder allocation of discount and tax sums exactly to the bill. The discount limit comes from the existing cashier/admin policy. Invoices come from the shared `nextInvoice`. Multiple cash tenders are allowed, with an `expectedDue` concurrency check. A restaurant sale cannot be voided through the retail void path. Revenue is recorded when the bill is issued, as a `Pending` sale in the existing ledger; it is collected when payments are recorded and completed when the due amount reaches 0.
- **Command integrity**: every write uses an idempotency key with a digest (`command_receipts`) and a per-branch writer advisory lock, and writes its outbox event in the same transaction. WebSocket events carry topic and scope only (no payload or entity id).
- **UI** (commit `a71852a`): Service floor, Kitchen, Menu, Ingredients and Restaurant (report and setup) screens on the Embra primitives and tokens. Table state is shown as text plus glyph plus colour. These screens appear only for restaurant-profile scopes.

## Verification (actual)
| Command | Result |
| --- | --- |
| `node tests/isolated.cjs restaurant` | Exit 0 on 5 of 5 consecutive runs after the contention additions (3 of 3 before them). It covers: concurrent seating; modifier and price-tamper rejection; idempotent create and submit; key reuse conflict; reservation and consumption amounts; cancel before and after preparation; shortage; split bills; partial and idempotent cash payments; concurrent settlement; ledger reconciliation; takeaway with a recipe changed after the order; event scope; and, with simultaneous HTTP requests, **scarce-stock submissions, bill creation, departure vs. order and transfer vs. seating**, plus DB invariants (no doubled table assignment; reserved equals the sum of reserved requirements). Tenant isolation (404 cross-tenant), a retail user denied (403) and a waiter denied billing (403) are also covered. It then runs `pg_dump`/`pg_restore` into a second cluster and reconciles row fingerprints for all 52 relations. |
| `npm run typecheck`, `npm test`, `test:tenants`, `test:api`, `test:evolution` | Exit 0 |
| `npm run test:boundaries` | Exit 1 at first because `openapi.json` was stale. Regenerated, then exit 0: 113 REST operations, 47 + 22 workspace + 38 restaurant IPC mappings. |
| `npm run build` | Exit 0 |
| `node tests/isolated.cjs restaurant-ui` | **Blocked.** Electron aborts: `kernel.apparmor_restrict_unprivileged_userns=1` and `node_modules/electron/dist/chrome-sandbox` is not `root:4755`. Disabling the sandbox is prohibited. Fix (requires owner approval and root): `sudo chown root:root …/chrome-sandbox && sudo chmod 4755 …/chrome-sandbox`, or an AppArmor profile for the dev Electron. |

## Limits and deferred items
- Not covered by automated checks: the UI at runtime (blocked), screenshots, axe, `test:desktop-api`, `test:ui` and `test:package` (all need Electron), and a dependency audit rerun.
- Service charges, amount-based and equal splits, refunds and fiscal rules: **not implemented**. They need owner policy, and the schema allows each line on only one bill.
- The per-branch writer lock serializes all restaurant writes in a branch. That is correct, but throughput under load is unmeasured.
- The report is lifetime-to-date, with no date filter yet. The UI labels it "all time".
- Unchanged: the takeaway profile setting, hotel or café profile specifics, and waiter-only views beyond the server-side session filter.
- Physical printers, scanners, touchscreens and assistive technology remain untested.

## Correction recorded at the Phase 6 gate (17 Dec 2026)
- **The Phase 5 "transfer vs. new seating" race evidence was invalid.** In commits `a71852a`–`424279b`, the transfer request also sent `id` in the body of `/sessions/:id/seating`. The API rejects a body key that duplicates a path parameter, with 422 `INVALID_INPUT`. The old assertion "exactly one 200" therefore passed with new seating returning 200 and a malformed transfer, not a real race.
  - Fixed in `017b44a`: the body no longer carries `id`, and the assertion is now `[200,409]` across the two concurrent requests. It passes.
  - The real Electron client (`packages/api-client/client.ts`) already removes path parameters from the body, so the defect was in the test only.
- **Negative-assertion hardening.** The test helper now fails any bare expected 422 that is actually a schema rejection (`INVALID_INPUT`). Intended schema-bound tests must declare `'422:INVALID_INPUT'`. Two existing cases are now declared as intended schema-bound: a client-supplied price, and a single-table combination. A cross-tenant zone save previously relied on a foreign-key 422; it now returns an explicit 404.
- Added an assertion that saving a seated table with `active:false` returns 409 `RESTAURANT_CONFLICT`.
