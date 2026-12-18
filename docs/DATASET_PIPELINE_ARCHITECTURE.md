# Dataset pipeline architecture (Phase 8A)

The `ssds` package in `POS-System-/datasets/` is a standalone Python pipeline. It does not import the POS runtime and never connects to a POS database. Code, configuration, schemas, registries, tests and documentation live in git. Data, model weights and the Python environment live outside git.

| Location | Content | In git |
|---|---|---|
| `POS-System-/datasets/ssds/` | Pipeline modules (below) | yes |
| `POS-System-/datasets/config/default.toml` | Paths, storage budget, concurrency, source pins, thresholds, split ratios, release version | yes |
| `POS-System-/datasets/requirements.lock` | Hash-pinned dependency lock (757 hashes), Python 3.12, torch cu126 | yes |
| `POS-System-/datasets/schemas/` | `recording_session.schema.json` for future authorised recordings | yes |
| `POS-System-/datasets/registry/license-evidence/` | Fetched licence pages + `SHA256SUMS` | yes |
| `POS-System-/datasets/tests/` | pytest suite | yes |
| `POS-System-/datasets/tools/` | `validate_commands.cjs` (real zod contracts), `loader_smoke.py` | yes |
| `POS-System-/docs/DATASET_*.json` | Ontology, source registry, licence registry, release manifest | yes |
| `hoteldataset/data/` | All data (layout below) | **no** |
| `hoteldataset/ml/venv/` | Isolated Python 3.12 environment (~5 GB with CUDA wheels) | **no** |

## Data layout (`hoteldataset/data/`)

`raw/` (immutable originals: COCO annotations and images) · `staging/` (download archives, `.part` files) · `processed/samples.jsonl` (ingest records) · `annotations/normalized/` (canonical source labels) · `annotations/candidates/` (AI and heuristic candidates) · `annotations/review_pending/` (queue, CVAT import) · `annotations/verified/` (human decisions only: `review_log.jsonl`, `labels.jsonl`) · `synthetic/images/`, `synthetic/ops/` · `quarantine/` (rejected annotations, recordings awaiting review) · `evaluation/` (reserved) · `releases/<version>/` (immutable) · `reports/` · `manifests/` (downloads, selections, duplicate groups, split) · `models/` (HF and torch caches) · `checkpoints/` (per-job completion markers).

## Modules and stage order

| Stage (CLI) | Module | What it does | Gate |
|---|---|---|---|
| `inspect` | cli | OS, Python, disk, GPU, CUDA arch list, torch/OpenCV, ffmpeg/blender presence | — |
| `discover` | cli, licenses | Lists every investigated source with its classification and status, from `DATASET_SOURCE_REGISTRY.json`. Nothing is scraped. | — |
| `verify-sources` | cli | Required registry fields; local licence evidence present and checksum-matching | Fails the run on any problem |
| `download` | coco, download, archive, storage | Pinned-checksum archive; member-only safe extraction; streaming (ijson) selection by licence pool and dining relevance; bounded-concurrency resumable image fetch | `guard_acquisition` refuses unapproved sources; licence table must equal the verified table |
| `ingest` | normalize, media | Full decode, dimensions vs annotation, EXIF orientation, blur/exposure tags, pHash/dHash, sha256, lineage | Undecodable / mismatched / rotated → quarantined |
| `process` | cli | Media-quality summary (tags never discard) | — |
| `normalize` | normalize, ontology | Source → canonical classes; bbox/polygon/RLE/keypoint validation; warnings kept unmodified; errors quarantined | No silent repair |
| `synthetic` | synthetic_images, synthetic_video, synthetic_ops | Procedural renders with exact labels; MOT tracking sequences with temporal events; discrete-event operations | Ops invariant checker; zod validation via `tools/validate_commands.cjs` |
| `semantic` | semantic | SigLIP-B (Apache-2.0) zero-shot scene tags (`ai_candidate`) and image embeddings | — |
| `deduplicate` | dedup, semantic | Exact sha256 + pHash∧dHash near-duplicates + SigLIP cosine ≥ 0.985 (pairs ≥ 0.95 reported), union-find across sources | — |
| `annotate` | annotate | RT-DETR, Faster R-CNN v2, ViTPose; pinned revisions; per-object score; resumable | — |
| `verify` | verify | Class thresholds on the calibration half; agreement on the evaluation half with Wilson CIs; ECE; OKS; detector disagreement | — |
| `relations` | relations | Posture, person–table association, occupancy (from source labels and from candidates) | — |
| `review` | review | Prioritised queue, local HTML tool, CVAT COCO export; `--out file` imports a reviewer's decisions | Import rejects invalid files atomically |
| `balance` | coverage | Distributions and target gaps, acquisition/annotation queues | — |
| `split` | split | Grouped, seeded, val2017-pinned assignment | Leakage gate (groups, near pairs, identical bytes) |
| `export` | export | Per-origin COCO/YOLO, keypoints, candidates, occupancy, relations, MOT tracking + temporal events, operations, manifests, checksums; reproducible timestamps | Per-sample licence gate; immutable versions |
| `audit` | audit | Re-derives structural validity from the release files | Fails on any error |
| `release` | cli | split → export → audit | All of the above |
| `report` | report | Consolidated machine-readable numbers; local-only preview contact sheets (never published) | — |
| `run-all` | cli | All stages in order; resumable; stops at the first failed gate; `--dry-run` prints the plan | Never bypasses gates |

Every command prints one JSON result line and appends it to `reports/runs.jsonl`.

## Execution controls

- **Budget.** A hard cap of 10 GB under `data/` plus a 25 GB minimum free-disk reserve, checked before every reservation. Reservation is thread-safe, and space is reserved per chunk when Content-Length is unknown.
- **Downloads.** At most 8 concurrent workers, a 30 s timeout, and 3 retries. 401/403/404/410 are never retried. Per-file and per-source byte caps apply. Allowed schemes are http and https only.
- **Archives.** Path traversal, absolute paths, drive letters, NUL bytes, symlinks, compression ratios above 200 and oversized totals are all refused. CRC is checked before anything is written.
- **Memory.** Large JSON is stream-parsed. The train2017 selection ran under `systemd-run --user --scope -p MemoryMax=3G -p MemorySwapMax=0`.
- **Resumability.** `checkpoints/*.jsonl` completion markers are written per image, per model and per sample. Manifests are written atomically (temp file plus rename). Derived artefacts are rebuilt deterministically.
- **Isolation.** Run as `venv/bin/python -I -m ssds.cli ...` with the working directory outside `data/`, so nothing downloaded can be imported.

## Integration with the operating system

The ontology's `operational_mapping` names real tables, columns and outbox event kinds; each name was grepped in `pos-app/packages`. Synthetic layouts use the `layoutDocument` element fields (centimetres, centre and rotation). Synthetic operations use the real `REST_*` command names and the 68 real event kinds, and every command body is validated by the compiled zod `restaurantRoutes`. No pipeline component writes to the POS. Future camera observations remain evidence (PHASE8A_READINESS.md §2) and cannot create sessions, orders, payments or bookings.
