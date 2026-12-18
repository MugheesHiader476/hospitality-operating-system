# Availability calculation (Phase 7)

## Time
- **Input**: branch wall-clock `YYYY-MM-DDTHH:mm`. Each scoped transaction sets `TimeZone` to the branch zone, so `wall::timestamp::timestamptz` gives the instant. **Storage**: `timestamptz` (UTC).
- **Skipped times** (spring-forward gap): rejected when converting back does not reproduce the wall time (422).
- **Repeated times** (fall-back): rejected unless the request gives an explicit UTC `offset`, which must match the zone. Tested with Europe/London on the next real transition dates.
- **Intervals**: half-open `[start, end)`. Back-to-back bookings touch without overlapping. The claim interval adds the turnaround buffer.

## Opening hours
- Weekly rows `(weekday, opens, closes)`. If `closes <= opens`, service runs past midnight into the next date.
- A calendar row for a date replaces that date's weekly rows. It either closes the day with a reason or sets special hours.
- A booking is valid when one service interval contains `[start, start + duration)`. The buffer may extend past closing time.
- A slot belongs to the service day it opens on. For example, 00:30 after an 18:00–02:00 Saturday service is listed under Saturday.
- Walk-ins and waitlist offers (start = now) skip the opening-hours check. Staff are physically present and accept the guest.

## Duration
Duration = `minutes` override (staff only), else `large_minutes` when party ≥ `large_party`, else `default_minutes`. All values come from configured policy; nothing is learned.

## Hard constraints (all must pass for every table in a resource)
1. Same tenant and branch. This is enforced by RLS and composite foreign keys, not by application filtering.
2. Approved capacity ≥ party. A combination uses its approved capacity, never the sum of its members.
3. If accessibility is required, every table must be accessible.
4. The table is active (in service).
5. The table is on the latest published layout of some floor. This applies once any layout has been published. A table that is not placed has no known physical state.
6. **Occupied now**: blocked for starts before max(now + `protect_minutes`, session opened_at + policy duration + buffer). A forecast never frees an occupied table.
7. **Not ready** (dirty or cleaning): blocked for starts before now + buffer.
8. No active claim overlapping `[start, end + buffer)`. This includes non-expired holds, bookings and maintenance blocks.
9. Claims of seated reservations are treated as lasting at least until now + `protect_minutes`. This handles overstays.
10. Multi-table resources must be explicitly approved, active combinations.

## Soft ranking (lower score wins; weights in `rest_booking_policy.weights`)
`score = waste×w.waste + (tables−1)×w.tables + setup_minutes×w.setup + [zone mismatch]×w.zone + [type mismatch]×w.kind + [uses accessible seating without needing it]×w.scarce`

Ties break on fewer tables, then the table-id list. Each option returns plain-language reasons. The chosen option and the top five candidates are stored in `rest_allocation_decisions`, together with the policy revision and the elapsed time.

## Bounds
- A full-day search is limited by a 250 ms budget. When the budget is exceeded the result is flagged `truncated`.
- Measured on the guarded cluster (80 tables, 30 combinations, 12-hour day, 15-minute slots):
  - Full-day availability: 5.2–10.4 ms across four runs (parties of 2, 5 and 9).
  - Booking decision: median 4.2–5.0 ms, maximum 4.7–8.2 ms over 20 bookings per run.
  - These are server-side engine times on a development workstation with an isolated cluster. They exclude HTTP and commit, and they are not a production load test. See PHASE7_CHECKS.json.
  - Raw values are in the test log as `BOOKING_METRICS`.
- These are local measurements only, not production capacity figures.

## Alternatives
When a request cannot be met, the engine:
- returns up to 6 free start times within ±4 h on the same service day, using the same hard constraints and party size;
- returns `waitlist:true` when the requested start is within 4 h.

It never splits a party across unapproved tables and never changes the party size.
