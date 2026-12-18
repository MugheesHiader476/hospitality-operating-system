# Dataset strategy and Phase 8A handoff

## Planned corpora

| Corpus | Annotation unit and coverage |
| --- | --- |
| Object detection and segmentation | Frames and object shapes. People, tables/chairs, booths/benches, menus, plates, glasses and trays, with truncation and visibility tags. |
| Posture and pose | Visible keypoints or explicit seated, standing, occluded and uncertain states. Cover children/high chairs, booth geometry and varied angles. |
| Customer–table association | Timestamped links from temporary tracks to table/seat regions, plus visibility, ambiguity and entrance/exit zones. |
| Occupancy and cleanliness | Table/time windows with independently checked occupancy, exact count when observable, temporary absence, belongings, dirty/cleaning/ready and ignore regions. |
| Service activities / temporal events | Start and end tolerances and verified events where available for attendance, walk-by, menu, order-taking hypotheses, service assist, delivery, clearing and cleaning. Include overlapping activities and partial visibility. |
| Multi-object tracking | IDs scoped to clip or synchronized camera overlap, ignore spans and occlusion. Keep identity anonymous. |
| Operational timing and predictive analytics | De-identified sessions with verified timestamps, censoring, service and payment references and provenance. Store restricted operational data separately. |
| Difficult and ambiguous scenarios | Multi-view, low light, crowding, obstructions, furniture changes, similar uniforms, ambiguous interactions, vacant-with-belongings and failure segments. |
| Synthetic restaurant environment | Controlled geometry, viewpoints and simulated events with explicit synthetic origin. Used for testing or labeled research only. |

## Acquisition and rights

Candidate catalogs include Kaggle, Roboflow Universe, Hugging Face, COCO, Google Open Images and academic datasets, alongside staged recordings, authorized restaurant footage and simulation. A catalog's label is insufficient to establish rights to every asset. Record original source, owner, terms and version, permitted commercial use, derivatives and redistribution, required notices, consent/authority and restrictions. Preserve terms evidence at approval time. Use statuses Proposed, Approved, Restricted, Rejected or Pending Review. Quarantine ambiguous provenance and obtain permission before ingesting restricted material. Use minimized participant and venue metadata, no audio or personal identity tracking, and coordinate deletion/retention with operations and legal owners.

## Reproducible pipeline design

Discover candidates and record source manifests → review permissions and ontology mapping → download approved artifacts with checksum/resume, quota and version → quarantine/validate decode and format → extract bounded frames and clips with stable parent references → clean and deduplicate exact bytes and near-duplicate clips and cross-catalog copies → normalize labels → propose assisted boxes/masks/tracks/actions → route to reviewer with disagreement resolution → report coverage and balancing → assign leak-safe train/validation/test groups → apply augmentation only to training outputs → export versioned releases and checksums → evaluate and nominate difficult samples for approved active learning.

Use a compact schema for `source_id`, external version/revision, original asset hash/URI, `asset_id`, parent and transform lineage, clip intervals/scene and group, rights record, capture context, ontology version, label scope, provenance, reviewer role/decision, revision, split, release ID and manifest checksums. Attribute label status to individual annotations rather than a whole export. Distinguish human verified, unverified, AI-generated and synthetic data. Maintain immutable manifests and invalidate dependent releases when rights change. Suggested exports are COCO-style boxes/masks/keypoints, MOT-style clip tracks and timestamped JSONL events or Parquet operational features. The canonical annotations should preserve uncertainty and source links in all export mappings.

Group split assignment by venue, camera, recording session, related clips and duplicate lineage. Use time splits for forecasting and separate venue/condition holdouts for out-of-distribution testing. Keep test labels sealed from tuning. Audit empty frames, disagreements, class/range coverage, privacy handling, unknown labels, cross-split duplicate leakage and export reproducibility. Report verified annotation counts and coverage per release, and keep synthetic benchmarks identifiable.

## Handoff and exit criteria

When the dedicated instructions arrive, confirm scope, approved catalogs and rights, target classes, volume, storage allowance, annotation review capacity, authorized footage path and output formats. Start with a CPU-first, disk-bounded sample pipeline. Prefer versioned manifests and a deterministic split/export over volume. Recheck available disk and package support, and obtain access approvals only where needed. A Phase 8A release should include approved inventory, exact commands and pinned dependency versions, label guide with adjudication rules, mapping and split definitions, leakage and quality reports, class/condition coverage, and a reproducible versioned export. Separate staged or real pilot coverage gaps from generic pretraining data. Scope and sample-size targets await the dedicated prompt.

## Handoff contracts • DATA-01–08

The dedicated dataset instruction remains necessary. None is inferred from the POS audit. Preserve this specification and the [accepted baseline](PROJECT_SPECIFICATION.md) when incorporating further dataset instructions. P8A can run independently after authorization. P8B consumes an approved immutable release. P9 needs field-relevant calibration evidence. P15 reopens acquisition only under venue rights.

| Boundary | Release evidence | Stop condition |
| --- | --- | --- |
| Discovery → ingest | Approved artifact manifest, terms snapshot, digest, quota and deletion owner | Unclear derivative/training rights, absent authorization or exhausted budget |
| Ingest → labels | Decode and privacy report, parent chains, duplicate clusters, source and synthetic tags | Missing lineage or unreviewed sensitive content |
| Review → export | Per-class guide, double-reviewed sample, disagreement/adjudication log, frozen ontology and split seed | Unresolved critical errors, shared group across splits or test data used for tuning |
| Export → training | Two identical manifest builds, zero unauthorized assets, signed release and sealed test groups | Checksum drift or missing genuine coverage for claimed evaluation |
| Training → deployment | Data/code/config hashes, model card, per-slice evidence, independent reviewer, engine parity and signed prior release | No blind test, unapproved weights, performance or rollback gate failure |

On rights withdrawal disable access, trace descendants to labels, releases and models, quarantine affected outputs and determine required deletion or retraining under applicable terms. Active learning nominations require separate consent/rights review and independent relabeling. Never feed staff corrections straight into a deployed model.

## Phase 8A execution (18 Dec 2026)

This strategy was executed locally on the `phase8a/datasets` branch. See [PHASE8A_EXECUTION.md](PHASE8A_EXECUTION.md) for actual numbers and [DATASET_PIPELINE_ARCHITECTURE.md](DATASET_PIPELINE_ARCHITECTURE.md) for the implementation.

| Item | Outcome |
|---|---|
| Corpora with real data | COCO 2017 dining-context images, licence-filtered: detection, segmentation and keypoints with source labels |
| Synthetic corpora | Detection, occupancy, relations, tracking and temporal events (exact), plus operational sessions |
| Rule-derived candidates | Posture, association and occupancy |
| Not acquired | Restaurant-specific or CCTV imagery, real video, and real service actions. Blockers: credentials and authorisation. |
| Boundary contracts above | Implemented as code gates: licence gate, leakage gate, immutable release, audit |
| Review → export boundary | **Not met**: no double-reviewed sample. The release is therefore provisional. |
