# Dataset coverage report — `ssds-0.1.0` (18 Dec 2026)

The source is `data/reports/coverage.json` (`ssds balance`), plus `scenarios.json` for the sample lists. Imbalance and gaps are stated as found.

## 1. Initial targets vs actual

| Target | Actual / target | Note |
|---|---|---|
| General detection images (real) | 2,425 / 20,000 | COCO 2017, commercial-candidate licences only. Non-commercial (9,459 relevant train images), ShareAlike (1,245) and NoDerivs (637) pools were excluded. |
| Restaurant-specific images | **0 / 10,000** | Roboflow needs credentials, recordings need Phase 9 authorisation, and other candidates have unclear licences |
| Posture samples (decided by rule on source keypoints) | 947 / 5,000 | 481 seated, 466 standing, 4,457 unknown (abstained) |
| Table occupancy samples (real, rule) | 2,902 / 5,000 | `heuristic_candidate`, unreviewed |
| Service action clips | **0 / 2,000** | No video acquired |
| Tracking sequences, real | **0 / 100** | No video acquired |
| Tracking sequences, synthetic | 40 / 40 | Exact; integration only |
| Spatial relationship annotations (real) | 2,366 / 10,000 | Rule-derived person→table |
| Hard negatives | 2,096 / 2,000 | 864 real tables with tableware and zero person labels (source-labelled negatives, not verified: the COCO protocol labels every person instance, but misses happen) + 1,232 synthetic empty tables with tableware |
| Difficult scene samples | 349 / 2,000 | 73 low-light, 26 backlit, 3 blurred (image-statistic tags) + 247 crowded; may overlap |
| Synthetic restaurant images | 3,000 / 3,000 | |
| Synthetic operational sessions | 10,002 / 10,000 | |
| Authorised real video hours | **0 / 10** | |

## 2. Class distribution (labels)

| Class | Real (source) | Synthetic (exact) |
|---|---|---|
| person | 5,476 | 28,353 |
| chair | 3,859 | 61,410 |
| food_item | 3,868 | — |
| dining_table | 2,908 | 20,424 |
| cutlery | 2,516 | — |
| cup | 2,456 | 5,258 |
| bottle | 1,870 | — |
| bowl | 1,374 | 5,408 |
| glass | 1,213 | 5,607 |
| kitchen_equipment | 551 | — |
| sofa | 402 | — |
| bench | 277 | 655 |
| booth | **0** | 6,302 |
| plate | **0** | 5,463 |
| tray, counter, food_container, cleaning_equipment | **0** | **0** |

Real classes are exported only where COCO coverage is exhaustive. Classes missing from real data: plate, tray, booth, counter, food_container, cleaning_equipment. The synthetic chair count is 11× the synthetic person count, because furniture dominates empty seats.

## 3. Other distributions

| Dimension | Distribution |
|---|---|
| Real object size | small 6,561 · medium 9,991 · large 10,218 |
| Synthetic object size | small 37,317 · medium 83,345 · large 18,218 |
| Synthetic occlusion (visible fraction) | none 66,537 · partial 48,900 · heavy 23,443 |
| Viewpoint | real: not annotated (COCO is mostly eye-level consumer photos; **no CCTV viewpoints**) · synthetic: oblique 1,960, overhead 1,040 |
| Lighting | real: low-light tag 73, other 2,352 · synthetic: low 865, normal 2,135 |
| Real occupancy (rule) | empty 808 · partially_observed 1,084 · unknown 842 · occupied 168 |
| Synthetic occupancy (exact) | occupied 10,851 · empty 6,662 · partially_observed 2,570 · obstructed 341 |
| Synthetic roles | customer 25,496 · staff 1,408 · unknown 1,449 |
| Synthetic table kinds | rectangle 6,566 · square 6,443 · round 4,302 · booth 3,113 |
| Real scene (SigLIP candidate) | home_dining 822 · other_indoor 531 · other_outdoor 342 · kitchen 325 · outdoor_dining 192 · cafe 138 · bar 52 · restaurant_dining 23 |
| Selection rule | dining_table 2,120 · seated person + seating + dining objects 305 |

## 4. Scenarios

| Scenario | Count | Provenance |
|---|---|---|
| Real tables with no person labels | 1,070 | source |
| Real tables with tableware and no persons | 864 | source |
| Real standing person associated with a table | 107 | rule |
| Real crowded (≥ 10 persons or crowd region) | 247 | source |
| Real booth or sofa seating | 427 | source |
| Real outdoor dining | 192 | SigLIP candidate |
| Synthetic empty table with tableware | 1,232 | exact |
| Synthetic obstructed table | 314 | exact |
| Synthetic heavily occluded person (< 40% visible) | 980 | exact |
| Synthetic overhead view | 1,040 | exact |
| Synthetic booth tables | 1,978 | exact |

**Not covered:**
- mirrors or reflections
- posters containing people
- mannequins
- real camera obstruction
- staff cleaning occupied areas
- real combined tables
- children: no age labels by policy, so they cannot be counted separately

## 5. Acquisition queue (priority order)

1. **Authorised venue recordings** (Phase 9 authorisation). Needed for every restaurant-specific target and for real CCTV viewpoints.
2. **Open Images V7** subsets for Plate, Tray, Countertop and Kitchen utensils, after per-image licence verification.
3. **Roboflow restaurant projects**, if credentials and an acceptable licence are supplied.
4. **Owner decision on the CC BY-SA pool:** 1,245 relevant train images, 45 val images.
