# AI architecture

## Edge pipeline

1. Open only enrolled inputs using RTSP for compatible live streams, ONVIF where supported for discovery/profile configuration, or approved USB and recorded-video sources. Keep decode, bounded per-camera buffers and reconnect loops independent. Measure frame age, decode errors, frame arrival, obstruction/freeze and dropped frames. Time-align cameras with synchronized clocks and record skew.
2. Detect people and relevant objects, track using per-stream ephemeral IDs, and estimate seated/standing posture and visibility when reliable. Project calibrated floor anchors to table, chair, booth and region geometry. Fuse temporal dwell, paths, posture, activity and authorized operational context. Tie each inference to a layout, calibration, model and frame time interval.
3. Estimate count and occupancy using stable spatial/temporal support. Fuse overlapping views by location and time with conservative deduplication or a designated primary view. Retire temporary track IDs. No biometric identifiers, re-identification embeddings retained across visits, emotion inference or audio collection.
4. Observe interaction hypotheses using zone entry, dwell, approach/interaction/departure sequence and counterexamples such as staff passing through. Use additional temporal models only where baseline errors justify them. Keep staff role estimates coarse and independent of individual identity.
5. Emit bounded, timestamped evidence and camera health. Use configurable per-event confirmation windows, calibrated thresholds and hysteresis. Handle seconds of stable evidence differently from a single detection. Drop or demote stale, low-confidence, obscured or calibration-mismatched evidence. Send uncertain or high-impact cases for review and keep authoritative state intact.
6. Allow authorized local/remote viewing via scoped media grants. Overlay detections with frame timestamps and public-safe IDs only in the staff view. Keep raw video edge-local by default, with explicit limited exceptions and retention. Use constrained storage and sampling, adaptive FPS and a CPU-compatible path. Serve health independently when inference fails.

| Capability | Initial feasibility | Validation and release gate |
| --- | --- | --- |
| People, tables, chairs, booths, anonymous tracking, sitting/standing, counts, table association, arrival/departure and occupancy hypotheses | Plausible with calibrated placement and sufficient visibility. Domain shifts, partial frames, children/high chairs and compressed footage affect accuracy. Deployment may use configured furniture geometry more reliably than run-time detection alone. | Field-held-out labels, confidence calibration, count and event quality by lighting, occlusion and seat type. Safe abstention after health loss. Verified departure and readiness remain separate. |
| Staff likelihood, table interactions and customer assistance gestures | Temporal/spatial dwell and authorized task context can help. Camera angle and ambiguous intent limit semantics. | Validate against walk-bys, overlapping staff, occlusion and natural gestures. Assistance remains a candidate until verified or sent directly by a guest. |
| Menu/tray detection, probable order-taking, food or beverage delivery and plate clearing | Small objects, multiple courses and lookalike behaviors require labeled sequences and real pilots. | Use confirmed customer/staff, POS or KDS records for order and preparation facts. Confirm quantities through waiter or provider records. |
| Dirtiness, cleaning and preparation | Viewpoint, lighting, leftovers and table clutter make appearance an unreliable readiness decision. | Verify with cleaning workflows and adverse-case labels. A clear camera view does not grant readiness. |
| Furniture movement and camera alignment | Compare repeated geometry with the published plan, disambiguating camera drift and objects temporarily moved. | Flag for authorized review; no automatic changes to capacity, walking routes or arrangement. |
| Multi-camera consistency and health | Location/time association and calibrated overlap are feasible under bounded skew; limited viewpoints may only support independent counts. | Verify overlap and outage behavior before enabling any count fusion. Include obstruction, freeze, redirection and reconnect. |

Version and sign model manifests (checkpoint hash, preprocessing, ontology, thresholds, runtime and dataset/evaluation references). Use measured resource budgets and CPU/GPU parity. Run a shadow comparison against verified evidence, then controlled rollout with rollback to a known model and observation health fallback. Drift monitoring uses changes in data coverage, abstention, review disagreements and errors on sampled verified labels. Training and promotion cannot silently relabel operational evidence.

## Forecasting and assistant

Start with empirical median and quantile ranges grouped by daypart, party size, session stage, station and branch where samples suffice. Use coarser priors or abstain for sparse segments. Track censoring for still-open sessions. Use walk-forward evaluation with time- and venue-held-out groups, coverage and errors by segment. Forecast table release, guest waits, dining durations, prep times, demand and peaks, conflict/no-show risk, staff workload, kitchen congestion, staffing needs and turnover. Forecasts carry horizon, version, data age, sample coverage and confidence range. Booking continues through the deterministic allocator.

Manager questions should call allowlisted typed read tools for attention, wait causes, bookable capacity, workload, release intervals, bottlenecks, staffing, utilization and shift delays. Scope tools to the caller and resource; expose source records, as-of time, scope and calculation definitions where applicable. Show sparse or unavailable data. Future consequential actions require a separate authorized command with validation, an approval decision and audit. See [security and privacy](SECURITY_AND_PRIVACY.md).

## Evaluation decisions • P8B, P9, P10 and P12

Python service owns inference and versioned evidence batches. FastAPI is optional for authenticated local health/configuration and replay control. Run decode and inference workers separately from request handling. Evaluate FFmpeg builds for decoding and OpenCV for calibration and geometry. Compare a CPU baseline with PyTorch research runs and ONNX Runtime deployment. Test TensorRT only on approved NVIDIA hardware with measured numerical parity, throughput, memory and sustained heat. See [candidate licenses and tradeoffs](TECHNOLOGY_EVALUATION.md).

Compare a small detector with RT-DETR and a rights-cleared YOLO candidate using identical splits. Add reviewed segmentation masks where bounding boxes confuse neighboring tables, pose when seat anchors are ambiguous, ByteTrack against motion-only alternatives and a short temporal classifier against deterministic dwell rules. Disable persistent appearance identification. Report detector AP, mask IoU, pose error, IDF1, exact count, per-table occupancy, temporal precision/recall and abstention. Fit calibration on validation only, inspect reliability curves and error by lighting, crowding, camera and occlusion. Freeze thresholds before blind evaluation. Low confidence, mismatched versions or invalid calibration route to review or unknown.

A confirmed waiter task can label a service timeline. An observation cannot certify attendance, enter an order, mark a quantity served or establish payment. Shadow releases first, canary by branch after approval, revert signed artifact and thresholds together on regression or health alarm. Persistent records retain original provenance. [Streaming boundary](CAMERA_ARCHITECTURE.md)

## Phase 8A outcome (18 Dec 2026)

The dataset pipeline exists: the `ssds` package (DATASET_PIPELINE_ARCHITECTURE.md). It produced the first immutable provisional release, `ssds-0.1.0`. Facts that constrain the decisions above:

- **Candidate annotators, measured locally on a 4 GB Quadro P2000 (sm_61, served by the torch cu126 sm_60 kernels):**
  - RT-DETR R50 (Apache-2.0) at fp32 batch 4: 6.2 images/s, 0.68 GB peak.
  - Faster R-CNN v2 (torchvision) at batch 1: 1.98 images/s (full run). Batch 4 ran out of memory.
  - ViTPose-B (Apache-2.0) on detected persons.
  - SigLIP-B (Apache-2.0) for zero-shot scene tags and embeddings.
- **Licensing:** OpenAI CLIP was not used, because its model card declares no licence. AGPL detector stacks were not used.
- **Ontology:** ontology 1.0.0 (`DATASET_ONTOLOGY.json`) separates visual facts from operational interpretation, and adds a `heuristic_candidate` provenance for rule-derived labels.
- **Operational mapping:** each name in the mapping section of the ontology was checked against the POS source.
- **What the agreement numbers mean:** every agreement number is candidate vs COCO source labels, on data the models were trained on or selected with. None is a quality gate. 8B benchmark selection must use reviewed venue data (PHASE8B_READINESS.md).
