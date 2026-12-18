"""Consolidated machine-readable numbers for the Phase 8A reports (actual values only) + local annotation previews."""
from __future__ import annotations
import json
import random
import shutil
from collections import Counter
from pathlib import Path

from .config import Layout
from .manifest import read_jsonl, write_json
from .storage import used_bytes


def _j(p: Path):
    return json.loads(p.read_text()) if p.exists() else None


def build(cfg: dict, lay: Layout) -> dict:
    downloads = list(read_jsonl(lay.path("manifests") / "downloads.jsonl"))
    real_dl = {}
    for d in downloads:
        if d["ok"] and not d.get("skipped"):
            real_dl[d["path"]] = d["bytes"]
    failures = [d for d in downloads if not d["ok"]]
    samples = list(read_jsonl(lay.path("processed") / "samples.jsonl"))
    syn = list(read_jsonl(lay.path("synthetic") / "images" / "samples.jsonl"))
    norm = Counter()
    for f in lay.path("normalized").glob("coco2017_*.jsonl"):
        for r in read_jsonl(f):
            norm["labels"] += len(r["objects"])
            norm["samples"] += 1
    cands = {}
    for name in ("rtdetr", "fasterrcnn", "vitpose"):
        rows = list(read_jsonl(lay.path("candidates") / f"{name}.jsonl"))
        cands[name] = {"images": len(rows), "objects": sum(len(r.get("objects", r.get("persons", []))) for r in rows),
                       "mean_ms_per_image": round(sum(r.get("inference_ms", 0) for r in rows) / len(rows), 1) if rows and "inference_ms" in rows[0] else None}
    q = Counter()
    for f in lay.path("quarantine").glob("annotations_*.jsonl"):
        q["annotations"] += sum(1 for _ in read_jsonl(f))
    q["samples"] = sum(1 for s in samples if s["status"] != "ok")
    dup = _j(lay.path("manifests") / "duplicate_groups.json") or {"exact_duplicates": [], "near_pairs": [], "groups": {}}
    sizes = Counter(dup["groups"].values())
    sp = _j(lay.path("manifests") / "split.json")
    reviewed = sum(1 for r in read_jsonl(lay.path("verified") / "labels.jsonl") if r.get("provenance") == "human_verified")
    queue = Counter(i["kind"] for i in read_jsonl(lay.path("review_pending") / "queue.jsonl"))
    ops = _j(lay.path("synthetic") / "ops" / "manifest.json") or {}
    runs = list(read_jsonl(lay.path("reports") / "runs.jsonl"))
    secs = Counter()
    for r in runs:
        if r["status"] == "ok" and not r["command"].startswith("run-all:"):
            secs[r["command"]] += r.get("seconds", 0)
    out = {
        "acquisition": {"files_downloaded": len(real_dl), "bytes_downloaded": sum(real_dl.values()), "download_failures": len(failures),
                        "failure_sample": failures[:5]},
        "unique_images": {"real": sum(1 for s in samples if s["status"] == "ok") - len(dup["exact_duplicates"]), "synthetic": len(syn)},
        "clips": 0, "video_seconds": 0,
        "normalized_labels": dict(norm), "candidates": cands, "human_verified": reviewed, "review_queue": dict(queue),
        "synthetic": {"images": len(syn), "objects": sum(len(s["objects"]) for s in syn), "ops_sessions": ops.get("sessions"), "ops_events": ops.get("events"),
                      "ops_commands": ops.get("commands"), "ops_invariant_violations": ops.get("invariant_violations")},
        "quarantined": dict(q), "duplicates": {"exact_excluded": len(dup["exact_duplicates"]), "near_pairs": len(dup["near_pairs"]),
                                                "multi_member_groups": sum(1 for v in sizes.values() if v > 1)},
        "split": (sp or {}).get("leakage"), "verification": _j(lay.path("reports") / "verification.json"),
        "coverage": _j(lay.path("reports") / "coverage.json"), "processing_seconds_by_command": dict(secs),
        "storage": {"data_bytes": used_bytes(lay.root), "disk_free_bytes": shutil.disk_usage(lay.root).free},
    }
    write_json(lay.path("reports") / "summary.json", out)
    return {k: out[k] for k in ("acquisition", "unique_images", "normalized_labels", "human_verified", "duplicates", "quarantined", "storage")}


def previews(lay: Layout, n_real: int = 12, n_syn: int = 6, seed: int = 8) -> dict:
    """Contact sheets with real labels/candidates drawn on actual images. LOCAL ONLY (identifiable people)."""
    from PIL import Image, ImageDraw
    samples = {s["sample_id"]: s for s in read_jsonl(lay.path("processed") / "samples.jsonl") if s["status"] == "ok"}
    refs = {}
    for f in sorted(lay.path("normalized").glob("coco2017_*.jsonl")):
        refs.update({r["sample_id"]: r for r in read_jsonl(f)})
    cands = {r["sample_id"]: r for r in read_jsonl(lay.path("candidates") / "rtdetr.jsonl")}
    rel = {r["sample_id"]: r for r in read_jsonl(lay.path("candidates") / "relations.jsonl")}
    syn = list(read_jsonl(lay.path("synthetic") / "images" / "samples.jsonl"))
    rng = random.Random(seed)
    pick = rng.sample(sorted(samples), min(n_real, len(samples)))
    col = {"person": (230, 40, 40), "dining_table": (40, 200, 40), "chair": (40, 120, 255)}
    tiles = []
    for sid in pick:
        im = Image.open(lay.root / samples[sid]["path"]).convert("RGB")
        d = ImageDraw.Draw(im)
        for o in refs[sid]["objects"]:
            x, y, w, h = o["bbox"]
            d.rectangle([x, y, x + w, y + h], outline=col.get(o["class"], (255, 255, 0)), width=2)
        for o in cands.get(sid, {}).get("objects", []):
            if o["score"] >= 0.5:
                x, y, w, h = o["bbox"]
                d.rectangle([x + 2, y + 2, x + w - 2, y + h - 2], outline=(255, 140, 0), width=1)
        occ = rel.get(sid, {}).get("from_source", {}).get("occupancy", [])
        d.rectangle([0, 0, im.width, 18], fill=(0, 0, 0))
        d.text((4, 3), f"{sid}  occ:{','.join(o['observation'] for o in occ)[:60]}", fill=(255, 255, 255))
        im.thumbnail((480, 360))
        tiles.append(im)
    for s in rng.sample(syn, min(n_syn, len(syn))):
        im = Image.open(lay.root / s["path"]).convert("RGB")
        d = ImageDraw.Draw(im)
        for o in s["objects"]:
            x, y, w, h = o["bbox"]
            d.rectangle([x, y, x + w, y + h], outline=col.get(o["class"], (255, 255, 0)), width=2)
        d.rectangle([0, 0, im.width, 18], fill=(0, 0, 0))
        d.text((4, 3), f"SYNTHETIC {s['sample_id']} {s['viewpoint']} {s['lighting']}", fill=(255, 255, 255))
        im.thumbnail((480, 360))
        tiles.append(im)
    out = lay.path("reports") / "previews"
    out.mkdir(parents=True, exist_ok=True)
    cols = 3
    sheets = []
    for k in range(0, len(tiles), 9):
        chunk = tiles[k:k + 9]
        sheet = Image.new("RGB", (cols * 480, ((len(chunk) + cols - 1) // cols) * 360), (30, 30, 30))
        for i, t in enumerate(chunk):
            sheet.paste(t, ((i % cols) * 480, (i // cols) * 360))
        p = out / f"preview_{k // 9 + 1}.jpg"
        sheet.save(p, quality=85)
        sheets.append(str(p))
    (out / "README.txt").write_text("Local review previews. Real images contain identifiable people (COCO/Flickr): do not publish.\n"
                                    "Real: thick boxes = COCO source labels (red person, green table, blue chair, yellow other); thin orange = RT-DETR >= 0.5.\n"
                                    "Synthetic tiles are labelled SYNTHETIC; boxes are exact visible extents.\n")
    return {"sheets": sheets, "real": len(pick), "synthetic": min(n_syn, len(syn))}
