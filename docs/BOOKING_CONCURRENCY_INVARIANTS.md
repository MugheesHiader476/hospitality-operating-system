# Booking concurrency invariants (Phase 7)

These are checked by `invariant()` in `tests/bookings.cjs` on an owner connection, after every block of scenarios.

1. **No double allocation.** No two active claims on the same (tenant, branch, table) overlap.
   - Enforced by `EXCLUDE USING gist ... WHERE (active)`.
   - Proven independently of the API and the advisory lock: a direct overlapping insert fails with `23P01`.
2. **Claims match the reservation.** For every held, confirmed, arrived or seated reservation, the set of active claims equals `rest_reservations.tables`.
3. **Released means released.** Cancelled, expired and no-show reservations hold no active claims.
4. **Exactly one session per seated reservation.** Enforced by a unique index on `rest_reservations.session_id`. Proven by two simultaneous seat requests returning `[200,409]`.
5. **Idempotent commands.** A replay with the same key returns the original result, and a different payload under the same key returns 409. Proven by a duplicate booking and a duplicate confirmation.
6. **Atomic reschedule.** Failed reschedules leave the start time, tables, version and claims unchanged. Two failure modes are proven: a manual conflict (409) and an outcome of `unavailable`.
7. **Holds versus expiry.** Confirmation requires `hold_expires_at > now()`, and the expiry sweep touches only `state='held' AND hold_expires_at <= now()`. A confirmed booking survives later sweeps.
8. **Cross-module protection.** Walk-in seating, table deactivation, capacity reduction, layout publication and maintenance blocks all respect active claims inside the same serialised transaction.

Real concurrency evidence (simultaneous HTTP requests, separate pool connections):
| Scenario | Result |
|---|---|
| Two bookings of one table | [200, 409] |
| Two overlapping combinations | [200, 409] |
| Two holds | [200, 409] |
| Two seatings | [200, 409] |
| Eight auto-allocations competing for four tables | 4 confirmed, 4 unavailable, distinct tables |

The serialising branch lock means concurrent requests are ordered, not truly parallel, inside PostgreSQL. The exclusion constraint is the guarantee that does not depend on that lock.
