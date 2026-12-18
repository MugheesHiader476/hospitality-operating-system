# Reservations and table allocation

## Booking model

A booking request has a branch, branch-local arrival mapped to an unambiguous UTC instant, party size, duration or policy default, verified or staff-recorded contact, accessibility needs, seating preference, special requests and optional occasion. Advance and immediate bookings, walk-ins, group bookings, waitlists, late arrivals, no-shows and staff adjustments use the same inventory rules. Recurring reservations need explicit branch policy and per-occurrence checks. Deposit and payment support extends the booking flow after provider integration.

| Order | Rule |
| --- | --- |
| 1 | Validate permission or guest proof, request bounds, duration, configured hours and exceptions, capacity, accessible seats and permitted area combinations. Resolve hard customer requirements separately from preferred attributes. |
| 2 | Enumerate eligible standalone tables and explicit, versioned, physically adjacent approved combinations with validated arrangement capacity and access paths. Respect blocks, clearing requirements, active occupancy for immediate seating, near-term protected periods and reservation/queue priority rules. |
| 3 | Derive occupied window and cleanup/buffer policy. Existing claims, table closures and approved layouts must allow the entire window. A currently occupied table cannot be allocated for near-term use on the basis of a forecast. Later scheduling uses policy and actual confirmed commitments, with explicit protected horizons for ongoing sessions. |
| 4 | Rank eligible candidates with an explainable deterministic ordering. Start with preference fit, seat waste, disruption/table count, scarce future capacity and assigned staff workload, then stable IDs. Keep weights, fairness rules and policy version visible. Compare rankings in simulation before tuning. |
| 5 | In the authoritative transaction, revalidate locked inputs, write all claims, the booking, the audit and the outbox event. Return approved allocation details to staff and an appropriately scoped confirmation to the guest. |

For a party of five, evaluate a six-seat table and any approved adjacent four-plus-two arrangement. When neither is eligible, return nearby times with safe inventory, a queue entry option or an explicitly consented split arrangement. Splits and combined tables still allocate all resources in one transaction. Never infer combination capacity from arithmetic alone when a configured arrangement reduces access or seats.

## Concurrency and failure handling

1. Resolve branch authority and authorize the principal. Use an idempotency key and request fingerprint. A retry with the same payload returns the original result. Reuse with a different payload conflicts.
2. Build bounded candidates from a policy snapshot. In the allocating transaction lock configuration/version, relevant priority decision and physical table rows in a consistent order, revalidate all mutable conditions, and insert claims under the exclusion constraint. If there is a serialization, deadlock or exclusion conflict, roll back and re-evaluate within a bounded retry budget. A final genuine inventory conflict returns alternatives, while infrastructure failure returns a recoverable service error.
3. Enforce duplicate request keys and flag likely contact/party/time duplicates for confirmation or branch policy. Allow legitimate groups with the same organizer. For rescheduling, preserve original claims if any new claim fails. Cancel and expire holds/queue offers under locks. Use a recheck of version, arrival state and deadlines for no-show jobs. Avoid automatic cancellation when check-in already occurred.
4. Actual overstays block immediate seating even when the planned interval ends. Preserve the next guest's booking, flag an operational conflict and offer staff-guided reassignment. No auto-eviction, predicted departure or timer expiration marks the table ready.
5. Branch authority returns a committed response before confirmation is sent. Quotes, stale projections, estimates and queue offers without a hold are provisional. A network timeout is resolved by receipt lookup or idempotent replay.

Queue eligibility is based on arrival confirmation, hard table suitability, protected reservations and configured priority. Within an eligible comparable tier, use join order with an explicit, audited override and monitor repeated bypass of large parties. Offer suitable arrangements atomically, with a hold or explicitly provisional offer and expiry. Surface wait estimates with ranges and reason codes for changes, cancellations and alternate seating. Test stable ordering, starvation and simultaneous acceptance.
