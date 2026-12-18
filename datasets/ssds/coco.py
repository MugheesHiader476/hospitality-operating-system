"""COCO 2017 acquisition adapter (official images.cocodataset.org distribution)."""
from __future__ import annotations
import json
import random
from collections import Counter
from pathlib import Path

from .archive import safe_extract_zip
from .config import Layout
from .download import fetch, fetch_many
from .licenses import coco_pool_map, guard_acquisition
from .manifest import Checkpoint, append_jsonl, now, read_jsonl, write_json
from .storage import Budget

SOURCE = "coco2017"
DINING_OBJECTS = {"cup", "wine glass", "bowl", "fork", "knife", "spoon", "bottle", "pizza", "sandwich", "cake", "donut", "hot dog"}
SEATING = {"chair", "bench", "couch"}


def annotation_members(split: str) -> list[str]:
    return [f"annotations/instances_{split}.json", f"annotations/person_keypoints_{split}.json"]


def acquire_annotations(cfg: dict, lay: Layout, budget: Budget, splits: list[str]) -> dict:
    guard_acquisition(SOURCE)
    c = cfg["coco"]
    zip_path = lay.path("staging") / SOURCE / "annotations_trainval2017.zip"
    r = fetch(c["annotations_url"], zip_path, budget=budget, expected_sha256=c.get("annotations_sha256", ""),
              timeout=cfg["budget"]["timeout_seconds"], retries=cfg["budget"]["retries"], max_bytes=cfg["budget"]["max_source_bytes"])
    rec = {"source": SOURCE, "url": c["annotations_url"], "path": str(zip_path), "ok": r.ok, "bytes": r.bytes, "sha256": r.sha256,
           "attempts": r.attempts, "error": r.error, "skipped": r.skipped, "at": now(), "kind": "annotation_archive"}
    append_jsonl(lay.path("manifests") / "downloads.jsonl", [rec])
    if not r.ok:
        raise RuntimeError(f"annotation download failed: {r.error}")
    dest = lay.path("raw") / SOURCE
    members = [m for s in splits for m in annotation_members(s)]
    if not all((dest / m).exists() for m in members):
        safe_extract_zip(zip_path, dest, members=members)
    return rec


def classify_image(names: set[str]) -> str | None:
    """Selection heuristic (not a scene label): which images are dining-relevant enough to acquire."""
    if "dining table" in names:
        return "dining_table"
    if "person" in names and names & SEATING and names & DINING_OBJECTS:
        return "seated_dining_objects"
    return None


def _stream(path: Path, prefix: str):
    import ijson
    with open(path, "rb") as f:
        yield from ijson.items(f, prefix + ".item", use_float=True)


def select(lay: Layout, split: str, max_images: int, seed: int) -> dict:
    """Choose eligible images from one split by streaming the official JSON (bounded memory; the 448 MB train file is
    never loaded whole). The selection manifest carries each chosen image's verbatim source annotations (instances
    merged with person keypoints by annotation id). Returns actual counts."""
    ann_dir = lay.path("raw") / SOURCE / "annotations"
    inst = ann_dir / f"instances_{split}.json"
    pools = coco_pool_map(list(_stream(inst, "licenses")))
    cats = {c["id"]: c["name"] for c in _stream(inst, "categories")}
    names: dict[int, set[str]] = {}
    for a in _stream(inst, "annotations"):
        names.setdefault(a["image_id"], set()).add(cats[a["category_id"]])
    counts: Counter = Counter()
    chosen = []
    for img in _stream(inst, "images"):
        reason = classify_image(names.get(img["id"], set()))
        pool = pools[img["license"]]
        counts[f"pool:{pool}"] += 1
        if reason is None:
            counts["not_relevant"] += 1
            continue
        counts[f"relevant:{pool}"] += 1
        if pool != "commercial_candidate":
            continue                       # never download images outside the releasable pool
        chosen.append({"image_id": img["id"], "file_name": img["file_name"], "coco_url": img["coco_url"],
                       "flickr_url": img.get("flickr_url"), "license_id": img["license"], "licence_pool": pool,
                       "width": img["width"], "height": img["height"], "selection": reason, "split_source": split,
                       "date_captured": img.get("date_captured")})
    del names
    random.Random(seed).shuffle(chosen)
    chosen = sorted(chosen[:max_images], key=lambda x: x["image_id"])
    keep = {c["image_id"]: c for c in chosen}
    for c in chosen:
        c["annotations"] = []
    for a in _stream(inst, "annotations"):
        if a["image_id"] in keep:
            a["category_name"] = cats[a["category_id"]]
            keep[a["image_id"]]["annotations"].append(a)
    kp_path = ann_dir / f"person_keypoints_{split}.json"
    if kp_path.exists():
        by_id = {a["id"]: a for c in chosen for a in c["annotations"]}
        for a in _stream(kp_path, "annotations"):
            if a["id"] in by_id:
                by_id[a["id"]]["keypoints"] = a["keypoints"]
                by_id[a["id"]]["num_keypoints"] = a["num_keypoints"]
    counts["selected"] = len(chosen)
    write_json(lay.path("manifests") / f"{SOURCE}_{split}_selection.json",
               {"split": split, "counts": dict(counts), "categories": cats, "images": chosen})
    return dict(counts)


def acquire_images(cfg: dict, lay: Layout, budget: Budget, split: str) -> dict:
    guard_acquisition(SOURCE)
    sel = json.loads((lay.path("manifests") / f"{SOURCE}_{split}_selection.json").read_text())
    ck = Checkpoint(lay.path("checkpoints") / f"{SOURCE}_{split}_images.jsonl")
    img_dir = lay.path("raw") / SOURCE / "images" / split
    todo = [i for i in sel["images"] if f"{split}/{i['file_name']}" not in ck]
    jobs = [(i["coco_url"], img_dir / i["file_name"]) for i in todo]
    by_path = {str(img_dir / i["file_name"]): i for i in todo}
    results = fetch_many(jobs, concurrency=cfg["budget"]["concurrency"], budget=budget,
                         timeout=cfg["budget"]["timeout_seconds"], retries=cfg["budget"]["retries"], max_bytes=50_000_000)
    ok = fail = 0
    for r in results:
        i = by_path[str(r.path)]
        append_jsonl(lay.path("manifests") / "downloads.jsonl", [{"source": SOURCE, "url": r.url, "path": str(r.path), "ok": r.ok,
            "bytes": r.bytes, "sha256": r.sha256, "attempts": r.attempts, "error": r.error, "skipped": r.skipped, "at": now(), "kind": "image"}])
        if r.ok:
            ok += 1
            ck.mark(f"{split}/{i['file_name']}", sha256=r.sha256, bytes=r.bytes)
        else:
            fail += 1
    return {"requested": len(sel["images"]), "already_done": len(sel["images"]) - len(todo), "downloaded": ok, "failed": fail}
