"""LVIS v1 overlay (annotations CC BY 4.0, images = COCO). Adds canonical classes that COCO does not label
(plate, tray, cleaning_equipment) to COCO samples we already hold. COCO source labels are never replaced.
LVIS is federated: per image and LVIS category, 'exhaustive' if annotated there and not in not_exhaustive_category_ids,
'absent' if in neg_category_ids, else 'unknown'. A canonical class merges its member categories strictly: exhaustive
only if every member is exhaustive-or-absent with at least one exhaustive; absent if every member is absent."""
from __future__ import annotations
import zipfile
from collections import Counter, defaultdict

import ijson

from .config import Layout
from .licenses import guard_acquisition
from .manifest import append_jsonl, now, read_jsonl
from .normalize import validate_bbox, validate_polygons

SOURCE = "lvis_v1"
ADD = {"plate", "tray", "cleaning_equipment"}


def _items(zpath, prefix):
    z = zipfile.ZipFile(zpath)
    with z.open(z.namelist()[0]) as f:
        yield from ijson.items(f, prefix, use_float=True)


def overlay(lay: Layout, source_map: dict[str, str]) -> dict:
    guard_acquisition(SOURCE)
    ours = {}
    for s in read_jsonl(lay.path("processed") / "samples.jsonl"):
        if s["source"] == "coco2017" and s["status"] == "ok":
            ours[int(s["original_id"])] = s
    cat_canon, members = {}, defaultdict(set)
    files = [lay.path("raw") / SOURCE / f for f in ("lvis_v1_train.json.zip", "lvis_v1_val.json.zip")]
    for zp in files:
        for c in _items(zp, "categories.item"):
            canon = source_map.get(c["name"])
            if canon in ADD:
                cat_canon[c["id"]] = canon
                members[canon].add(c["id"])
        break
    img_meta, objs = {}, defaultdict(list)
    counts = Counter()
    for zp in files:
        for im in _items(zp, "images.item"):
            if im["id"] in ours:
                if im["id"] in img_meta:
                    counts["image_in_both_files"] += 1
                img_meta[im["id"]] = {"neg": set(im.get("neg_category_ids", [])), "not_exh": set(im.get("not_exhaustive_category_ids", [])),
                                      "w": im["width"], "h": im["height"], "file": zp.name}
        for a in _items(zp, "annotations.item"):
            if a["image_id"] in ours and a["category_id"] in cat_canon:
                objs[a["image_id"]].append(a)
    recs = []
    for iid, s in sorted(ours.items()):
        m = img_meta.get(iid)
        if m is None:
            counts["coco_image_not_in_lvis"] += 1
            continue
        if (m["w"], m["h"]) != (s["width"], s["height"]):
            counts["dimension_mismatch_skipped"] += 1
            continue
        present = {a["category_id"] for a in objs[iid]}
        cov = {}
        for canon, mids in members.items():
            st = {cid: ("exhaustive" if cid in present and cid not in m["not_exh"] else "absent" if cid in m["neg"] else "unknown") for cid in mids}
            if all(v == "absent" for v in st.values()):
                cov[canon] = "absent"
            elif all(v in ("exhaustive", "absent") for v in st.values()):
                cov[canon] = "exhaustive"
            else:
                cov[canon] = "unknown"
            counts[f"coverage:{canon}:{cov[canon]}"] += 1
        out = []
        for a in objs[iid]:
            canon = cat_canon[a["category_id"]]
            e1 = validate_bbox(a["bbox"], s["width"], s["height"])
            e2 = validate_polygons(a.get("segmentation"), s["width"], s["height"])
            if "error" in (e1[0], e2[0]):
                counts["annotation_quarantined"] += 1
                continue
            out.append({"id": f"{s['sample_id']}#lvis{a['id']}", "source_annotation_id": a["id"], "class": canon, "source": SOURCE,
                        "source_class_id": a["category_id"], "bbox": a["bbox"], "area": a.get("area"), "iscrowd": 0,
                        "segmentation": a.get("segmentation"), "provenance": "source_provided",
                        "flags": [] if cov[canon] == "exhaustive" else [f"class_coverage_{cov[canon]}"]})
            counts[f"objects:{canon}"] += 1
        recs.append({"sample_id": s["sample_id"], "overlay_source": SOURCE, "objects": out, "coverage": cov, "lvis_file": m["file"], "at": now()})
    path = lay.path("normalized") / "overlay_lvis_v1.jsonl"
    path.unlink(missing_ok=True)
    append_jsonl(path, recs)
    counts["samples_with_overlay"] = len(recs)
    return dict(counts)
