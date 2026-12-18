# Reservation and waiting-list state machines (Phase 7)

Reservation state is independent of table occupancy, session, order, billing and cleaning state. Confirmation never seats anyone. Seating always creates a Phase 5 dining session.

## Reservation states
Mapping to the handover vocabulary:
- "Requested" is the validation step and is never stored, because it reserves no inventory.
- "Pending confirmation" is `held`.
- "Checked in" is `arrived`.

| From | To | Operation | Grant | Conditions | Timestamp | Event |
|---|---|---|---|---|---|---|
| (new) | held | `REST_RESERVATION_BOOK` hold:true, `REST_GUEST_HOLD`, `REST_WAITLIST_OFFER` | reservation.manage / booking.channel | Hard constraints pass; claims inserted | `hold_expires_at = now + hold/offer minutes` | reservation_held |
| (new) | confirmed | `REST_RESERVATION_BOOK` hold:false | reservation.manage | Hard constraints pass | `confirmed_at` | reservation_confirmed |
| held | confirmed | `REST_RESERVATION_CONFIRM`, `REST_GUEST_CONFIRM`, waitlist accept | manage / channel | `state='held' AND hold_expires_at>now()`; the version must match for staff | `confirmed_at`, hold cleared | reservation_confirmed |
| held | expired | Expiry sweep, run at the start of every allocating write | — | `state='held' AND hold_expires_at<=now()` only; it can never touch a confirmed row | — | reservation_expired |
| held/confirmed | (same) | `REST_RESERVATION_MODIFY` | manage | Version match. The new allocation is found while ignoring the booking's own claims, and old claims are released only after a valid replacement exists | — | reservation_modified |
| held/confirmed/arrived | cancelled | `REST_RESERVATION_CANCEL`, `REST_GUEST_CANCEL` (before start), waitlist decline/end | manage / channel | Version match for staff | `cancelled_at` | reservation_cancelled |
| confirmed | arrived | `REST_RESERVATION_ARRIVE` | manage | — | `arrived_at`; late if more than `late_minutes` after start | reservation_arrived |
| confirmed/arrived | seated | `REST_RESERVATION_SEAT`, `REST_WAITLIST_ACCEPT` | manage | No session yet, enforced by a unique index on `session_id`. Every claimed table must be active, ready and unoccupied, or staff re-allocate with a reason | `seated_at`, `session_id` | reservation_seated, session_opened, table_assigned |
| seated | completed | Phase 5 `REST_SESSION_DEPART` | dining.manage | Linked session departs. Claims are shortened to the actual departure, and other combination tables become dirty | `completed_at` | reservation_completed |
| confirmed | no_show | `REST_RESERVATION_NO_SHOW` | manage | `now >= start + no_show_minutes`. Refused once checked in | `no_show_at` | reservation_noshow |

Terminal states: completed, cancelled, expired, no_show. Every transition writes `rest_reservation_history` (append-only for the runtime role) and an outbox event, in the same transaction.

Reads report a lapsed but unswept hold as `expired`. A failed confirm, which returns 409 `HOLD_EXPIRED`, rolls back its own sweep, so the database row may still say `held` until the next write.

## Waiting-list states
| From | To | Operation | Notes |
|---|---|---|---|
| (new) | waiting | `REST_WAITLIST_JOIN`, `REST_GUEST_WAITLIST` | Quote range = earliest policy-based release of a fitting table, then +15 min, then +10 min per party ahead. It is labelled an estimate. |
| waiting | offered | `REST_WAITLIST_OFFER` | Creates a `held` reservation (source `waitlist`) for now with `offer_minutes` expiry. Skipping an earlier waiting party that also fits needs an `override` reason (409 `QUEUE_ORDER` otherwise), recorded in both histories. |
| offered | waiting | Offer expiry sweep, or `REST_WAITLIST_END` declined | Join time and position are kept. `offers` counts attempts. |
| offered | seated | `REST_WAITLIST_ACCEPT` | Confirm and seat in one transaction. An expired offer returns 409 `OFFER_EXPIRED`. Waited minutes are recorded for Phase 12. |
| waiting/offered | cancelled / left | `REST_WAITLIST_END` | Reason required. |

## Claims (resource allocation)
- `rest_claims` holds one row per physical table per booking or maintenance block. Intervals are `[start, end + buffer)`.
- `EXCLUDE USING gist (tenant_id WITH =, branch_id WITH =, table_id WITH =, during WITH &&) WHERE (active)`.
- Claims are deactivated or shortened, never deleted.
- A combination booking writes a claim for every member table, so a single-table booking can never overlap it.
