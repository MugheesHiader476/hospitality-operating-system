# Dataset quality report — `ssds-0.1.0` (18 Dec 2026)

**Classification: Provisional training dataset.** It is structurally valid, but human review is required. **No quality gate is passed.**

Every number below was measured by the pipeline in this run. The sources are:
- `data/reports/verification.json`
- `data/reports/disagreements.json`
- `data/reports/ops_contract_validation.json`
- the release audit

## 1. What the numbers are — and are not

- There is **no human-reviewed reference**: `human_reviewed = 0`, and no reviewer was simulated.
- The only reference is the **COCO 2017 source labels**, which are human annotations (CC BY 4.0). All detection and keypoint metrics are therefore *agreement between a candidate model and COCO source labels*.
- **Contamination:** RT-DETR, Faster R-CNN v2 and ViTPose were trained on COCO train2017, and their authors used val2017 for model selection.
  - Train2017 figures are reported separately as `train2017_contaminated` and are optimistic by construction.
  - Val2017 figures are less contaminated, but **not** independent.
- **Reference quality:** COCO labels themselves are incomplete. Missing cutlery and partly visible chairs are the most common gaps, and are queued as `possible_missing_source_label` (286 items).
- The source real labels that are exported are the COCO labels, not model output. Candidate quality therefore does not affect the exported ground truth. It only governs review prioritisation and any future pseudo-labelling.

## 2. Threshold calibration protocol

- Val2017 (115 commercially eligible dining-context images) is split by sha256 of its duplicate-group id:
  - **calibration half:** 66 images, used to choose per-class thresholds
  - **evaluation half:** 49 images, untouched by threshold choice
- Thresholds are chosen per class: the lowest score with calibration precision ≥ 0.90 and at least 10 TP, else max-F1, else `insufficient_support`.
- Matching is greedy at IoU ≥ 0.5, and crowd regions absorb matches.
- Intervals are Wilson 95% intervals.

## 3. Candidate-vs-source agreement, evaluation half (49 images)

**RT-DETR R50**

| Class | Threshold | Precision [95% CI] | Recall [95% CI] | ≥ IoU 0.75 among matches |
|---|---|---|---|---|
| person | 0.45 | 0.92 [0.84, 0.96] | 0.91 [0.82, 0.96] | 0.91 |
| dining_table | 0.60 | 0.92 [0.75, 0.98] | 0.39 [0.28, 0.52] | 0.91 |
| chair | 0.80 | 0.95 [0.78, 0.99] | 0.29 [0.20, 0.41] | 0.90 |
| cup | 0.60 | 0.79 [0.63, 0.90] | 0.59 [0.44, 0.72] | 0.89 |
| glass | 0.30 | 0.67 [0.39, 0.86] | 0.80 [0.49, 0.94] | 0.75 |
| bowl | 0.80 | 0.80 [0.49, 0.94] | 0.33 [0.18, 0.53] | 0.88 |
| bottle | 0.80 | 0.92 [0.65, 0.99] | 0.55 [0.34, 0.74] | 1.00 |
| cutlery | 0.70 | 0.87 [0.62, 0.96] | 0.32 [0.20, 0.47] | 1.00 |
| food_item | 0.80 | 0.91 [0.78, 0.97] | 0.48 [0.37, 0.60] | 0.94 |
| kitchen_equipment | 0.40 | 0.58 [0.32, 0.81] | 0.88 [0.53, 0.98] | 0.86 |
| bench | insufficient support | 0.75 [0.30, 0.95] | 0.27 [0.10, 0.57] | 0.33 |
| sofa | insufficient support | 0.67 [0.35, 0.88] | 0.67 [0.35, 0.88] | 0.83 |

**Faster R-CNN v2**, selected rows (all rows are in verification.json):

| Class | Precision [95% CI] | Recall [95% CI] |
|---|---|---|
| person | 0.87 [0.77, 0.93] | 0.84 [0.75, 0.91] |
| dining_table | 0.79 [0.64, 0.88] | 0.56 [0.43, 0.68] |
| chair | 0.92 [0.74, 0.98] | 0.31 [0.21, 0.42] |
| cup | 0.90 [0.75, 0.97] | 0.61 [0.46, 0.74] |
| kitchen_equipment | 0.24 [0.12, 0.42] | 0.88 [0.53, 0.98] |

- **Calibration:** ECE on the evaluation half is 0.145 for RT-DETR and 0.227 for Faster R-CNN. Neither model's raw scores are calibrated probabilities.
- **Conclusion:** with intervals this wide (49 images), no class can be shown to meet the instruction's gates (precision ≥ 0.98, recall ≥ 0.95, IoU ≥ 0.75 for ≥ 90%). Recall for chairs, tables and tableware is far below them. **Candidates must not be promoted to ground truth.**

## 4. Keypoints and posture

| Set | Matched persons | OKS mean | OKS ≥ 0.75 | Posture-rule agreement (both decided) |
|---|---|---|---|---|
| val2017 | 134 | 0.896 | 0.93 | 1.00 [0.90, 1.00] on 34 decided |
| train2017 (contaminated) | 3,337 | 0.906 | 0.95 | 0.994 [0.985, 0.998] |

- The posture rule is `posture-rule-1`, applied to keypoints. "Agreement" compares the rule applied to ViTPose keypoints with the same rule applied to COCO keypoints.
- This measures keypoint consistency, **not** posture correctness. The rule itself has never been validated against human posture labels.
- The rule abstains (`unknown`) for 4,457 of 5,404 source persons, mostly because lower-body keypoints are not visible.

## 5. Occupancy and relations (rule-derived)

- On real images, occupancy is `heuristic_candidate`: a person–table association rule over source boxes and keypoints.
- Over 1,427 table pairs, the rule applied to candidates agrees with the rule applied to source labels on 1,114 (78%).
- That is rule self-consistency, not occupancy accuracy. A 98% occupancy gate **cannot** be evaluated without reviewed real occupancy labels.

## 6. Model disagreement and review load

- 2,219 of 2,425 real images have at least one disagreement (candidate vs source, or RT-DETR vs Faster R-CNN), covering 12,076 objects.
- The review queue has 24,110 items over 2,406 samples:

| Item type | Count |
|---|---|
| model disagreement | 12,076 |
| low confidence | 9,399 |
| occupancy | 1,543 |
| random audit | 757 |
| possible missing source label | 286 |
| evaluation set | 49 |

- Static review pages (20 pages, 1,200 samples) and a CVAT COCO import (500 images) are generated. **0 items have been reviewed.**

## 7. Structural and data integrity (measured)

| Check | Result |
|---|---|
| Downloads | 2,426 files, 661.5 MB, **0 failures**. Every file is sha256-verified; the annotation zip matches its pinned checksum. |
| Decode, EXIF, dimension checks | 2,425/2,425 ok, 0 quarantined |
| Annotation validation | 26,770 normalised labels, 0 quarantined, 10 `bbox_tiny` warnings |
| Exact duplicates | 0 |
| Near duplicates | 2 pairs. pHash ≤ 6 and dHash ≤ 8: 1 real and 1 synthetic pair, grouped. SigLIP cosine ≥ 0.95: 12 real pairs reported; none ≥ 0.985, so none merged. |
| Leakage | 0 groups, 0 near-duplicate pairs and 0 identical byte strings cross splits |
| Licence gate | 0 excluded at export. Only CC BY 2.0, "No known copyright restrictions" and US Government images are in the release. |
| Release audit | 12,602 checksummed files, 0 errors, 0 warnings |
| Reproducibility | A rebuild from commit `6d83cd1` gave byte-identical `checksums.sha256` (sha256 `5125763e…fbfc22`) |
| Loader smoke test | COCO DataLoader full pass: 1,627 real and 2,080 synthetic train images. YOLO parse: 26,575 real boxes (= 26,770 − 195 crowd regions, excluded by design). Parquet row counts match. A 10-step forward/backward on an untrained detector gave finite losses; no weights were saved. |
| Synthetic operations | 315,984 commands validated against the compiled zod `restaurantRoutes`: 0 invalid. 451,409 events: 0 unknown kinds, 0 invariant violations. |
| Synthetic tracking | 40 sequences, 1,600 frames, 17,873 boxes, 211 events: 0 validation errors |

## 8. Domain-relevance finding (candidate)

SigLIP zero-shot scene tags are uncalibrated `ai_candidate` values. They suggest that most "dining-context" COCO images are **not restaurants**:

| Tag | Images |
|---|---|
| home_dining | 822 |
| other_indoor | 531 |
| other_outdoor | 342 |
| kitchen | 325 |
| outdoor_dining | 192 |
| cafe | 138 |
| bar | 52 |
| restaurant_dining | 23 |

- A visual spot-check of the 12 real preview images by the agent (not a human review) agrees: it shows a hotel bedroom, a kitchen, an airplane seat and a meeting.
- COCO labels in these images remain valid general detection labels.
- They must not be described as restaurant data, and they will not measure venue performance.

## 9. Gate status

| Gate (instruction) | Status |
|---|---|
| Annotation precision ≥ 98%, recall ≥ 95%, IoU ≥ 0.75 on ≥ 90% | **Not evaluated:** no reviewed reference. Candidate agreement is far below the gates. |
| Occupancy agreement ≥ 98% | **Not evaluated** |
| Temporal agreement ≥ 95% | **Not evaluated** for real data. There is no real video; synthetic sequences are exact by construction. |
| Licence, leakage, duplicates, checksums, reproducibility | **Passed** (structural) |
| Human review of the evaluation set | **Not done** |
