# Phase 8B entry gate — model-development readiness (prepared 18 Dec 2026)

**Status: stopped at the gate.**
- Phase 8B (model development) needs separate authorisation. No model was trained in Phase 8A.
- The only gradient steps were a bounded 10-step loader-compatibility smoke on an untrained detector. No weights were saved, and nothing was measured about accuracy.

## 1. What 8B can consume

The immutable local release is `hoteldataset/data/releases/ssds-0.1.0`.
- **Classification:** Provisional training dataset. It is structurally valid, but human review is required.
- **Inventory:** see `DATASET_RELEASE_MANIFEST.json` for exact counts and checksums.

| Export | Origin and label provenance | Fit for 8B |
|---|---|---|
| `detection/real` (COCO JSON, YOLO) | COCO 2017 dining-context images. Licences: CC BY 2.0, no known copyright restrictions, or US Government work. Labels are COCO human annotations (`source_provided`). | Baseline fine-tuning and benchmarking of person, table and chair detection. **Not restaurant-specific.** |
| `keypoints/real` | COCO person keypoints (`source_provided`) | Pose and posture baselines |
| `candidates/` | RT-DETR candidates (`ai_candidate`) | Review prioritisation and pseudo-label research only. Never ground truth. |
| `occupancy/` | Real: rule-derived (`heuristic_candidate`). Synthetic: exact. | Occupancy-classifier prototyping. Real rows need review before use as labels. |
| `relations/` | Real: rule-derived. Synthetic: exact. | Association-model prototyping |
| `detection/synthetic`, `tracking/synthetic`, `temporal/` | Procedural renders and sequences (exact) | Pipeline, loader and tracker integration tests; pretraining experiments. **Not evidence of field performance.** |
| `operations/synthetic` | 10,002 simulated sessions, contract-validated | Forecasting-pipeline engineering and software tests only |

## 2. Blocking gaps (honest)

1. **No human-reviewed labels.**
   - The quality gates (annotation precision ≥ 98%, recall ≥ 95%, ≥ 90% of matched boxes at IoU ≥ 0.75, occupancy agreement ≥ 98%, temporal agreement ≥ 95%) are **not evaluated**. There is no independent reference.
   - The agreement numbers in DATASET_QUALITY_REPORT.md compare models with COCO's own labels, on data those models were trained or selected on.
2. **No real restaurant or overhead-CCTV imagery.**
   - Roboflow sources need credentials. Authorised recordings need Phase 9 camera authorisation.
   - The real-data domain gap (viewpoint, lens, lighting, venue layout) is unmeasured.
3. **No real video.**
   - Tracking and service-action models have only synthetic sequences: stylised bodies, straight-line motion, 2 fps.
4. **Missing real classes.**
   - plate, tray, booth, counter, food_container and cleaning_equipment have no real labels; COCO has no such classes.
   - Open Images V7 (CC BY 4.0 annotations, per-image CC BY 2.0) is the next acquisition target after per-image licence checks.
5. **Licence decisions pending with the owner.**
   - Whether CC BY-SA 2.0 images may be used: 1,245 relevant train2017 images and 45 val2017 images are held back.
   - Whether publicity-rights risk is acceptable for commercial use of identifiable people in public photos.
6. **Scene relevance.**
   - SigLIP zero-shot tags are uncalibrated candidates. They put only 23 of 2,425 real images in `restaurant_dining`, 213 including cafés and bars; 873 are neither indoor nor outdoor dining.
   - Use the tags to stratify only after a reviewed sample confirms them.
7. **Contamination.**
   - Every pretrained model used (RT-DETR, Faster R-CNN, ViTPose) was trained on COCO train2017. COCO val2017 informed their model selection.
   - 8B must evaluate on venue data that no model or threshold decision has seen.

## 3. Recommended 8B plan (technically justified, not authorised)

1. **Benchmark before training.**
   - Evaluate RT-DETR R50 and Faster R-CNN v2 zero-shot on a small **human-reviewed** venue sample, at least 300 frames from authorised recordings across at least 3 cameras.
   - The current 4 GB Quadro P2000 supports inference and small fine-tunes only. RT-DETR at batch 4 fp32 peaked at 0.68 GB; Faster R-CNN at batch 4 ran out of memory.
2. **Fine-tune only with reviewed data.**
   - Start from Apache-2.0 weights. Avoid AGPL detector stacks unless their licence is accepted.
   - Hold out by venue, camera and day.
3. **Occupancy.**
   - Use table-region classification on calibrated crops, with the image-to-floor homography from the layout version.
   - Evaluate against POS occupancy (`rest_assignments`) with a documented latency tolerance.
   - The output must remain evidence only.
4. **Tracking.**
   - Use ByteTrack or BoT-SORT on top of the detector. Validate on reviewed real clips; the synthetic MOT sequences serve integration only.
5. **Hardware for training at scale.**
   - At least a 16–24 GB GPU, or approved cloud budget. Neither is available or authorised.

## 4. Entry checklist for 8B

| Item | State |
|---|---|
| Immutable release with manifest and checksums | **Done:** `ssds-0.1.0`, audited |
| Licence and source registry with evidence | **Done**, with owner decisions pending (§2.5) |
| Human-reviewed evaluation set | **Blocked:** reviewer capacity |
| Real venue footage | **Blocked:** Phase 9 authorisation |
| Training hardware or budget | **Blocked:** owner |
| 8B written authorisation | **Not given** |
