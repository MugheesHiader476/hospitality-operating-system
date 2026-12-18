# Execution checkpoint (Claude takeover)

Update this file at every checkpoint. Newest state first.

## Current state — 18 Dec 2026 (Phase 8A executed; release provisional; stopped at the Phase 8B entry gate)
- Branch `phase8a/datasets` (from `51700ce`). The release was built from `6d83cd1` with a clean worktree; the docs commit follows it (see `git log`). Nothing was pushed.
- Code is in `datasets/` (package `ssds`; `pytest` gives 52 passed). The venv is `hoteldataset/ml/venv` and data is in `hoteldataset/data` (8.4 GB; 43.5 GB disk free).
- Release `hoteldataset/data/releases/ssds-0.1.0`:
  - audit: 0 errors; 0 leakage
  - reproducible: `checksums.sha256` sha256 `5125763e…fbfc22`
  - classification: Provisional
- Docs: PHASE8A_EXECUTION/TASKS/CHECKS, DATASET_* reports, SYNTHETIC_DATA_REPORT, DATASET_RELEASE_MANIFEST.json, PHASE8B_READINESS.
- Resume: run from `/tmp` with `hoteldataset/ml/venv/bin/python -I -m ssds.cli <cmd>`. Every step is checkpointed, and `run-all --dry-run` lists the plan.
- **Next actions**: none autonomous.
  1. Owner: provide reviewers, or authorise review of the 49-image evaluation set and the queue (`data/reports/review`, CVAT import).
  2. Owner/legal: decide on the ShareAlike pool and on publicity rights.
  3. Owner: authorise Phase 9 recordings, Roboflow credentials or Open Images acquisition.
  4. Owner: authorise Phase 8B. Implementing two-reviewer enforcement (H8A-REV-02) needs no owner input and can be done in the next session.
  5. Unchanged: the Electron chrome-sandbox fix (PHASE8A_READINESS §7a).

## Earlier state — 18 Dec 2026 (Phases 5–7 final verification and hardening; stopped at the Phase 8A entry gate)
- Branch `phase7/verification` (from `e98f1dc`). Commits: `f54167d` (docs into git), `3a9c586` (evidence paths), `badfeaf` (hardening, schema v8), `548f43e` (per-credential export budget), `263634e` (docs checkpoint), `8acc9f7` (review fix: reference operations never spend the channel write budget; `guest.retention` owner-only), then the final documentation checkpoint. The last source commit is `8acc9f7`. Worktree is clean after the checkpoint.
- Documentation now lives in `POS-System-/docs/`; instructions are in `docs/workspace/`. Root files are pointers, the originals are in `hoteldataset/archive/`, and screenshots go to `hoteldataset/evidence/`.
- Final regression: all non-Electron suites exit 0, and `test:restaurant` passed 3 of 3. The Electron suites (restaurant-ui, desktop-api, ui, package, package-api) exit 1 on the chrome-sandbox FATAL. See PHASE5_7_VERIFICATION.md and PHASE5_7_CHECKS.json.
- **Next actions**: none autonomous.
  1. Owner: apply one option from PHASE8A_READINESS §7a, then rerun the Electron suites and produce the Phase 5–7 screenshots and axe evidence.
  2. Owner: decide guest-data retention periods.
  3. Phase 8A needs a new instruction.

## Earlier state — 17 Dec 2026 (Phase 7 gate; stopped at the Phase 8A entry gate)
- Branch `phase7/reservations`, last verified commit `e98f1dc` (branched from `e6eedb5`). Worktree clean.
- Final regression after the last source edit: typecheck, build, `npm test`, tenants, api, evolution and boundaries all exit 0. `restaurant` passed 3 of 3 runs, each with 7 PASS lines including all 50 reservation scenarios. `restaurant-ui` exits 1 on the chrome-sandbox host blocker. See PHASE7_CHECKS.json.
- Docs: PHASE7_EXECUTION.md, PHASE7_TASKS.json (with the scenario-to-test map), BOOKING_CONCURRENCY_INVARIANTS.md, WAITLIST_ENGINE.md, PHASE8A_READINESS.md.
- **Next actions**: none autonomous. Phase 8A needs a new owner instruction. The owner root fix for Electron chrome-sandbox would unblock the UI suites (restaurant-ui, desktop-api, ui, package) and the Phase 5–7 accessibility and screenshot evidence.

## Earlier state — 17 Dec 2026 (Phase 6 gate)
- Branch `phase6/digital-twin`, last verified commit `017b44a`. Phase 6 gate passed for backend and API (see PHASE6_EXECUTION.md). Twin UI is Implemented but not Verified, because Electron is still blocked.
- Phase 5 branch `phase5/restaurant-pos` ends at `424279b`.
- Next: Phase 7 on branch `phase7/reservations`, branched from `017b44a`. Read RESERVATION_ALLOCATION.md first.

## Earlier state — 17 Dec 2026 (Phase 5 gate)
- Branch `phase5/restaurant-pos`, last verified commit `e4d911c`. Worktree clean.
- Phase 5 backend and integrity gate: passed (see PHASE5_EXECUTION.md). Electron UI runtime: **blocked** (chrome-sandbox/AppArmor; owner root action needed).
- Next: start Phase 6 on branch `phase6/digital-twin`, branched from `e4d911c`.

## Earlier state — 17 Dec 2026 (takeover)
- Repo `POS-System-`, branch `phase5/restaurant-pos`. Phase 4 base `ac31ce2`. Inherited Codex Phase 5 work preserved unmodified as WIP commit `988b5b9`.
- Current phase: **Phase 5 (restaurant POS) recovery**, subphase backend verification → frontend.

## Takeover findings
- No `npm run test:restaurant` process, orphan cluster, or `/tmp/sspg-*` directory remained. Evidence of the reported 2-hour run was unavailable. **The hang was not reproduced**: bounded runs ended in ~7 s.
- Deterministic defect found (separate from the hang): the first restaurant cash payment failed with HTTP 503. Underlying error `42501 permission denied for table sales`, because `REST_PAYMENT` updates `sales.changeamount` and the runtime role only had `UPDATE(paidamount,paymentstatus,isvoided)`. Fixed with a column-level `GRANT UPDATE(changeamount)` in `restaurant-grants.sql`.
- Bounding added to `tests/restaurant.cjs`: 15 s `AbortSignal.timeout` on every fetch, `STEP` progress lines and a ledger reconciliation assertion (no overpaid Pending sale, Completed sales balanced, payments equal paid-minus-change, no line billed twice).
- Logged finding: the API error filter maps any error carrying a `.code` (including 42501 privilege errors) to 503 "retry". That hides permanent defects as transient.

## Phase 5 status
- Backend (schema v5, 22 `rest_*` tables with RLS, catalogue/modifiers/recipes/stock lifecycle, sessions/tables/cleaning, orders/kitchen/delivery, split bills/cash payments, report): `test:restaurant` passed 3 of 3 consecutive runs after the fix.
- Frontend: only `src/features/restaurant/shared.tsx` exists. **Restaurant screens are not started.**

## Next actions
1. Check the Phase 1–4 regression results (typecheck, npm test, tenants, api, evolution, boundaries).
2. Commit the Phase 5 backend fix checkpoint.
3. Gap analysis against handover §22–33 (missing: separate menu price history table? kitchen station routing errors, waiter-specific UI, etc.), then build the Electron restaurant screens.
