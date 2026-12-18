# Phase 8A execution — dataset engineering, annotation and quality assurance (18 Dec 2026)

**Status: infrastructure Verified. Release `ssds-0.1.0` is Provisional. Mandatory quality gates are unresolved, so Phase 8A is NOT complete.** Work stopped at the Phase 8B entry gate.

- Branch `phase8a/datasets` (from `51700ce`); commits are listed in EXECUTION_CHECKPOINT.md. Nothing was pushed.
- Code: `POS-System-/datasets/` (Python package `ssds`, 52 tests).
- Data: `hoteldataset/data/`, outside git: 8.4 GB used, 43.5 GB free at the end.
- Venv: `hoteldataset/ml/venv` (Python 3.12, hash-pinned `requirements.lock`).
- The POS runtime, its databases and Electron were not touched.

## 1. Environment (measured)

| Item | Value |
|---|---|
| CPU and RAM | i5-8400H (8 threads), 15 GB RAM |
| GPU | Quadro P2000, 4 GB, sm_61. torch 2.7.1+cu126 has no sm_61 build; its sm_60 kernels run, verified by a matmul and by every inference job. |
| Disk | 233 GB total; budget = 10 GB data cap and a 25 GB free-space reserve |
| Tools | No ffmpeg CLI (OpenCV has FFMPEG), no Blender. Neither was installed: not needed. |
| Credentials | None for Roboflow or Kaggle. A Kaggle token exists but was deliberately not used. No HF token was used for downloads. |

## 2. What was built (instruction § → module)

| § | Capability | Module | State |
|---|---|---|---|
| 4–5 | Architecture, separated data areas, config, budget guard | `config.py`, `storage.py`, DATASET_PIPELINE_ARCHITECTURE.md | Verified |
| 6 | Ontology 1.0.0 (objects, posture, roles, observations, actions, relations, events, operational mapping) | DATASET_ONTOLOGY.json, `ontology.py` | Verified |
| 7–8 | Source discovery, registry and licence/privacy gate | DATASET_SOURCE_REGISTRY.json, DATASET_LICENSE_REGISTRY.json, `licenses.py` | Verified |
| 9 | Resumable checksummed downloads with quotas; safe zip extraction | `download.py`, `archive.py` | Verified, including resume |
| 10 | Raw preservation and lineage (append-only manifests, atomic writes) | `manifest.py` | Verified |
| 11 | Image inspection (decode, EXIF, exposure, blur, pHash/dHash); video frame sampling with scene changes | `media.py` | Images Verified. Video Verified on fixtures only (no real video). |
| 12 | Deduplication: exact, perceptual, semantic (SigLIP) | `dedup.py`, `semantic.py` | Verified |
| 13 | Normalisation and validation with quarantine; originals preserved | `normalize.py`, `coco.py` | Verified |
| 14 | Candidate auto-annotation: RT-DETR, Faster R-CNN, ViTPose, SigLIP scene tags | `annotate.py`, `semantic.py` | Verified (runs complete) |
| 15 | Verification: per-class thresholds, precision/recall/IoU/OKS/ECE, Wilson CIs, disagreement | `verify.py` | Verified as agreement only (see the quality report) |
| 16 | Human review: queue, static review pages, CVAT import, decision import with append-only log | `review.py` | Implemented. Two-reviewer consensus and adjudication (H8A-REV-02) enforced and tested. **0 human reviews.** |
| 17 | Hard negatives and edge cases | `coverage.py` scenarios | Verified (counts) |
| 18 | Synthetic images, tracking sequences and operational data, validated against real contracts | `synthetic_images.py`, `synthetic_video.py`, `synthetic_ops.py`, `tools/validate_commands.cjs` | Verified |
| 19 | Authorised recording import (schema, validation, quarantine) | `recordings.py`, `schemas/recording_session.schema.json` | Verified on fixtures. No recordings exist. |
| 20 | Coverage and balance | `coverage.py` | Verified |
| 21 | Augmentation (training only; raises otherwise) | `augment.py` | Verified (unit tests). Applied at load time; not baked into the release. |
| 22 | Leakage-safe grouped split | `split.py` | Verified |
| 23 | Exports: COCO, YOLO, keypoints, candidates, occupancy, relations, MOT tracking, temporal events, operations, manifests | `export.py` | Verified (audit and loader smoke test) |
| 23 | CVAT/LabelMe/MOT *import* adapters | — | **Planned**: only CVAT COCO export exists |
| 24 | CLI: inspect … run-all, plus `semantic` | `cli.py` | Verified |
| 25–26 | Quality gates and release classification; independent audit | `audit.py` | Verified. Classification: Provisional. |
| 27 | Tests and a bounded loader compatibility smoke test | `tests/`, `tools/loader_smoke.py` | 52 passed; smoke test passed |
| 30 | Integration mapping to POS identifiers and events | ontology `operational_mapping`, PHASE8A_READINESS.md | Verified against source names |
| 31 | Active-learning foundation (prioritised queue, decision import, versioned releases) | `review.py`, `export.py` | Implemented. No loop has been run. |

## 3. Results (all measured)

Details are in DATASET_QUALITY_REPORT.md, DATASET_COVERAGE_REPORT.md, DATASET_SPLIT_REPORT.md and SYNTHETIC_DATA_REPORT.md.

- **Acquisition**
  - COCO 2017 annotations: 252.9 MB, sha256 pinned.
  - 2,425 images (115 val2017 + 2,310 train2017): every relevant image in the commercial-candidate licence pools (licence ids 4, 7, 8).
  - 661.5 MB downloaded with **0 failures**. A rerun resumed from checkpoints.
- **Excluded by licence:** 9,854 non-commercial, 667 NoDerivs and 1,290 ShareAlike relevant images. None were downloaded.
- **Normalisation:** 26,770 source labels in 12 classes; 0 quarantined. Classes without exhaustive COCO coverage are not exported as real classes.
- **Candidate annotation**

| Model | Candidates | Throughput | Peak GPU |
|---|---|---|---|
| RT-DETR | 105,893 | 7.0 img/s | 0.68 GB |
| Faster R-CNN | 64,461 (train) | 2.0 img/s | 1.36 GB |
| ViTPose | 4,979 persons | — | — |
| SigLIP | 5,425 images embedded | — | — |

- **Synthetic:** 3,000 floor images, 40 tracking sequences, and 10,002 operational sessions whose 315,984 commands are **0 invalid** against the real zod contracts.
- **Release `ssds-0.1.0`:** 12,603 files (3.3 GB apparent; images are hardlinked); 0 audit errors; 0 leakage.
  - A rebuild from the same commit is **byte-identical**: `checksums.sha256` sha256 `5125763e8fc7…fbfc22`.
- **Agreement vs COCO source labels** (val2017 evaluation half, 49 images, contaminated): RT-DETR person P 0.92 / R 0.91, but chair R 0.29 and table R 0.39. ECE is 0.145. No gate is evaluable.

## 4. Defects found and fixed in this phase

1. **Data root inside git:** the configured path resolved inside the repository. Fixed to `../../data`.
2. **Budget guard:** not thread-safe and blind to downloads without a Content-Length. Fixed with a lock and per-chunk reservation.
3. **Faster R-CNN at batch 4:** out of memory on 4 GB. Fixed with a per-model batch size, expandable segments and freeing the model between runs.
4. **ViTPose:** a hidden scipy dependency. Pinned.
5. **SigLIP:** hidden sentencepiece and protobuf dependencies. Pinned.
6. **Synthetic operations:** zero-amount payments in all-cancelled sessions. Found only by validating against the real zod contracts; fixed, and the checker now enforces billing if and only if served.
7. **Frame sampler:** dropped real scene changes as perceptual duplicates. Fixed; a regression test was added.
8. **Synthetic renders:** solid blocks and an implausible camera. Fixed with multi-part primitives, amodal boxes and a CCTV-like camera (generator v2).
9. **Release timestamps:** made rebuilds non-reproducible. Now `SOURCE_DATE_EPOCH`, else the commit time.
   - The first `ssds-0.1.0` build, made minutes earlier, had wall-clock timestamps. It had not been consumed, so it was deleted and rebuilt.
   - The current release records `code_commit` `6d83cd1` and `worktree_dirty: false`.
10. **Review page:** source attribution links from third-party metadata were not scheme-checked. They are now http(s) only.
11. **Review promotion:** a single reviewer's decision was marked `human_reviewed` (latest decision wins). It is now `single_reviewed`, and `human_verified` needs two distinct agreeing reviewers or a separate adjudicator.
12. **Model pinning:** the ViTPose and SigLIP revisions resolved `main` at run time. All candidate models are now pinned to the commits actually used, and Faster R-CNN, ViTPose and SigLIP were added to the licence registry; CLIP is recorded as rejected.
13. **Licence registry text:** COCO id 5 (ShareAlike) was described as a commercial candidate, contradicting the code. Corrected to `sharealike_restricted`.

## 5. Honest limitations (blocking completion)

1. **No human review.** Double review and adjudication are enforced in code, but no reviewer has reviewed anything, so the review of the evaluation set is unmet. Precision, recall, IoU, occupancy and temporal gates are not evaluable.
2. **No restaurant-specific or CCTV imagery, and no real video.** SigLIP tags suggest that only 23 real images resemble restaurant dining.
3. **Contamination:** every pretrained model was trained on COCO.
4. **Missing real classes:** plate, tray, booth, counter, food_container, cleaning_equipment.
5. **Owner and legal decisions pending:** the ShareAlike pool, and publicity rights for identifiable people in photos.
6. **Rule-derived real posture, association and occupancy** are unvalidated heuristics.
7. **Electron UI suites** are still blocked by chrome-sandbox (PHASE8A_READINESS §7a). This does not affect Phase 8A.

## 6. Reproduce

See DATASET_REPRODUCIBILITY_GUIDE.md.
- Run `ssds run-all` from `/tmp` with the venv, using `python -I -m ssds.cli`.
- Each step is resumable, and every run is logged to `data/reports/runs.jsonl`.
