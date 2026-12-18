# Dataset split report — `ssds-0.1.0` (18 Dec 2026)

## Method (`ssds/split.py`)

- **Unit:** the duplicate group, not the image.
  - Groups are the union-find of exact sha256 matches, near-duplicates (pHash ≤ 6 and dHash ≤ 8) and SigLIP cosine ≥ 0.985 (none at this threshold).
  - Synthetic tracking sequences are split as whole sequences.
- **COCO val2017 is pinned.** Its evaluation half goes to **test** and its calibration half to **val**. Threshold calibration therefore never sees test images. These halves are the same ones used in DATASET_QUALITY_REPORT.md.
- **Everything else:** seeded hash of the group id (seed 8), targeting 70 / 15 / 15.
- **Synthetic images** are split independently and exported under separate `synthetic/` paths. They are never mixed into real val or test.
- **Grouping limits:** COCO has no venue, camera or time-window metadata, so grouping cannot go beyond content similarity. Images from the same Flickr photographer or event may still cross splits; this is a known limitation. Venue/camera/day grouping is implemented in the recordings manifest schema, for future authorised footage.

## Result

| Partition | Train | Val | Test | Total |
|---|---|---|---|---|
| Real images (COCO) | 1,627 | 396 | 402 | 2,425 |
| Real source labels | 18,294 | 4,332 | 4,144 | 26,770 |
| Real keypoint persons | 3,813 | 843 | 820 | 5,476 |
| Synthetic images | 2,080 | 468 | 452 | 3,000 |
| Synthetic labels | 96,441 | 21,453 | 20,986 | 138,880 |
| Synthetic tracking sequences | 29 | 5 | 6 | 40 |

- **Real split ratio:** 67.1 / 16.3 / 16.6. Pinning val2017 adds 66 images to val and 49 to test.
- **Class presence:** every real class appears in all three splits. The smallest is bench, with 34 in val and 50 in test.

## Leakage audit (re-derived from release files)

| Check | Result |
|---|---|
| Duplicate groups crossing splits | 0 |
| Near-duplicate pairs crossing splits | 0 |
| Identical bytes crossing splits | 0 |
| Exact duplicates excluded | 0 |

**Contamination warning:** test is clean of *our* training data, but **not** of the pretrained models' data. All three pretrained models trained on COCO train2017, which is also the source of our train and val images, and they were tuned on val2017. Any 8B model initialised from COCO weights will look optimistic on this test split. Venue performance needs a venue-held-out test set (PHASE8B_READINESS.md).
