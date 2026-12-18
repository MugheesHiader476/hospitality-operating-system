# Phase 7 execution: reservations, availability, allocation, waiting list

- **Branch**: `phase7/reservations` (from `e6eedb5`). **Commit**: `e98f1dc` (local only, not pushed). **Date**: 17 Dec 2026.
- **Authority**: owner handover authorising Phases 5–7 and stopping at the Phase 8A entry gate.

## Delivered
| Area | Implementation | Status |
|---|---|---|
| Schema v7 | `packages/database/v7.ts`: btree_gist plus 9 tables, RLS on each, column-level grants in `restaurant-grants.sql`. History and decision tables are append-only. | Verified |
| Policy / hours / calendar / blocks | `REST_BOOKING_POLICY_SAVE`, `HOURS_SAVE`, `CALENDAR_SAVE`, `TABLE_BLOCK` | Verified |
| Availability | `REST_AVAILABILITY`, `REST_GUEST_AVAILABILITY` (AVAILABILITY_CALCULATION.md) | Verified |
| Allocation | Hard constraints, ranked weights, approved combinations only, manual choice with explicit conflicts, persisted decision explanation (TABLE_ALLOCATION_ENGINE.md) | Verified |
| Lifecycle | Book/hold, confirm, modify, cancel, arrive (late flag), seat (opens a Phase 5 session), no-show, completion on departure (RESERVATION_STATE_MACHINES.md) | Verified |
| Waiting list | Join, offer (hold), queue-order override, accept, end (WAITLIST_ENGINE.md) | Verified |
| Customer channel | `REST_GUEST_*` under a restricted `booking.channel` principal; hashed tokens; masking; rate limits | Verified (API) |
| Staff UI | `Reservations.tsx`: day sheet, timeline, drawer, new booking, waitlist, settings | Implemented; Electron runtime **not verified** |
| Guest UI | `GuestBooking.tsx` | Implemented; Electron runtime **not verified** |
| Notifications | None. No email/SMS integration exists, and the UI says no message was sent. | Not implemented (by constraint) |

## Counts (from code and generated artifacts at e98f1dc)
- Phase 7 adds 26 API operations and 26 IPC mappings. Restaurant totals: 74 operations and 74 IPC mappings. OpenAPI has 149 operations in total; the IPC registry has 143 entries.
- Phase 7 adds 16 event kinds, giving 66 restaurant event kinds in total.
- Isolated backup/restore: 69 relations restored with independent row fingerprints. The test's RLS-table expectation is 58. The exclusion constraint and the btree_gist extension survive `pg_restore --no-owner`.

## Verification
- **Final regression** (PHASE7_CHECKS.json). It ran after the last source edit.
  - typecheck, build, `npm test`, `test:tenants`, `test:api`, `test:evolution` and `test:boundaries`: each exit 0.
  - `test:restaurant`: 3 of 3 runs exit 0, with 7 PASS lines per run.
  - `test:restaurant-ui`: exit 1 because of the host chrome-sandbox blocker (SF-P5-04).
- **Command counts vs test counts**: the figures above count *commands*.
  - Within the `restaurant` command there are 7 PASS groups.
  - The reservations group asserts all 50 handover scenarios individually: `pass(1..50)`. See the map in PHASE7_TASKS.json.
- **Concurrency**: the evidence uses simultaneous HTTP requests (BOOKING_CONCURRENCY_INVARIANTS.md).
- **Performance**: server-side engine time, 80 tables / 30 combinations.
  - Full-day availability: 5.2–10.4 ms.
  - Decision median: 4.2–5.0 ms; decision maximum: 4.7–8.2 ms.
  - Measured on a development workstation; this is not a load test.

## Defects found and fixed during Phase 7
- Maintenance block claims were ignored. The cause: `reservation_id IS DISTINCT FROM NULL` is false for blocks. The predicate was fixed and is covered by scenario 30.
- An explicit DST offset caused a 503 from parameter type inference. Fixed with a separate `$3::text` parameter (scenario 25).
- A failed confirm or accept rolled back its own expiry sweep. Reads now derive expired and waiting states (scenarios 13 and 34).
- Manual tables in a branch with no hours returned `unavailable` instead of 404. Existence is now checked first.
- Deactivation ignored bookings made through a combination. `futureClaims` is now checked for any claim (scenario 43).
- Modify would have overwritten masked contact details with placeholders. Guest data is now optional on modify.
- PostgreSQL `timestamptz` values arrive as strings, which broke date arithmetic. All arithmetic now goes through `ms()`.

## Not done / blocked
- Electron UI runtime, screenshots and axe accessibility for Phase 5–7 screens are blocked by the host sandbox (owner root action required).
- Deposits and prepayment are not implemented: no fiscal or refund policy exists, and none was invented.
- No outbound notifications.
- No durable or distributed rate limiter.
- No guest-data retention policy.
- No public booking deployment.

## Gate
Phase 7 is complete for backend, API and integrity, and checkpointed locally. Per the handover, execution **stops before Phase 8A**. See PHASE8A_READINESS.md.
