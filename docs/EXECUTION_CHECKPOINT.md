# Execution checkpoint (Claude takeover)

Update this file at every checkpoint. Newest state first.

## RESUME HERE — 19 Dec 2026, end of session (Phase 8A.2 IN PROGRESS; stopped by the owner)
Last code/docs commit `6edc999` on `phase8a2/expansion` (clean worktree at build time). Nothing pushed. Nothing is running.
**Do not repeat any of the following. Each is done, verified and committed or on disk:**
1. Post-reboot verification: OI download 8,458/8,458 (sizes + sha256 + decode), tracking_v2 220/220, association image study.
2. tracking_v2 sliver fix: 3 sequences regenerated. OI ingest: 8,458 ok. OI normalize under coverage rule v2 (ontology 1.2.0,
   official hierarchy pinned): 52,815 labels; coverage sanity 0/0.
3. Temporal association study (`reports/association_temporal_study.json`).
4. Dedup (exact) + split pinned to ssds-0.1.1: leakage 0; 5 pin-conflict exclusions.
5. scene2: 10,883 scored (`annotations/candidates/scene_v2.jsonl`, `reports/scene_v2_evaluation.json`).
6. Benchmark: 6 models × 300 dev images (`annotations/candidates/benchmark/*.jsonl`, `reports/annotation_benchmark.json`). Model
   weights are cached in `data/models`.
7. Trial export in a scratch root passed audit (0 errors, governance valid).
8. **`ssds-0.2.0` BUILT** at `data/releases/ssds-0.2.0`:
   - 10,878 real + 3,000 synthetic samples, 32,291 files;
   - sha256 of `checksums.sha256` = `5394f4ca3d473b60f126ec6462577c21039e4140ffd6a0c0bbb5f74eaf60f8d5`;
   - `worktree_dirty=false`, code commit `6edc999`.
   The release is immutable. Never rebuild it under the same name.
9. Docs: `PHASE8A2_EXECUTION.md` (sources, coverage rule v2, splits, studies, scene2, benchmark, errata E1–E12, locked set blocked).

**Next actions (in order, from exactly here):**
1. Run `ssds.cli audit` on `ssds-0.2.0`: expect structurally valid, governance valid, 0 leakage. Record the result.
2. Reproducibility: build into a scratch root (`data/tmp/trial_root` with symlinks, as done this session; release name `ssds-0.2.0`
   inside the scratch root only) and compare `checksums.sha256` with the hash above. Then delete the scratch root.
3. Update `DATASET_RELEASE_MANIFEST.json`, `DATASET_SPLIT_REPORT.md`, `DATASET_COVERAGE_REPORT.md`, `DATASET_QUALITY_REPORT.md`,
   `SYNTHETIC_DATA_REPORT.md`, `PHASE8B_READINESS.md`, `PHASE8A_TASKS/CHECKS.json` (8A.2 entries) and PHASE8A2_EXECUTION §1/§7 with
   the 0.2.0 numbers. Run the full pytest (91 passed last). Commit. Then stop at the Phase 8B gate.
4. Owner decisions pending:
   - (a) locked eval set: 1-known-class federated rule (626 test images) or (b) P0 review to complete coverage;
   - write-protect releases;
   - Phase 8B authorisation.

## Resume note — 19 Dec 2026 (Phase 8A.2 still IN PROGRESS; supersedes the 18 Dec resume note's background-job list)
- Host rebooted between sessions; `/tmp/claude-1000/w/` (incl. `oi_dl.py`) was lost. All three background jobs had finished:
  OI download 8,458/8,458 (re-verified: sizes+sha256 vs checkpoint, set == selection, all decode; host open-images-dataset.s3.amazonaws.com);
  tracking_v2 220/220; association image study written.
- Commits this session: `6201073` (tracking_v2 zero-visibility slivers: 3 sequences regenerated deterministically, old files in
  `data/quarantine/superseded/`), `c328f0d` (CLI: `openimages`, `scene2`, `evalset`, `association`; ingest resume fix — 101 checkpoint
  marks had no record; temporal_study default prefix fix), `9148cb0` (OI coverage enforces "positives boxed").
- Done: OI ingest (8,458 ok) and normalize (52,815 labels; coverage sanity: 0 exhaustive-zero-box, 0 absent-with-box after fix);
  temporal association study (`reports/association_temporal_study.json`; foot-point ~0.57, persistence 6 → false assoc 0.58→0.27).
- **Open issue:** locked eval set rule (≥3 known-coverage classes/image) yields 3 eligible test images (4 before the fix). Do not lower the
  threshold post hoc. Investigating whether multi-member classes (person=5 MIDs) need a descendant-aware coverage rule from the official
  OI hierarchy. If still <300: record as blocked, owner decides (1-known-class federated scoring vs P0 review).
- Benchmark and export wait for the final coverage rule. Errata to add: lost oi_dl.py, tracking_v2 slivers, ingest marks, temporal prefix,
  positives-without-boxes.

## Current state — 18 Dec 2026 (Phase 8A.2 IN PROGRESS on branch `phase8a2/expansion`; not complete)

Recovery: `git -C POS-System- log --oneline -5` on `phase8a2/expansion` (branched from `9618e01`). Data root `hoteldataset/data` (outside git).

Done so far (verified):
- Governance checks (`ssds/governance.py`): every model in a release needs a licence-registry entry with weight licence + pinned revision; COCO pool fields must match code; `requirements.lock` must pin every declared dependency with hashes. Export refuses to build on any problem; audit reports them. Audit of the frozen `ssds-0.1.0` now shows its errata (11 governance errors); 0.1.0 is unchanged.
- `ssds-0.1.1` built (governance patch: same samples/labels/splits; only build timestamps differ in label files; adds requirements.lock, pyproject.toml, release_info.json). Audit: structurally valid, governance valid. Known erratum: its `processing_config.json` snapshot carries the config default `release.version = "ssds-0.1.0"`; `release_info.json` (authoritative) says `ssds-0.1.1`. Fixed for future builds (export stamps the built version; `--relationship` is per build and required when earlier releases exist).
- Clean isolated env (`ml/cleanenv-check`, `uv pip sync --require-hashes`): tests pass, imports OK.
- Model caches confined to `data/models` (cache_guard); SigLIP moved in, duplicate ViTPose removed after hash match.
- LVIS v1 (annotations CC BY 4.0, images = COCO): overlay of plate/tray/cleaning labels onto held COCO images with per-image federated coverage (`ssds/lvis.py`): 2,416 images; plate exhaustive on 230, tray on 76; 808 plate and 144 tray boxes. COCO labels untouched.
- Metrics module (`ssds/metrics.py`) with hand-derived tests (AP, IoU≥0.75 on TP pairs only, IDF1, HOTA, temporal P/R/boundary, counts, Wilson CIs).
- Source registry: LVIS, MOT17 (rejected NC-SA), CrowdHuman (rejected NC), Objects365 (unclear); Roboflow 403 + credential requirement; MOMA/AVA/Kaggle evidence; HF Hub search results archived.

Finding (bug, fixed): Open Images human-verification `Confidence` appears as `1`, `1.0`, `0`, `0.0`; the first selection code compared to `"1"` only, so `1.0` positives were counted as negatives. The first val+test selection (1,920 relevant, 6 restaurant-scene) is invalid and was moved to `data/manifests/superseded/`; its numbers must not be used. Regression tests added.

In progress: Open Images train metadata filter stream (labels done: full file sha256 0237e1e4…, 58.8M rows, 4.88M kept; images + boxes streaming).

Next actions: finish the train stream; re-run selection (val+test+train); bounded image download (15 GB reserve); ingest/normalize with per-image coverage + coverage sanity numbers; decide per-image-coverage export layout (COCO with neg/not_exhaustive ids; YOLO only where exhaustive); scene filtering v2; model benchmark; spatial study; synthetic/temporal expansion; ops scenarios; review restructuring + UI; `ssds-0.2.0`; reports; stop at the 8B gate.

## Earlier state — 18 Dec 2026 (Phase 8A executed; release provisional; stopped at the Phase 8B entry gate)
- Branch `phase8a/datasets` (from `51700ce`). The release was built from `6d83cd1` with a clean worktree; the docs commit follows it (see `git log`). Nothing was pushed.
- Code is in `datasets/` (package `ssds`; `pytest` gives 52 passed). The venv is `hoteldataset/ml/venv` and data is in `hoteldataset/data` (8.4 GB; 43.5 GB disk free).
- Release `hoteldataset/data/releases/ssds-0.1.0`:
  - audit: 0 errors; 0 leakage
  - reproducible: `checksums.sha256` sha256 `5125763e…fbfc22`
  - classification: Provisional
- Docs: PHASE8A_EXECUTION/TASKS/CHECKS, DATASET_* reports, SYNTHETIC_DATA_REPORT, DATASET_RELEASE_MANIFEST.json, PHASE8B_READINESS.
- Resume: run from `/tmp` with `hoteldataset/ml/venv/bin/python -I -m ssds.cli <cmd>`. Every step is checkpointed, and `run-all --dry-run` lists the plan.
- **Next actions**: none autonomous.
  1. Owner: provide reviewers, or authorise review of the 49-image evaluation set and the queue (`data/reports/review`, CVAT import).
  2. Owner/legal: decide on the ShareAlike pool and on publicity rights.
  3. Owner: authorise Phase 9 recordings, Roboflow credentials or Open Images acquisition.
  4. Owner: authorise Phase 8B. Two-reviewer enforcement (H8A-REV-02) is now implemented.
  5. Unchanged: the Electron chrome-sandbox fix (PHASE8A_READINESS §7a).

## Earlier state — 18 Dec 2026 (Phases 5–7 final verification and hardening; stopped at the Phase 8A entry gate)
- Branch `phase7/verification` (from `e98f1dc`). Commits: `f54167d` (docs into git), `3a9c586` (evidence paths), `badfeaf` (hardening, schema v8), `548f43e` (per-credential export budget), `263634e` (docs checkpoint), `8acc9f7` (review fix: reference operations never spend the channel write budget; `guest.retention` owner-only), then the final documentation checkpoint. The last source commit is `8acc9f7`. Worktree is clean after the checkpoint.
- Documentation now lives in `POS-System-/docs/`; instructions are in `docs/workspace/`. Root files are pointers, the originals are in `hoteldataset/archive/`, and screenshots go to `hoteldataset/evidence/`.
- Final regression: all non-Electron suites exit 0, and `test:restaurant` passed 3 of 3. The Electron suites (restaurant-ui, desktop-api, ui, package, package-api) exit 1 on the chrome-sandbox FATAL. See PHASE5_7_VERIFICATION.md and PHASE5_7_CHECKS.json.
- **Next actions**: none autonomous.
  1. Owner: apply one option from PHASE8A_READINESS §7a, then rerun the Electron suites and produce the Phase 5–7 screenshots and axe evidence.
  2. Owner: decide guest-data retention periods.
  3. Phase 8A needs a new instruction.

## Earlier state — 17 Dec 2026 (Phase 7 gate; stopped at the Phase 8A entry gate)
- Branch `phase7/reservations`, last verified commit `e98f1dc` (branched from `e6eedb5`). Worktree clean.
- Final regression after the last source edit: typecheck, build, `npm test`, tenants, api, evolution and boundaries all exit 0. `restaurant` passed 3 of 3 runs, each with 7 PASS lines including all 50 reservation scenarios. `restaurant-ui` exits 1 on the chrome-sandbox host blocker. See PHASE7_CHECKS.json.
- Docs: PHASE7_EXECUTION.md, PHASE7_TASKS.json (with the scenario-to-test map), BOOKING_CONCURRENCY_INVARIANTS.md, WAITLIST_ENGINE.md, PHASE8A_READINESS.md.
- **Next actions**: none autonomous. Phase 8A needs a new owner instruction. The owner root fix for Electron chrome-sandbox would unblock the UI suites (restaurant-ui, desktop-api, ui, package) and the Phase 5–7 accessibility and screenshot evidence.

## Earlier state — 17 Dec 2026 (Phase 6 gate)
- Branch `phase6/digital-twin`, last verified commit `017b44a`. Phase 6 gate passed for backend and API (see PHASE6_EXECUTION.md). Twin UI is Implemented but not Verified, because Electron is still blocked.
- Phase 5 branch `phase5/restaurant-pos` ends at `424279b`.
- Next: Phase 7 on branch `phase7/reservations`, branched from `017b44a`. Read RESERVATION_ALLOCATION.md first.

## Earlier state — 17 Dec 2026 (Phase 5 gate)
- Branch `phase5/restaurant-pos`, last verified commit `e4d911c`. Worktree clean.
- Phase 5 backend and integrity gate: passed (see PHASE5_EXECUTION.md). Electron UI runtime: **blocked** (chrome-sandbox/AppArmor; owner root action needed).
- Next: start Phase 6 on branch `phase6/digital-twin`, branched from `e4d911c`.

## Earlier state — 17 Dec 2026 (takeover)
- Repo `POS-System-`, branch `phase5/restaurant-pos`. Phase 4 base `ac31ce2`. Inherited Codex Phase 5 work preserved unmodified as WIP commit `988b5b9`.
- Current phase: **Phase 5 (restaurant POS) recovery**, subphase backend verification → frontend.

## Takeover findings
- No `npm run test:restaurant` process, orphan cluster, or `/tmp/sspg-*` directory remained. Evidence of the reported 2-hour run was unavailable. **The hang was not reproduced**: bounded runs ended in ~7 s.
- Deterministic defect found (separate from the hang): the first restaurant cash payment failed with HTTP 503. Underlying error `42501 permission denied for table sales`, because `REST_PAYMENT` updates `sales.changeamount` and the runtime role only had `UPDATE(paidamount,paymentstatus,isvoided)`. Fixed with a column-level `GRANT UPDATE(changeamount)` in `restaurant-grants.sql`.
- Bounding added to `tests/restaurant.cjs`: 15 s `AbortSignal.timeout` on every fetch, `STEP` progress lines and a ledger reconciliation assertion (no overpaid Pending sale, Completed sales balanced, payments equal paid-minus-change, no line billed twice).
- Logged finding: the API error filter maps any error carrying a `.code` (including 42501 privilege errors) to 503 "retry". That hides permanent defects as transient.

## Phase 5 status
- Backend (schema v5, 22 `rest_*` tables with RLS, catalogue/modifiers/recipes/stock lifecycle, sessions/tables/cleaning, orders/kitchen/delivery, split bills/cash payments, report): `test:restaurant` passed 3 of 3 consecutive runs after the fix.
- Frontend: only `src/features/restaurant/shared.tsx` exists. **Restaurant screens are not started.**

## Next actions
1. Check the Phase 1–4 regression results (typecheck, npm test, tenants, api, evolution, boundaries).
2. Commit the Phase 5 backend fix checkpoint.
3. Gap analysis against handover §22–33 (missing: separate menu price history table? kitchen station routing errors, waiter-specific UI, etc.), then build the Electron restaurant screens.

### P8A.2 resume note (2026-12-18, usage limit reached)
- HEAD on `phase8a2/expansion`: commits through 3e694df plus this checkpoint commit (benchmark config/CLI, recording plan, association oracle upper bound).
- Background jobs left running, all bounded by timeouts and resumable from checkpoints:
  - Open Images image download (`/tmp/claude-1000/w/oi_dl.py`, 3300 s cap). Rerun the script to resume; about 1.2k of 8,458 images were done.
  - tracking_v2 generation (110 of 220 sequences done). Rerun `ssds.cli synthetic --splits tracking_v2` to resume.
  - Association image study rerun with the oracle upper bound.
- Finding: the CVDF mirror files do NOT match the official OriginalMD5 (1 of 274). The images are re-encoded at 1024 px, so record them as "mirror derivative" and dedup by perceptual hash.
- Next actions:
  1. Finish the download, then run `openimages.ingest` and `normalize`. Check coverage sanity: count (image, class) pairs that are exhaustive but have 0 boxes, and look at the person coverage distribution.
  2. Run scene2 and its evaluation, then `evalset.build_locked`, then `ssds.cli benchmark` (dev split only).
  3. Run `association.temporal_study`.
  4. Extend export for Open Images, LVIS, v2 tracking and ops_v2, then build `ssds-0.2.0 --relationship`.
  5. Write all §24 reports and the errata (events.parquet columns, 0.1.1 config version, Confidence bug, stale cache, traversal fix, hardlink risk).
  6. Run the full test suite, then stop at the 8B gate.
  7. Ask the owner about write-protecting the releases.
- Association image study result (3,000 synthetic images, 28,353 persons; synthetic, not field accuracy). Accuracy with 95 % confidence interval:
  - mask_contact: 0.891 (0.887–0.894)
  - mask_contact + posture oracle: 0.962 (0.960–0.964). This upper bound uses true posture and cannot be achieved by a real system.
  - Conclusion: posture plus temporal persistence is needed to approach the ≥ 98 % occupancy gate.
