# Dataset reproducibility guide

## Environment

The ML environment is kept separate from the POS runtime. Node and Electron are untouched.

```bash
cd hoteldataset
uv venv --python 3.12 ml/venv
uv pip install --python ml/venv/bin/python -r POS-System-/datasets/requirements.lock \
    --extra-index-url https://download.pytorch.org/whl/cu126 --index-strategy unsafe-best-match
uv pip install --python ml/venv/bin/python --no-deps -e POS-System-/datasets
```

`requirements.lock` was generated with `uv pip compile --generate-hashes`. It pins every transitive package (757 hashes), including torch 2.7.1+cu126 and torchvision 0.22.1+cu126.

Hardware notes:
- CUDA 12.6 wheels list `sm_50/60/70/75/80/86/90`. The Quadro P2000 is `sm_61` and runs the `sm_60` kernels, measured on 2026-12-18.
- Use fp32; Pascal gains nothing from fp16.
- Without a GPU the pipeline falls back to CPU automatically.

## Run

Always run with `-I` and a working directory outside `data/`:

```bash
cd /tmp
PY="$HOME/hoteldataset/ml/venv/bin/python -I -m ssds.cli"
$PY inspect
$PY run-all --dry-run         # prints the plan
$PY run-all                   # resumable; stops at the first failed gate
```

Each stage can be run on its own; see DATASET_PIPELINE_ARCHITECTURE.md.

Two stages need specific limits on a 4 GB GPU and ~15 GB RAM:
- **train2017 selection.** It streams a 448 MB JSON. Wrap it as `systemd-run --user --scope -p MemoryMax=3G -p MemorySwapMax=0 ...`.
- **Faster R-CNN.** Run at batch size 1 with `PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True`. At batch size 4 it runs out of memory (measured).

To validate the synthetic operations against the real contracts, build them and run the validator:

```bash
(cd POS-System-/pos-app && npm run api:build)
node POS-System-/datasets/tools/validate_commands.cjs data/synthetic/ops/commands.jsonl "" data/synthetic/ops/manifest.json
```

Release bytes are reproducible from a commit, but only from **the commit recorded in the release**. Check out the `code_commit` from `processing_config.json` first, in the main checkout and not a separate worktree, because `../../data` must resolve to the same data. The release also copies `DATASET_SOURCE_REGISTRY.json`, `DATASET_LICENSE_REGISTRY.json` and `DATASET_ONTOLOGY.json` from `docs/` at build time, so they must match that commit too. The build timestamp is `SOURCE_DATE_EPOCH` if set, else the HEAD commit time. `processing_config.json` records `code_commit` and `worktree_dirty`. To check a release, export it again under another name and compare:

```bash
git -C POS-System- checkout --detach "$(python3 -c 'import json;print(json.load(open("data/releases/ssds-0.1.0/processing_config.json"))["code_commit"])')"
$PY export --out /x/ssds-repro-check
cmp data/releases/ssds-0.1.0/checksums.sha256 data/releases/ssds-repro-check/checksums.sha256
rm -rf data/releases/ssds-repro-check
git -C POS-System- checkout phase8a/datasets
```

To run the tests and the loader smoke test:

```bash
cd /tmp && $HOME/hoteldataset/ml/venv/bin/python -I -m pytest -q -p no:cacheprovider $HOME/hoteldataset/POS-System-/datasets/tests
$HOME/hoteldataset/ml/venv/bin/python -I $HOME/hoteldataset/POS-System-/datasets/tools/loader_smoke.py data/releases/ssds-0.1.0
```

## What is pinned

| Item | How it is pinned |
|---|---|
| COCO annotation archive | sha256 `113a836d…0268` in `config/default.toml` |
| Selections | Recorded in `manifests/coco2017_<split>_selection.json` (seed 8) |
| Candidate models | Commit revisions in `config/default.toml [annotate]`: RT-DETR `df939e66…`, ViTPose `a93ac0c6…`, SigLIP `7fd15f06…`; Faster R-CNN by torchvision weight file `dd69338a` + torchvision 0.22.1. Licences in DATASET_LICENSE_REGISTRY.json |
| Images | sha256 recorded per sample |
| RT-DETR | Commit `df939e661d8c52e80608d1ec566561aabd25a4e7` |
| ViTPose | Commit `a93ac0c67e0b7e2c55287d21d4c460c8f3c54d45` |
| Faster R-CNN | torchvision `COCO_V1` weights file `fasterrcnn_resnet50_fpn_v2_coco-dd69338a.pth` (its filename carries a hash prefix) |
| Synthetic images | seed0 100000; generator version 2 |
| Synthetic operations | seed 8 |
| Split | seed 8; ratios 0.70/0.15/0.15 |

The release itself records the code commit, the lock hash and the full configuration in `processing_config.json`, and `checksums.sha256` covers every file.

## Determinism

| Component | Verified how |
|---|---|
| Synthetic renders | Byte-identical for the same seed (test) |
| Synthetic operations | Identical event and command streams for the same seed (test) |
| Split | Identical for the same inputs (test) |
| Releases | Versions are immutable: rebuilding an existing version is refused |

GPU inference is not guaranteed to be bit-exact across driver or hardware versions. Candidate files record the device and configuration.
