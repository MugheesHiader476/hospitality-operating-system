# Phase 8A.2 execution: dataset expansion

Status: **in progress** on branch `phase8a2/expansion` (from `9618e01`). Nothing is pushed. Work stops at the Phase 8B entry gate.
All accuracy figures below come from public photo datasets or synthetic data. None is field accuracy, CCTV accuracy, or evidence for the
Phase 8B gates.

## 1. Sources added

| Source | Use | Count | Licence | Notes |
|---|---|---|---|---|
| Open Images V7 | real images + human boxes | 8,458 images (train 6,128 / validation 312 / test 2,018) | images CC BY 2.0, annotations CC BY 4.0 | from `open-images-dataset.s3.amazonaws.com`; per-file sha256 in `downloads.jsonl`; metadata pinned in `config/default.toml` |
| OI 600-class hierarchy | coverage rule v2 | 1 file, 86,291 B | CC BY 4.0 | `2018_04/bbox_labels_600_hierarchy.json`, sha256 `a28f06e8…` pinned |
| LVIS v1 | plate/tray/cleaning overlay on held COCO images | 2,416 images, 952 boxes | CC BY 4.0 | federated per-image coverage |
| Synthetic tracking v2 | per-frame table truth, scenarios | 220 sequences, 10,560 frames | project-owned | 0 validation errors after the §5 fix |
| Synthetic operations v2 | split bills, delays, congestion, … | 4,000 sessions, 183,065 events | project-owned | 0 invariant violations against the real contracts |

Normalization: 52,815 Open Images labels (1,578 hierarchical duplicates merged). Ingest: 8,458 ok, 0 quarantined.

## 2. Open Images coverage (ontology 1.2.0, rule v2)

Open Images verifies only a few classes per image, so coverage is per image and per class (`exhaustive` / `absent` / `unknown`),
never a blanket negative. The rule is in `ssds.openimages.class_coverage` and in the ontology's `_coverage` text. It rests on the
official documentation (factsfigures_v7.html, evaluation.html):
- every instance of a verified-positive label is boxed;
- ground truth carries leaf-most labels only;
- unannotated classes are excluded from evaluation.

A positive top label settles a canonical class only if its whole hierarchy subtree is mapped to that class and a box exists there.
Downward negative propagation is not assumed.

Coverage sanity (`reports/openimages_coverage_sanity.json`): 0 exhaustive pairs without boxes, 0 absent pairs with boxes.
- Person coverage is exhaustive on 4,588 of 8,458 images.
- dining_table, food_item, kitchen_equipment and sofa are never exhaustive in Open Images. Their positive top labels (Table, Food,
  Kitchen appliance, Couch) have subtrees containing unmapped labels, so a hamburger boxed as "Hamburger" would be dropped.

## 3. Splits and leakage

- **Duplicate search:** exact all-pairs at any pool size. The old path above 6,000 samples was approximate. On the 0.1.x pool the
  new search reproduces the stored groups byte-for-byte.
- **Duplicate groups:** 13,883 samples in 13,862 groups. 21 near-duplicate pairs, of which 15 are COCO–Open Images pairs (the same
  Flickr photos; one spot-checked visually).
- **Pins:**
  - All 5,425 samples of `ssds-0.1.1` keep their split; a hard error fires if any would move.
  - Open Images validation goes to val (the development pool) and Open Images test goes to test.
  - 5 Open Images images were excluded because they duplicate COCO images already in a different split (4 test images that are
    COCO-train photos, 1 validation image that is a COCO-test photo).
- **Leakage gate:** 0 groups, 0 near pairs and 0 identical byte files cross splits.
- **Contamination caveat:** COCO-pretrained detectors (RT-DETR, Faster R-CNN) may have trained on Open Images photos that are also
  in COCO train2017. Only overlaps with the project's 2.4k COCO subset were found; overlap with the full 118k train2017 was not
  measured.

## 4. Studies (synthetic; not field accuracy)

- **Association, single images** (3,000 images, 28,353 persons): mask_contact accuracy 0.891 (0.887–0.894). Adding a posture
  oracle gives 0.962 (0.960–0.964). The oracle uses true posture, so it is an upper bound a real system cannot reach.
- **Association, temporal** (220 v2 sequences, 104,976 person-frames, 2 fps): per-frame foot-point accuracy 0.565.
  - Requiring the same table for k consecutive frames cuts false associations of non-seated persons: 0.58 (k=1), 0.34 (k=4),
    0.27 (k=6). Accuracy stays at 0.57–0.59.
  - Persistence removes transient walk-past associations but cannot fix the foot-point geometry for seated guests.
  - Posture plus persistence, measured on real footage, is needed before the ≥ 98 % occupancy gate can be assessed.

- **Scene filtering v2** (SigLIP base, registry-pinned revision `7fd15f06…`, prompt ensembling, abstains as `unknown`; 10,883 real
  images, 704 s on GPU). Agreement with Open Images human scene labels (`reports/scene_v2_evaluation.json`, 1,505 images):
  - Restaurant-specific prediction vs human: precision 0.985 (0.966–0.994), recall 0.230 (0.209–0.252).
  - Precision is weakly supported: only 47 human-negative images exist.
  - Low recall comes mostly from abstention. Of 721 human "restaurant" positives, 558 were predicted `unknown`.
  - The scene output stays an `ai_candidate` and is never a label or filter decision.

- **Detector benchmark** (`reports/annotation_benchmark.json`):
  - Setup: 300 Open Images *validation* images, the development pool only; test-split images are refused in code. Six pinned,
    licence-registered models, score threshold 0.05, GPU. Each class is scored only on images where its coverage is exhaustive or
    absent. 200-sample bootstrap CIs.

  | Model | person AP50 (95 % CI), 99 images, 344 boxes | person AP75 | glass AP50 (23 boxes) | bottle AP50 (49 boxes) | ms/image |
  |---|---|---|---|---|---|
  | fasterrcnn_v2 | 0.593 (0.491–0.699) | 0.367 | 0.438 | 0.450 | 503 |
  | rtdetr_r50 | 0.584 (0.470–0.678) | 0.388 | 0.570 | 0.538 | 169 |
  | rtdetr_r101 | 0.577 (0.470–0.681) | 0.379 | 0.586 | 0.588 | 247 |
  | rtdetr_r18 | 0.528 (0.429–0.637) | 0.354 | 0.465 | 0.544 | 97 |
  | owlv2 | 0.470 (0.372–0.561) | 0.271 | 0.530 | 0.502 | 1,699 |
  | gdino_tiny | 0.351 (0.257–0.455) | 0.249 | 0.267 | 0.210 | 1,306 |

  - The COCO-trained detectors are not statistically separable on person. RT-DETR r50 gives the same accuracy band at about a third
    of Faster R-CNN's latency.
  - The open-vocabulary models are slower and not better here. OWLv2's scores never reach 0.5, so its operating point at 0.5 is
    empty.
  - dining_table, bench, sofa, tray, cutlery and food_item have 0 scorable development images under coverage rule v2. Chair, plate,
    bowl and cup have 2–7 images, which is too few to interpret.
  - Results reflect agreement with source labels on public photos, possibly with COCO-train contamination (§3). They are not CCTV or
    field accuracy.

## 5. Errata and defects found during 8A.2

| # | Defect | Effect | Fix |
|---|---|---|---|
| E1 | OI `Confidence` parsed only as `"1"` (also `1.0`) | first OI selection invalid | parser + tests; selection moved to `manifests/superseded` |
| E2 | `ssds-0.1.1` `processing_config.json` carries `release.version = ssds-0.1.0` | metadata only; `release_info.json` is authoritative | export stamps the built version |
| E3 | parquet writers dropped keys absent from the first row | v1 `events.parquet` lacked session/line/table columns | writer fix + test |
| E4 | `stream_filter` cache not keyed by the filter | stale filtered metadata possible | cache keyed by filter fingerprint |
| E5 | review app path whitelist checked after normalisation | path traversal | checked on the raw path + test |
| E6 | hardlinked releases could be mutated by in-place writers | release integrity | atomic writers (new inode) |
| E7 | tracking_v2: few-pixel slivers whose visible fraction rounds to 0.0 were written to ground truth | 3 of 220 sequences, 1 row each | `person_annotatable`; 3 sequences regenerated deterministically (images byte-identical); originals in `quarantine/superseded/` |
| E8 | OI ingest marked its checkpoint before writing records | an interrupted run left 101 marks without records | records are the source of truth; marks after the flush; test |
| E9 | `association.temporal_study` default prefix `seq_` matched no v2 sequence | study would report on 0 sequences | prefix `seq2_` + hard error on 0 |
| E10 | OI coverage v1 marked verified positives without boxes as exhaustive (2,426 pairs, mostly Bottle), and let open subtrees (Food→Hamburger) count | false negatives in training/eval | rule v2 (§2), ontology 1.2.0 |
| E11 | dedup above 6,000 samples used approximate pHash bands | pairs with distance 4–6 could be missed as the pool grew | exact vectorised search |
| E12 | the OI download wrapper `oi_dl.py` lived in `/tmp` and was lost in a host reboot | script not reproducible as run; per-file provenance intact (same record and checkpoint format as `openimages.acquire_images`) | download, ingest, normalize, scene2, evalset and association are now CLI commands |

## 6. Locked evaluation set: blocked by source coverage

`evalset.build_locked` requires at least 3 classes with known coverage (exhaustive or absent) per image and at least 300 images from
the Open Images test split. Under rule v2 only **6** test images qualify; under rule v1 only 4 qualified. Known-coverage classes per
test image:

| Classes with known coverage | 0 | 1 | 2 | 3 | 4 | 5+ |
|---|---|---|---|---|---|---|
| Test images | 1,392 | 539 | 81 | 4 | 1 | 1 |

The threshold was not lowered after seeing this count. Owner options:
- (a) Accept a 1-known-class rule with federated, per-class scoring (LVIS-style). 626 test images would qualify; the scorer already
  ignores unknown classes.
- (b) Complete the coverage of a test-split subset through P0 double review and adjudication.

Until then, the 49-image COCO set remains diagnostic only and no locked set exists.

## 7. Remaining

See `EXECUTION_CHECKPOINT.md` → Next actions.
