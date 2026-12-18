"""Evaluation sets (P8A.2 §17). Two disjoint pools:
  development : Open Images validation-split images (model selection, thresholds, prompt choice may use these)
  locked eval : 300-500 relevant Open Images test-split images, frozen by a content hash. Never used for tuning:
                benchmark.py refuses test-split images, and any change to the list changes the lock hash.
Reference labels are Open Images human boxes/verifications. That makes this a *source-label* evaluation set: it is NOT
independent ground truth until two project reviewers (plus adjudication) review it under tier P0. The 49-image COCO
set from 8A remains diagnostic only."""
from __future__ import annotations
import hashlib
import json
import random

from .config import Layout
from .manifest import now, read_jsonl, write_json

PRIORITY = ("restaurant_scene_label", "dining_objects")


def build_locked(lay: Layout, n: int = 400, seed: int = 8) -> dict:
    path = lay.path("manifests") / "eval_locked_v1.json"
    if path.exists():
        cur = json.loads(path.read_text())
        if cur["lock_sha256"] != lock_hash(cur["sample_ids"]):
            raise RuntimeError("locked evaluation manifest was modified (hash mismatch)")
        return {"exists": True, "n": len(cur["sample_ids"]), "lock_sha256": cur["lock_sha256"]}
    samples = [s for s in read_jsonl(lay.path("processed") / "samples.jsonl")
               if s.get("source") == "openimages_v7" and s["status"] == "ok" and s["split_source"] == "test"]
    norm = {r["sample_id"]: r for r in read_jsonl(lay.path("normalized") / "openimages_v7.jsonl")}
    eligible = [s for s in samples if s["sample_id"] in norm
                and sum(1 for v in norm[s["sample_id"]]["coverage"].values() if v in ("exhaustive", "absent")) >= 3]
    rng = random.Random(seed)
    rest = sorted(s["sample_id"] for s in eligible if s.get("scene_source_labels"))
    gen = sorted(s["sample_id"] for s in eligible if not s.get("scene_source_labels"))
    rng.shuffle(rest)
    rng.shuffle(gen)
    take_rest = rest[: min(len(rest), n // 2)]
    chosen = sorted(take_rest + gen[: n - len(take_rest)])
    if len(chosen) < 300:
        raise RuntimeError(f"only {len(chosen)} eligible test-split images; need >= 300 for the locked set")
    doc = {"name": "eval_locked_v1", "created_at": now(), "seed": seed, "sample_ids": chosen, "lock_sha256": lock_hash(chosen),
           "composition": {"restaurant_scene_label": len(take_rest), "dining_objects": len(chosen) - len(take_rest)},
           "reference": "Open Images human boxes (source labels); project review status: not reviewed (P0, double review required)",
           "rules": ["never used for tuning, threshold or prompt selection", "never in a training split",
                     "independent-evaluation claims require P0 double review + adjudication"]}
    write_json(path, doc)
    return {"exists": False, "n": len(chosen), **doc["composition"], "lock_sha256": doc["lock_sha256"]}


def lock_hash(ids: list[str]) -> str:
    return hashlib.sha256("\n".join(sorted(ids)).encode()).hexdigest()


def locked_ids(lay: Layout) -> set[str]:
    p = lay.path("manifests") / "eval_locked_v1.json"
    if not p.exists():
        return set()
    d = json.loads(p.read_text())
    if d["lock_sha256"] != lock_hash(d["sample_ids"]):
        raise RuntimeError("locked evaluation manifest was modified (hash mismatch)")
    return set(d["sample_ids"])
