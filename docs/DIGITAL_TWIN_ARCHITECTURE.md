# Digital twin architecture (Phase 6)

This document covers the floor-plan editor, the spatial data model, table state machines, combination rules and the camera-readiness contract.

## Spatial data model
- **Units**: centimetres. The floor's `width × height` bounds the plan. The origin is top-left, x points right and y points down.
- **Element frame**: (x,y) is the centre and w,h are the unrotated extents. `rotation` is in [0,360), clockwise about the centre. Values have at most 2 decimals. Optional `points` holds a polygon in floor coordinates and is used instead of the box.
- **Provenance per element**: `source ∈ {measured, estimated, manual}`. The layout-wide `scale.source` and `scale.note` say how the drawing was scaled. Nothing is presented as measured unless staff choose "Measured on site".
- **Element types**:
  - Furniture: table, chair, bench.
  - Structure: wall, partition, kitchen.
  - Regions: zone, service, restricted, waiting, entrance, exit, door, decor.
- **Overlap rules**:
  - Furniture must not overlap furniture or structure.
  - A chair may touch or overlap its table.
  - Regions may contain anything.
  - Staff can mark an individual element as an approved overlap.
- **Storage**: the draft is in `rest_layouts.document`, one per floor, with optimistic `revision`. Published versions are in `rest_layout_versions`, which is append-only for the runtime role. `rest_layout_tables` holds relational copies of table placements per version, so allocation and future camera mapping can query positions without parsing JSON.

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

## Combination rules
- A combination has 2–8 distinct tables, approved capacity 2–200, setup minutes 0–240 and notes. A table may belong to several combinations.
- An active combination requires every member table to be in service.
- Approved capacity is an explicit staff decision. It is not derived from summing member capacities.
- Adjacency is an undirected staff-recorded pair for allocation heuristics. It does not authorise a combination on its own.
- Phase 7 allocation may offer only active combinations, and must block all member tables for the booked interval.

## Editor
- SVG renderer, chosen over React Konva: no new dependency, no CSP change, and accessible DOM nodes.
- Everything that can be done by pointer has a keyboard or list alternative: checkbox element list, numeric inspector, arrow nudge, R rotate, Delete, Ctrl+D, Ctrl+Z/Y.
- Server-side validation is authoritative. The client only displays the returned issues.

## Camera-readiness contract (documentation only; no camera code)
- Future camera observations must be mapped into this logical floor frame through a per-camera calibration (homography) stored separately with its own provenance and error estimate. They must never be stored in image space against tables.
- Any observation-derived table state must carry `source:'camera'`, a confidence and `asOf`, and must sit alongside the staff-recorded dimensions above, never overwriting them.
- Layout version ids pin which geometry an observation was mapped against. Recalibration is needed when a new version moves a table.
- No identity, face, biometric or emotion attributes may be stored. Only zone/table occupancy counts and dwell aggregates are in scope.
