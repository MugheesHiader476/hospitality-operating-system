# Table state machines (Phase 6, extended in Phase 7)

Phase 7 adds a reservation dimension (claims) with "Reserved soon" and "Blocked for maintenance" display states. Reservation lifecycle: RESERVATION_STATE_MACHINES.md.

## Table state (independent dimensions, never collapsed)
| Dimension | Values | Source of truth |
|---|---|---|
| Service availability | in service / out of service (reason in outbox) | `rest_tables.active` |
| Occupancy | vacant / occupied | open `rest_assignments` row |
| Readiness | ready → dirty (on departure) → cleaning → ready | `rest_tables.readiness` |
| Session | open → departed → closed | `rest_sessions` |
| Order progress | draft / kitchen / ready / collected / served | `rest_order_lines.status` |
| Billing | unbilled / pending / settled | `rest_bills` + `sales` |
| Reservation | (Phase 7) | allocation relation |

Display precedence: out of service, then occupied/departing, then dirty, then cleaning, then available. Every state has a glyph and a word, so colour is never the only cue.

Transitions refused by the server:
- Out of service while occupied.
- Seating at an out-of-service, occupied or not-ready table (Phase 5 rule).
- Reducing capacity while seated (Phase 5 rule).
- Publishing a layout that removes a seated table.
