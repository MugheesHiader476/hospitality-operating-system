# Table allocation engine (Phase 7)

## Method and why
- The engine uses **bounded, ranked feasible-candidate search**.
  - Candidates are every in-service table plus every approved active combination, typically fewer than a few hundred per branch.
  - Hard constraints filter the candidates first. A deterministic weighted score then orders the survivors.
- Rejected alternatives: CP-SAT and integer programming would add a native dependency and opaque behaviour without improving results at this scale. Single-request allocation over explicit combinations has no combinatorial search space, because a combination is a pre-approved unit. These alternatives can be reconsidered if multi-booking global re-optimisation is ever required.
- Manual override: staff may pick any feasible single table or approved combination, with a reason. Hard constraints are still enforced. An unapproved table set returns 409.

## Transaction safety (defence in depth)
1. **Branch writer lock**: `restaurantTransaction` takes `pg_advisory_xact_lock(146009, branch)`. All restaurant writes in a branch serialise, including seating, layout publication, table edits and bookings.
2. **Exclusion constraint**: `rest_claims` has `EXCLUDE USING gist (...) WHERE (active)`. This is proven by a direct owner-connection insert that fails with `23P01`, bypassing the API and the lock. The API maps `23P01` to 409 `TABLE_TAKEN` and never to a retryable 503.
3. **Idempotency**: an `Idempotency-Key` with a sha256 request digest is stored in `command_receipts`. A replay returns the stored result; the same key with a different payload returns 409 `KEY_CONFLICT`. Guest booking references are redacted from stored receipts.
4. **Conditional transitions and optimistic versions**: confirm, modify and cancel require the expected `version`. Hold confirmation and expiry are mutually exclusive predicates on `hold_expires_at`.
5. **Cross-module guards** in the same transaction:
   - Walk-in seating is refused inside a booking's protected horizon.
   - Transferring a seated reservation moves its claim.
   - Departure completes the reservation.
   - Table deactivation, capacity reduction and layout publication that would break upcoming bookings are refused with the booking codes.

## Customer channel (no anonymous access)
- The core API listens only on 127.0.0.1. It refuses browser origins and cookies, and RLS requires an authenticated branch session. Customer bookings therefore go through a dedicated **booking-channel principal**: a branch member holding only `booking.channel`. A future Phase 11 web front end would hold this principal's session server-side.
- Guest operations return times, the booking code and the guest's own details. They never return tables, floor plans, staff or other guests.
- The reference is a 256-bit random token, shown once, with only its sha256 stored.
- In-process limits per principal per minute: 30 writes, and 10 failed reference lookups, after which every call returns 429.
- Contact details are masked for staff without `reservation.contact`. Outbox events carry no PII.
- No email or SMS is sent; the UI says so explicitly.

## Not implemented (by design or deferred)
- Deposits, cancellation fees and no-show charges. No policy was provided, and inventing one is forbidden.
- Recurring reservations.
- Alternative-branch suggestions.
- Split parties across unapproved tables.
- Automatic no-show marking. A no-show is staff-recorded after the policy delay.
- Hold-expiry is swept lazily: the next allocating write sweeps, and reads treat lapsed holds as expired. There is no background job.
