# Real-world recording plan (Phase 8A.2 §21)

**Status: plan and tooling only. No camera has been accessed and no footage exists.** Recording requires separate
owner authorisation at the Phase 9 gate, a site-specific privacy/legal assessment and staff/customer notice. Nothing in
this plan authorises recording.

## Why real footage is needed
Public photo datasets (COCO, LVIS, Open Images) are hand-held photographs of mixed scenes, and the synthetic renders
are schematic. The [gap analysis](RESTAURANT_DATASET_GAP_ANALYSIS.md) shows that none of them supplies:

- fixed CCTV viewpoints
- the lighting and lens of real restaurants
- table-level occupancy over time
- real service events: arrival, seating, delivery, clearing, cleaning
- calibrated image-to-floor geometry

The acceptance gates (precision ≥ 98 %, recall ≥ 95 %, ≥ 90 % of matched IoU ≥ 0.75, occupancy ≥ 98 %, temporal ≥ 95 %)
can only be evaluated on such footage, using independently reviewed labels.

## Target volume (from §19)
| Item | Target | Basis |
|---|---|---|
| Authorised video | 10–20 h | ≥ 3 sites × ≥ 2 cameras × service periods (breakfast/lunch/dinner/closing) |
| Real action clips | 1,000–2,000 | event-centred clips cut from the footage (arrival, seating, delivery, dish collection, departure, cleaning) |
| Tracking sequences | ≥ 200 real | 30–120 s windows with ≥ 1 table transition each |
| Evaluation frames | 300–500 | sampled ≥ 10 s apart, stratified by camera, lighting and occupancy; locked |

## Site and camera conditions to cover
- **Viewpoints:** ceiling (near-overhead), corner high (CCTV-typical, 2.4–3.2 m), wall mid-height. Fisheye only if the
  site uses it, with its calibration recorded.
- **Lighting:** daylight, evening artificial light, dim bar lighting, mixed light with window glare.
- **Occupancy:** empty, low, peak, plus turnover (vacated, dirty, cleaning, ready).
- **Table types:** square, rectangular, round, booth, bar counter, combined tables.
- **Occlusion:** staff passing, people standing, trays, tall menus, plants and pillars.

## Required before any recording (enforced by tooling)
Each `recording_session` manifest (`datasets/schemas/recording_session.schema.json`) must carry:

- tenant, branch and camera ids
- the layout version and calibration version
- an authorisation record: reference, approver, timestamp, scope, purpose, and confirmation that signage is in place
- retention (delete-by date), viewpoint and conditions
- file checksums

Audio is refused. `ssds.recordings.import_session` rejects a session that has no complete authorisation and retention
record. It also rejects files whose checksums do not match or that fail to decode. Sampled frames go to quarantine and
review-pending, never directly into a release.

## Annotation protocol for real clips
- Use only anonymous track ids scoped to a single clip. No names, faces, embeddings or customer ids.
  `ssds.recordings.validate_clip_annotations` rejects identity-like fields anywhere in the document.
- Each event carries:
  - type, start and end
  - uncertainty in seconds
  - visibility (full, partial, occluded or out of view)
  - table id
  - tracks
- Event types: arrival, seating, standing temporarily, walking past, staff approach, staff–table interaction,
  food/beverage delivery, dish collection, customer departure, table vacated, cleaning, camera obstruction.
- Review tier P0. Every evaluation clip needs two independent annotators plus adjudication of disagreements.
  Training clips may be single-reviewed and are then marked `single_reviewed`.
- Frames are sampled at least 1 s apart within an event and at least 10 s apart for evaluation, to avoid near-duplicate
  adjacent frames.

## Privacy controls
- No facial recognition, biometric or emotion analysis, covert audio or cross-day identity tracking.
- Raw footage stays on encrypted local storage with access logging and is deleted on its retention date.
- Released derivatives contain only boxes, keypoints, table states and events. Images are included only if the
  site authorisation covers it.
- Staff and customer notice follows the site's legal assessment. This plan does not replace that assessment.

## Blockers (owner action)
1. Phase 9 authorisation and choice of pilot sites.
2. A legal and privacy assessment per site, including signage text and retention period.
3. Camera hardware and mounting at the site, and calibration against the published floor layout.
4. Named reviewers for P0 double review and adjudication.
