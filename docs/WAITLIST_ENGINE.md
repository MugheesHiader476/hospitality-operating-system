# Waiting-list engine (Phase 7)

Implementation: `packages/restaurant/bookings.ts` (`REST_WAITLIST_*`, `REST_GUEST_WAITLIST`, `quote`). Tables: `rest_waitlist` and `rest_waitlist_history` (append-only).

- **Ordering**: join time, then id. The position is computed on read across waiting and offered entries.
- **Offer**: the engine finds a table that is free *now* using the same hard constraints as bookings:
  - ready and unoccupied;
  - outside any reservation's protected horizon;
  - accessible when required.
  It creates a short `held` reservation (source `waitlist`, `offer_minutes`), so the table is protected by the same exclusion constraint as any booking.
- **Fairness**: offering to a later party when an earlier waiting party also fits the chosen option is refused with 409 `QUEUE_ORDER`, unless staff give an `override` reason. The reason is written to both the waitlist and the reservation history. Large parties are not silently skipped.
- **Expiry**: an expired offer returns the party to `waiting` and keeps its join position. Accepting an expired offer returns 409 `OFFER_EXPIRED`.
- **Acceptance**: confirm and seat happen in one transaction (Phase 5 session plus assignment). Waited minutes (`seated_at - joined_at`) are recorded for Phase 12 forecasting.
- **Estimates**: `quoteMin` is the earliest policy-based release of a fitting table; `quoteMax` = `quoteMin` + 15 min + 10 min per party ahead. They are shown as ranges labelled "estimate". No ML prediction is used.
- **Remote requests**: `REST_GUEST_WAITLIST`, booking-channel principal only, capped by the channel party size and the rate limits.
- **Verified scenarios**: 32–35 in `tests/bookings.cjs`.
