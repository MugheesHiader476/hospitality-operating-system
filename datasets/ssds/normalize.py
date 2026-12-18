"""Ingest (immutable raw sample records + media validation) and annotation normalisation into the canonical ontology.
Source geometry is never modified. Problems are recorded; unresolvable ones are quarantined, not repaired."""
from __future__ import annotations
import json
from collections import Counter
from pathlib import Path

from . import ontology
from .config import Layout
from .manifest import Checkpoint, append_jsonl, now, read_jsonl, sha256_file, write_json
from .media import difficulty_tags, inspect_image

EDGE_TOLERANCE = 1.0   # px: COCO boxes commonly overhang the border by sub-pixel float error


def sample_id(source: str, split: str, image_id) -> str:
    return f"{source}:{split}:{image_id}"


def ingest_coco(lay: Layout, split: str) -> dict:
    sel_path = lay.path("manifests") / f"coco2017_{split}_selection.json"
    sel = json.loads(sel_path.read_text())
    lic_names = _coco_licence_names(lay, split)
    ck = Checkpoint(lay.path("checkpoints") / f"ingest_coco2017_{split}.jsonl")
    samples_path = lay.path("processed") / "samples.jsonl"
    counts = Counter()
    batch = []
    for img in sel["images"]:
        sid = sample_id("coco2017", split, img["image_id"])
        if sid in ck:
            counts["already"] += 1
            continue
        path = lay.path("raw") / "coco2017" / "images" / split / img["file_name"]
        rec = {"sample_id": sid, "source": "coco2017", "source_version": "2017", "split_source": split,
               "original_filename": img["file_name"], "original_id": img["image_id"],
               "path": str(path.relative_to(lay.root)), "media": "image", "origin": "real",
               "licence_id": img["license_id"], "licence_name": lic_names[img["license_id"]], "licence_pool": img["licence_pool"],
               "attribution": {"flickr_url": img.get("flickr_url"), "coco_url": img["coco_url"], "licence": lic_names[img["license_id"]],
                               "dataset": "COCO 2017 (Lin et al., 2014), annotations CC BY 4.0"},
               "selection": img["selection"], "ingested_at": now(), "lineage": [{"step": "acquire", "manifest": sel_path.name}]}
        if not path.exists():
            rec.update(status="quarantined", issues=["missing_image"])
            counts["missing"] += 1
        else:
            info = inspect_image(path, (img["width"], img["height"]))
            rec.update(sha256=sha256_file(path), bytes=path.stat().st_size, width=info.width, height=info.height,
                       image=info.dict(), difficulty=difficulty_tags(info.dict()) if info.ok else [])
            issues = [] if info.ok else [info.error]
            if info.ok and info.exif_orientation != 1:
                issues.append(f"exif_orientation_{info.exif_orientation}")   # geometry ambiguity: do not guess
            rec["issues"] = issues
            rec["status"] = "ok" if not issues else "quarantined"
            counts[rec["status"]] += 1
        batch.append(rec)
        ck.mark(sid)
        if len(batch) >= 200:
            append_jsonl(samples_path, batch)
            batch = []
    append_jsonl(samples_path, batch)
    return dict(counts)


def _coco_licence_names(lay: Layout, split: str) -> dict[int, str]:
    from .coco import _stream
    return {int(l["id"]): l["name"] for l in _stream(lay.path("raw") / "coco2017" / "annotations" / f"instances_{split}.json", "licenses")}


def validate_bbox(b: list[float], w: int, h: int) -> tuple[str | None, str | None]:
    """Return (severity, code). severity 'error' -> quarantine the annotation; 'warning' -> keep, flag, unmodified."""
    if len(b) != 4 or any(not isinstance(v, (int, float)) for v in b):
        return "error", "bbox_malformed"
    x, y, bw, bh = b
    if bw <= 0 or bh <= 0:
        return "error", "bbox_non_positive"
    over = max(-x, -y, x + bw - w, y + bh - h)
    if over > EDGE_TOLERANCE:
        return "error", "bbox_out_of_bounds"
    if over > 0:
        return "warning", "bbox_edge_overhang_within_tolerance"
    if bw < 2 or bh < 2:
        return "warning", "bbox_tiny"
    return None, None


def validate_polygons(seg, w: int, h: int) -> tuple[str | None, str | None]:
    if isinstance(seg, dict):                      # RLE (crowd regions)
        size = seg.get("size")
        return (None, None) if size == [h, w] else ("error", "rle_size_mismatch")
    if not isinstance(seg, list) or not seg:
        return "error", "segmentation_missing"
    for poly in seg:
        if len(poly) < 6 or len(poly) % 2:
            return "error", "polygon_invalid"
        xs, ys = poly[0::2], poly[1::2]
        if min(xs) < -EDGE_TOLERANCE or min(ys) < -EDGE_TOLERANCE or max(xs) > w + EDGE_TOLERANCE or max(ys) > h + EDGE_TOLERANCE:
            return "error", "polygon_out_of_bounds"
    return None, None


def validate_keypoints(kp, n) -> tuple[str | None, str | None]:
    if kp is None:
        return None, None
    if len(kp) != 51:
        return "error", "keypoints_length"
    vis = kp[2::3]
    if any(v not in (0, 1, 2) for v in vis):
        return "error", "keypoint_visibility"
    if n is not None and n != sum(1 for v in vis if v > 0):
        return "error", "num_keypoints_mismatch"
    return None, None


def normalize_coco(lay: Layout, split: str) -> dict:
    sel = json.loads((lay.path("manifests") / f"coco2017_{split}_selection.json").read_text())
    smap = ontology.source_map("coco2017")
    cov = ontology.coverage("coco2017")
    samples = {s["sample_id"]: s for s in read_jsonl(lay.path("processed") / "samples.jsonl") if s["split_source"] == split}
    out_path = lay.path("normalized") / f"coco2017_{split}.jsonl"
    q_path = lay.path("quarantine") / f"annotations_coco2017_{split}.jsonl"
    for p in (out_path, q_path):
        p.unlink(missing_ok=True)                  # derived artefacts: deterministic full rebuild from raw
    counts = Counter()
    recs, quarantined = [], []
    for img in sel["images"]:
        sid = sample_id("coco2017", split, img["image_id"])
        s = samples.get(sid)
        if not s or s["status"] != "ok":
            counts["sample_not_ok"] += 1
            continue
        w, h = s["width"], s["height"]
        objs, warnings = [], Counter()
        for a in img["annotations"]:
            src = a["category_name"]
            canon = smap.get(src)
            if canon is None:
                counts["dropped_unmapped_class"] += 1
                continue
            problems = [validate_bbox(a["bbox"], w, h), validate_polygons(a.get("segmentation"), w, h),
                        validate_keypoints(a.get("keypoints"), a.get("num_keypoints"))]
            errs = [c for sev, c in problems if sev == "error"]
            warns = [c for sev, c in problems if sev == "warning"]
            if errs:
                quarantined.append({"sample_id": sid, "source_annotation_id": a["id"], "class": canon, "issues": errs, "at": now()})
                counts["annotation_quarantined"] += 1
                continue
            for c in warns:
                warnings[c] += 1
            o = {"id": f"{sid}#{a['id']}", "source_annotation_id": a["id"], "class": canon, "source_class": src,
                 "bbox": a["bbox"], "area": a.get("area"), "iscrowd": int(a.get("iscrowd", 0)),
                 "segmentation": a.get("segmentation"), "provenance": "source_provided", "flags": warns}
            if a.get("keypoints") is not None and canon == "person":
                o["keypoints"] = a["keypoints"]
                o["num_keypoints"] = a.get("num_keypoints")
            objs.append(o)
            counts[f"class:{canon}"] += 1
        counts["normalized_labels"] += len(objs)
        recs.append({"sample_id": sid, "width": w, "height": h, "objects": objs, "coverage": cov,
                     "crowd_regions": sum(o["iscrowd"] for o in objs), "warnings": dict(warnings),
                     "ontology_version": ontology.load()["version"], "normalized_at": now()})
    append_jsonl(out_path, recs)
    append_jsonl(q_path, quarantined)
    counts["samples"] = len(recs)
    return dict(counts)
