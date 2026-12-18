# Reservation engine overview (Phase 7)

- **Schema v7** (`packages/database/v7.ts`): 9 RLS-scoped tables plus the `btree_gist` extension.
  - Tables: `rest_booking_policy`, `rest_hours`, `rest_calendar`, `rest_reservations`, `rest_claims`, `rest_reservation_history`, `rest_allocation_decisions`, `rest_waitlist`, `rest_waitlist_history`.
  - It reuses Phase 5 tables, sessions and assignments, and the Phase 6 layout versions and combinations. No physical table entity is duplicated.
- **Domain**: `packages/restaurant/bookings.ts`.
- **API**: 26 routes under `/v1/branches/local/restaurant`, each with an IPC mapping. `openapi.json` and `ipc-registry.json` are regenerated.
- **Grants**: `reservation.view`, `reservation.manage`, `reservation.configure`, `reservation.contact`, `booking.channel`.
- **Events**: `restaurant.booking_configured`, `restaurant.table_blocked`, `restaurant.reservation_{held,confirmed,modified,cancelled,expired,arrived,seated,completed,noshow}` and `restaurant.waitlist_{joined,offered,accepted,declined,ended}`.
  - Payload provenance is `staff` or `guest`.
  - WebSocket clients receive only tenant- and branch-scoped `invalidate` notices.
- **UI**:
  - `Reservations.tsx`: day sheet with list and timeline, detail drawer with history and "why these tables", booking search with recommendations, waiting list, hours and policy, closures.
  - `GuestBooking.tsx`: customer flow.
  - The live twin shows "Reserved soon", "Blocked" and the next booking.

See RESERVATION_STATE_MACHINES.md, AVAILABILITY_CALCULATION.md, TABLE_ALLOCATION_ENGINE.md and PHASE7_EXECUTION.md.
