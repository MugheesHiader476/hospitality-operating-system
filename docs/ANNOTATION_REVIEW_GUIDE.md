# Annotation review guide

**Status:** the review infrastructure exists and is tested. **No human review has been performed.** `annotations/verified/` is empty, and every release is provisional until it is not.

## Tools
| Tool | Use | Status |
|---|---|---|
| Local HTML review pages (`ssds review` → `data/reports/review/`) | Image with source labels (green) and AI candidates (orange, dashed). Per-item decision: accept, reject, uncertain or correct (with class), plus a note. A reviewer id is required. The browser exports a decisions JSON file; nothing is uploaded. | Implemented, generated |
| CVAT (`annotations/review_pending/cvat_import_coco.json`, COCO 1.0) | Box geometry correction, keypoints, tracks and temporal intervals. Candidate attributes carry `provenance=ai_candidate` and the score. | Export implemented; CVAT itself **not installed**, which avoids a server stack. Import into a self-hosted CVAT when one is approved. |
| FiftyOne | Evaluated, not installed: it requires MongoDB. The HTML tool and CVAT cover the needs. | Not adopted |

## Queue priorities
The queue is rebuilt by `ssds review` and written to `review_pending/queue.jsonl`. Items appear in this priority order (highest first):

| Priority | Item | Why |
|---|---|---|
| 100 | `evaluation_sample` | Full review of the val2017 evaluation half, the seed of an independent evaluation set |
| 90 | `table_occupancy` | Occupied or empty candidates (safety-critical for future occupancy evidence) |
| 80 | `possible_missing_source_label` | A candidate scoring ≥ 0.8 with no source label |
| 70 (+10 rare) | `model_disagreement` | RT-DETR vs Faster R-CNN |
| 50 (+20 rare) | `low_confidence` | Within ±0.1 of the class threshold |
| 40 | `random_audit` | 5% of candidates that agree with the source, because high confidence is not correctness |

## Procedure
1. Open `data/reports/review/index.html` locally. The images contain identifiable people from public datasets; never publish them or share them outside the review team.
2. Enter your reviewer id. Decide items in priority order. Use `uncertain` freely; never guess.
3. Export the decisions file, then run `ssds review --out <file>`.
   - Import is atomic: an unknown item, an invalid decision, a class outside the ontology or a missing reviewer id rejects the whole file.
   - Re-importing the same file is a no-op.
4. History is append-only in `verified/review_log.jsonl`, with reviewer, role, decision, file hash and time.
5. **Double review (H8A-REV-02, enforced in code by `review.consensus`).** `verified/labels.jsonl` is recomputed after every import, and each reviewer's latest decision counts once per item:
   - one reviewer → `single_reviewed` (never ground truth)
   - two or more distinct reviewers with the same decision and corrected class → `human_verified` (`two_reviewer_agreement`)
   - two or more who disagree → `review_conflict`
   - an adjudicator file (`"role": "adjudicator"`) from someone who did not review that item → `human_verified` (`adjudicated`). An adjudicator who reviewed the item is refused.

   Only `human_verified` items count as verified in reports and releases.
6. Human decisions never overwrite source or candidate files. Corrections create new versions, and released versions are immutable.

## What review is not
- Automated checks (validators, the audit, agreement metrics) are recorded as automated validation, never as review.
- The pipeline must not simulate a reviewer, and nothing creates a decision except an imported reviewer file.
