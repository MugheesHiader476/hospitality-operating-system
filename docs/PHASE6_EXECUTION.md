# Phase 6 execution: digital restaurant twin

Branch `phase6/digital-twin`, checkpoint commit `017b44a` (from Phase 5 `424279b`). Local only, not pushed.

## Scope delivered
- **Schema v6** (`packages/database/v6.ts`): 8 new RLS-scoped tables plus 4 new columns on `rest_tables` (`kind`, `accessible`, `zone_id`, `notes`):
  - `rest_floors` and `rest_zones` (kind enum).
  - `rest_layouts`: the editable draft, one per floor, with an optimistic `revision`.
  - `rest_layout_versions`: immutable published documents with a sha256 digest and `restored_from`.
  - `rest_layout_tables`: denormalised placements per version, for later allocation and camera mapping.
  - `rest_combinations` and `rest_combination_tables`.
  - `rest_adjacency`: an undirected pair, `CHECK table_a<table_b`.
- **Migration chain**: `verifyChain` checks the stored checksum of every evolution step (v4..top). The schema hash is compared only for the top version. `migrateRestaurant` is a no-op once v6+ is installed.
- **Grants**: the runtime role gets only `SELECT, INSERT` on `rest_layout_versions` and `rest_layout_tables`, so published versions cannot be modified or deleted. The test checks this with `has_table_privilege`. Drafts get column-level `UPDATE(revision,document,updated_by,updated_at)`.
- **Domain** (`packages/restaurant/twin.ts`):
  - Strict zod layout document. Units are centimetres. The origin is top-left with y pointing down. Element x/y is the centre and rotation is clockwise degrees. Values have at most 2 decimals. Each element carries a geometry `source` of manual, estimated or measured.
  - Validation: duplicate ids; table references (missing, foreign, placed twice); zone references; bounds checked against the rotated corners; overlap of furniture against furniture and structure using the separating-axis test. A chair touching a table is exempt, and so is any element with an approved `overlap` flag.
  - Draft save returns validation issues but does not block. Publish blocks while any issue remains.
  - Publish refuses:
    - a stale revision;
    - a table that is on another floor's latest published version;
    - removing a table that currently has a seated party.
  - Rollback publishes the old document as a new version. History is never rewritten.
  - Taking a table out of service needs a reason, and is refused while the table is occupied.
- **Live state** (`REST_TWIN`): built only from staff-recorded records. It includes occupancy, guests, waiter, seated time, item progress (draft/kitchen/ready/collected/served), unbilled lines, pending and settled bills, readiness, `asOf`, `source:'staff'` and `verification:'staff-recorded'`. Users without `layout.edit` do not receive drafts.
- **API**: 10 new routes and 10 IPC mappings (`openapi.json` and `ipc-registry.json` regenerated; boundaries suite passes). New grants are `layout.edit` and `layout.publish`, and there are 9 new outbox event kinds. As in Phase 5, socket clients receive only `invalidate` notices with no payload.
- **Renderer** (`src/features/restaurant/Twin.tsx`, nav "Floor plan"):
  - Live SVG plan. Each table shows a glyph and a status word, and the legend repeats them. A table-list alternative and a detail panel are provided. Actions: mark unavailable (with reason), return to service, cleaning steps.
  - Layout editor: add registered tables, add 11 element types, drag and multi-select (shift), arrow-key nudge (shift ×5), R/Shift+R rotate by 15°, Delete, Ctrl+D duplicate, undo/redo (50 steps), zoom, grid snap, align left/top, distribute, numeric inspector, geometry-source selector, approved-overlap flag, inline validation issues, version history with restore confirmation.
  - Decision: SVG, not React Konva. This adds no dependency, keeps the CSP unchanged, and SVG nodes remain in the accessibility tree.

## Verification (real runs, guarded disposable clusters)
| Command | Exit | Notes |
|---|---|---|
| `npm run typecheck` | 0 | |
| `npm run build` (renderer) | 0 | |
| `npm test` | 0 | services + upgrade |
| `npm run test:tenants` | 0 | |
| `npm run test:api` | 0 | |
| `npm run test:evolution` | 0 | v4-only path still verified after the chain refactor |
| `npm run test:boundaries` | 0 | after `api:spec` regeneration |
| `node tests/isolated.cjs restaurant` ×2 | 0, 0 | 6 PASS groups each; isolated restore of 60 relations |
| `npm run test:restaurant-ui` | not run | Electron blocked by chrome-sandbox / AppArmor (see Phase 5) |

Twin scenarios inside `tests/restaurant.cjs` (`exerciseTwin`):
- Floors, zones and tables. A cross-tenant zone insert is rejected with 422 by the composite FK.
- A draft with 4 kinds of defect returns `OUT_OF_BOUNDS`, `OVERLAP`, `TABLE_REFERENCE` and `TABLE_TWICE`, and publishing it returns 422.
- Rotating a table by 90° produces an overlap.
- Two editors save concurrently with the same base revision. The results are `[200,409]`, and the winner's rotation is persisted.
- Permissions: a designer cannot publish (403); a designer cannot edit tables (403); a stale publish returns 409.
- Versions: publishing v1 and v2 then restoring gives v3 with `restoredFrom 1` and the same digest as v1. The runtime role has neither UPDATE nor DELETE on versions.
- A table already on the ground floor cannot be published on the mezzanine (409).
- Combinations:
  - A single-table or duplicate combination is rejected (422).
  - A designer cannot create one (403).
  - Another tenant gets 404.
  - A table can belong to 2 combinations.
  - Adjacency is normalised.
- Cross-tenant reads and writes of versions and drafts return 404. A host's twin view contains no drafts.
- Live state:
  - Seating 5 at T03 shows as occupied/5/session/staff-recorded.
  - T03 cannot be shrunk while seated (409, existing rule).
  - An occupied table cannot be taken out of service (409).
  - Publishing a layout that removes the seated T03 is refused (409).
  - After departure the table is vacant and dirty.
  - T04 out of service refuses seating (409), then returns to service.
- Events: at least 5 `invalidate` notices with the correct tenant and branch, and all 9 new kinds are in `pos_outbox`.

## Not done / limits (honest)
- **UI runtime verification is blocked.** The editor and live floor typecheck and build but have not been driven in Electron. Status is *Implemented, not Verified*. No screenshots or axe results exist for Phase 6.
- No room-boundary polygon editing in the UI. The schema accepts `points` and validation handles polygons, but the editor creates rectangles and ellipses only.
- Overlap for polygons uses the polygon vertices as a convex hull approximation. Concave walls should be drawn as separate segments.
- The "Reserved" state appears only in the legend, as "available when reservations are enabled". It is wired in Phase 7.
- No camera calibration: the coordinate contract is documented for Phase 9 only.
