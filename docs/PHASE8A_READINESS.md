# Phase 8A entry gate — dataset-engineering readiness (prepared 17 Dec 2026)

**Status: stopped at the gate.**
- No dataset has been downloaded or discovered online, no media has been acquired, no annotation tool has been set up, and no model has been trained.
- No paid resource or camera has been touched.
- Phase 8A needs a separate master instruction that authorises the pipeline.
- The existing `DATASET_STRATEGY.md`, `AI_ARCHITECTURE.md` and `CAMERA_ARCHITECTURE.md` are preserved unchanged.

This file lists what Phases 5–7 now provide as the operational ground truth that future datasets must map onto (handover §70).

## 1. Authoritative identifiers
| Entity | Identity | Source |
|---|---|---|
| Tenant / branch | `tenant_id`, `branch_id` | v4 tenancy |
| Physical table | `rest_tables.id` (composite with tenant and branch); never reused | v5 |
| Layout geometry | `rest_layout_versions.id` + `version` (immutable; `document` jsonb), with a sha256 hex `digest` | v6 |
| Table placement per version | `rest_layout_tables(version_id, table_id, zone_id, element, x, y, width, height, rotation, shape)` in floor centimetres; unique per (version, table) | v6 |
| Furniture / regions | Layout document element `id` (string; uniqueness enforced by `validateLayout` with `DUPLICATE_ID`). Chairs, benches, walls, zones and service areas are elements; only tables are relational entities | v6 |
| Zone | `rest_zones.id` and `kind` | v6 |
| Approved combination | `rest_combinations.id` plus member tables | v6 |
| Dining session | `rest_sessions.id`, with table assignments in `rest_assignments` (began/ended) | v5 |
| Reservation | `rest_reservations.id` plus human `code` | v7 |
| Waiting-list entry | `rest_waitlist.id` | v7 |

## 2. Layout representation and the future camera interface
- **Coordinate frame**: a logical floor in centimetres. The origin is top-left with y pointing down; elements are positioned by their centre, with rotation clockwise in degrees. Each element records its geometry source: measured, estimated or manual. See SPATIAL_DATA_MODEL.md.
- **Contract for camera observations** (no code yet): each camera gets a calibration, mapping image to floor, stored with its own provenance and error. An observation must reference the `layout_version_id` it was mapped against. It must carry `source:'camera'`, a `confidence` and `asOf`. It never overwrites staff-recorded state. No identity, face, biometric or emotion attributes are recorded.
- A camera region maps to `rest_zones` or element ids. Monitored-region records (TWIN-04) are **not implemented**.

## 3. State ontology for labels
These come from TABLE_STATE_MACHINES.md and RESERVATION_STATE_MACHINES.md. The dimensions are independent and must stay separate label families:
- **Occupancy**: vacant or occupied, plus guest count.
- **Readiness**: ready, dirty, cleaning.
- **Service availability**: in service, out of service, blocked.
- **Reservation**: held, confirmed, arrived, seated, completed, cancelled, expired, no_show.
- **Order line**: draft, queued, accepted, preparing, ready, collected, served, cancelled.
- **Billing**: per line, billed or not (presence in `rest_bill_lines`, `UNIQUE(line_id)`). Per bill, the `sales.paymentstatus` value Pending or Completed. Settlement is the `restaurant.bill_settled` event.
- **Waitlist**: waiting, offered, seated, cancelled, left.

## 4. Operational timestamps (all `timestamptz`, UTC, server clock)
| Event | Column |
|---|---|
| Party seated | `rest_sessions.opened_at`, `rest_assignments.began_at` |
| Table changed | `rest_assignments.ended_at` and a new `began_at` |
| Order submitted | `rest_orders.submitted_at` |
| Kitchen accepted / started / ready | `rest_order_lines.accepted_at`, `.started_at`, `.ready_at` |
| Collected / served | `.collected_at`, `.served_at` |
| Item cancelled | `.cancelled_at` with reason |
| Bill issued / paid | `sales.saledate`, `payments`, via `rest_bills` |
| Departure | `rest_sessions.departed_at` |
| Session closed | `rest_sessions.closed_at` |
| Cleaning | Outbox events `restaurant.table_cleaning` and `restaurant.table_ready` (ordered by outbox sequence and timestamp) |
| Reservation lifecycle | `rest_reservations.*_at` and `rest_reservation_history.at` |
| Waiting | `rest_waitlist.joined_at`, `seated_at`, `ended_at`; offers in `rest_waitlist_history` |

Durable events are in `pos_outbox`, which gives a per-branch monotonic `seq`, the event kind, the entity, the actor, a correlation id and provenance (`staff` or `guest`). There are 66 restaurant event kinds in Phases 5–7 (Phase 5: 41, Phase 6: +9, Phase 7: +16). Payloads contain no PII.

## 5. Mapping datasets to operational events (specification for Phase 8A)
Candidate visual classes map to these operational facts:
- person seated at table → occupancy and guest count;
- plate placed → served;
- staff at table → service interaction (no POS equivalent yet; Phase 10);
- table bussed or wiped → cleaning.

The rules any future label must follow:
1. Each label states its provenance: one of `verified`, `source_provided`, `ai_candidate`, `human_reviewed`, `synthetic` or `unknown`. **Unknown is never a negative.**
2. Operational records are the reference for time alignment. They are staff-entered, so they carry human latency; any agreement metric must report that tolerance.
3. Splits are leakage-safe by branch, by day and by camera.
4. Synthetic fixtures, including every `tests/*.cjs` tenant (BISTRO, OTHER, DINER, LONDON, SCALE) and the `example.invalid` contacts, are **test data only**. They are never evidence of field accuracy.

## 5a. Candidate external datasets (aspirational only)
None of these was downloaded, fetched or checked in this execution. Licence and terms are **unverified** and must be reviewed per dataset (including commercial use, redistribution and attribution) before any Phase 8A acquisition.
| Candidate | Possible use | Status |
|---|---|---|
| COCO | Generic person, chair, dining table, cup and bowl detection pretraining | Aspirational; licence unverified |
| Open Images | Broader object classes (tableware, food) | Aspirational; licence unverified |
| MOMA (multi-object multi-actor activity) | Activity and interaction structure | Aspirational; licence and access terms unverified |
| AVA (atomic visual actions) | Person-action labels (sit, stand, eat) | Aspirational; licence and source-video terms unverified |
| Roboflow Universe projects | Restaurant or table-occupancy community sets | Aspirational; per-project licences vary, unverified |
| Kaggle datasets | Restaurant and occupancy sets | Aspirational; per-dataset licences vary, unverified |
| Hugging Face Hub datasets | Various | Aspirational; per-dataset cards and licences unverified |

Public datasets do not prove field performance in a specific restaurant. Phase 8A must measure performance on authorised, consented, site-specific data, kept separate from synthetic fixtures.

## 6. Privacy requirements carried forward
- Guest contact data exists only in reservations and the waiting list. It is masked without `reservation.contact` and kept out of events and logs.
- No facial, biometric or emotion recognition, no covert audio and no permanent cross-visit tracking.
- Anonymous tracks must be short-lived.
- Real restaurant recordings need owner authorisation, signage and consent decisions. These are policy items, not engineering ones.

## 7. Readiness checklist
| Item | State |
|---|---|
| Table and furniture identifiers | Ready (v5/v6) |
| Versioned layout representation | Ready (v6, immutable versions) |
| Table state ontology | Ready (documented and enforced) |
| Dining-session lifecycle | Ready (v5) |
| Service, order, preparation and delivery events | Ready (v5 outbox) |
| Reservation lifecycle | Ready (v7) |
| Provenance conventions | Ready for staff/guest; camera conventions specified, not implemented |
| Camera-region interface | Specified only |
| AI observation contract | Specified only |
| Synthetic fixture separation | Ready: fixtures are created only by `tests/*.cjs` inside isolated clusters. The v5–v7 migrations insert no business rows; their only INSERT is the `schema_migrations` record. |
| Dataset licences, sources, storage budget, GPU and annotation tooling | **Not started**; needs the Phase 8A authorisation |
| Electron UI runtime verification | **Blocked** by the host chrome-sandbox; needs an owner root action |
