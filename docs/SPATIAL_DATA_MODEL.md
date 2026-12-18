# Spatial data model (Phase 6)

Extracted from DIGITAL_TWIN_ARCHITECTURE.md (authoritative copy). Source: `packages/contracts/restaurant.ts` (`layoutDocument`) and `packages/database/v6.ts`.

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

## Camera-readiness contract (documentation only; no camera code)
- Future camera observations must be mapped into this logical floor frame through a per-camera calibration (homography) stored separately with its own provenance and error estimate. They must never be stored in image space against tables.
- Any observation-derived table state must carry `source:'camera'`, a confidence and `asOf`, and must sit alongside the staff-recorded dimensions above, never overwriting them.
- Layout version ids pin which geometry an observation was mapped against. Recalibration is needed when a new version moves a table.
- No identity, face, biometric or emotion attributes may be stored. Only zone/table occupancy counts and dwell aggregates are in scope.
