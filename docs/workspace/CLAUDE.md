# Claude project memory: SecureStore hospitality operating system

Read [AGENTS.md](AGENTS.md) first; it is authoritative. Then read the **[execution checkpoint](../EXECUTION_CHECKPOINT.md)** before resuming any work: it records the last verified commit, current phase, test results and next actions.

## Purpose
Transform the SecureStore retail POS into an AI-ready restaurant/hotel-dining operating system. The POS, menus, kitchen, tables, reservations and billing must work fully through manual staff workflows. Cameras/AI (Phases 8B–10) only add uncertain, provenance-tagged observations later. Predictions are advisory and never create financial records or confirmed bookings.

## Layout
- **Authoritative documentation lives in git** at `POS-System-/docs/` (specification, architecture, per-phase `PHASEn_EXECUTION.md`, `PHASEn_TASKS.json`, `PHASEn_CHECKS.json`, registries). This file, `AGENTS.md` and the workspace README are in `POS-System-/docs/workspace/`. The old `hoteldataset/docs/` folder is retired: it holds only a pointer README; the pre-migration originals are archived (tarball + sha256 manifest) in `hoteldataset/archive/`. Generated screenshot evidence (Phase 4 `phase4/`, `phase4-review.zip`; Phase 5–7 `phase5/`) is kept outside git in `hoteldataset/evidence/`; the UI suites write there.
- Root `hoteldataset/CLAUDE.md`, `hoteldataset/AGENTS.md` and `POS-System-/CLAUDE.md` are thin pointers that import this file. Edit only the copies in `POS-System-/docs/`.
- `POS-System-/` is the git repo. Primary app: `POS-System-/pos-app` (Electron + React + Vite renderer, NestJS core API in `services/core-api`, shared domain in `packages/*`, PostgreSQL via node-postgres). `SecureStore.POS/` (C#) is reference only; `pos-checkout-screen/` (Next.js) is a prototype. Never import demo behaviour.
- Restaurant domain: `pos-app/packages/restaurant/*`, contracts `packages/contracts/restaurant.ts`, schema migrations `packages/database/v5.ts`–`v8.ts`, grants `services/core-api/restaurant-grants.sql`.

## Phase sequence
0 audit ✔ · 1 stabilization ✔(local) · 2 NestJS API ✔ · 3 tenancy/RLS ✔ · 4 Embra UI ✔ · **5 restaurant POS · 6 digital twin · 7 reservations/allocation** (authorized by owner handover 17 Dec 2026) ✔ · 8A datasets (executed 18 Dec 2026; provisional release `ssds-0.1.0`, review gates open; code `datasets/`, data `hoteldataset/data`) · **stopped at the 8B entry gate** · 8B models · 9 cameras · 10 service intelligence · 11 apps · 12 prediction/assistant · 13 edge-cloud · 14 verification · 15 pilot.

## Invariants (non-negotiable)
- PostgreSQL + NestJS are authoritative; renderer never touches the DB or computes final money. Money is integer minor units (`shared/money.ts`); historical prices/recipes are snapshotted.
- Every row has tenant_id+branch_id, composite FKs, RLS policy `scoped`. Runtime role is non-owner with column-level grants; never widen to table-level UPDATE on ledger tables (`sales`, `payments`).
- Writes go through `restaurantTransaction`: idempotency key (`command_receipts`), branch advisory lock, outbox event in the same transaction.
- Independent states: occupancy, reservation, session, order, preparation, delivery, payment, cleaning, readiness. Payment ≠ departure ≠ clean.
- Stock lifecycle: draft → reserved (submit) → consumed (preparing) or released (cancel before preparing); cancel after preparing = prepared_waste, never restock.
- No facial/biometric/emotion recognition, covert audio, or permanent tracking. No synthetic data as evidence of field performance.

## Commands (run from `POS-System-/pos-app`)
- `npm run typecheck` · `npm run api:build`
- Guarded suites (each makes a disposable private-socket PostgreSQL cluster in `/tmp/sspg-<id>`; never bypass `tests/isolated.cjs`, never point at a live DB): `npm test` (services + upgrade), `npm run test:restaurant`, `test:restaurant-ui`, `test:tenants`, `test:api`, `test:evolution`, `test:boundaries`, `test:desktop-api`, `test:ui`, `test:package`.
- Wrap long runs in `timeout -k 10 <s>`; suites have a 150 s child cap and 15 s per-request fetch timeouts. If a run stalls, inspect `pg_stat_activity`/`pg_locks` over the `/tmp/sspg-<id>` socket before it is cleaned up.

## Boundaries
Local commits on phase branches are allowed; **never push**, deploy, touch production data, buy resources, download datasets, train models or connect cameras. Don't invent fiscal/refund policy or claim hardware tests. Record real results only.

## Recovery
After compaction or a new session: read `POS-System-/docs/EXECUTION_CHECKPOINT.md`, `git -C POS-System- log --oneline -5`, `git status`, then continue from "Next actions".
