"""Independent structural audit of a release directory, re-derived from the files themselves (not from the exporter)."""
from __future__ import annotations
import json
from collections import Counter, defaultdict
from pathlib import Path

from .licenses import gate
from .manifest import sha256_file


def audit_release(rel: Path) -> dict:
    errors, warnings, stats = [], [], Counter()
    sums = {}
    for line in (rel / "checksums.sha256").read_text().splitlines():
        h, p = line.split("  ", 1)
        sums[p] = h
    for p, h in sums.items():
        f = rel / p
        if not f.exists():
            errors.append(f"missing file {p}")
        elif sha256_file(f) != h:
            errors.append(f"checksum mismatch {p}")
    stats["checksummed_files"] = len(sums)
    listed = {str(p.relative_to(rel)) for p in rel.rglob("*") if p.is_file()} - {"checksums.sha256"}
    extra = listed - set(sums)
    if extra:
        errors.append(f"{len(extra)} files not in checksums, e.g. {sorted(extra)[:3]}")
    manifest = [json.loads(l) for l in (rel / "split_manifest.jsonl").read_text().splitlines() if l.strip()]
    split_of = {m["sample_id"]: m["split"] for m in manifest}
    if len(split_of) != len(manifest):
        errors.append("duplicate sample ids in split manifest")
    by_group, by_sha = defaultdict(set), defaultdict(set)
    for m in manifest:
        by_group[m["group"]].add(m["split"])
        if m.get("sha256"):
            by_sha[m["sha256"]].add(m["split"])
    stats["groups_crossing_splits"] = sum(1 for v in by_group.values() if len(v) > 1)
    stats["identical_bytes_crossing_splits"] = sum(1 for v in by_sha.values() if len(v) > 1)
    if stats["groups_crossing_splits"] or stats["identical_bytes_crossing_splits"]:
        errors.append("split leakage")
    lic = json.loads((rel / "license_manifest.json").read_text())
    reg = {s["id"]: s for s in json.loads((rel / "source_registry.json").read_text())["sources"]}
    for row in lic["samples"]:
        ok, why = gate({"source": row["source"], "licence_pool": row["licence_pool"], "attribution": row["attribution"]}, reg)
        if not ok:
            errors.append(f"licence gate fails for {row['sample_id']}: {why}")
    if {r["sample_id"] for r in lic["samples"]} != set(split_of):
        errors.append("licence manifest and split manifest disagree")
    seen_images = set()
    for coco_path in sorted((rel / "detection").glob("*/coco_*.json")) + sorted((rel / "keypoints").glob("*/person_keypoints_*.json")):
        doc = json.loads(coco_path.read_text())
        sp = coco_path.stem.split("_")[-1]
        imgs = {i["id"]: i for i in doc["images"]}
        cats = {c["id"] for c in doc["categories"]}
        if len(imgs) != len(doc["images"]):
            errors.append(f"{coco_path.name}: duplicate image ids")
        ann_ids = set()
        for i in doc["images"]:
            if split_of.get(i["sample_id"]) != sp:
                errors.append(f"{coco_path.name}: {i['sample_id']} not in split {sp}")
            if not (rel / i["file_name"]).exists():
                errors.append(f"{coco_path.name}: missing image {i['file_name']}")
            seen_images.add(i["sample_id"])
        for a in doc["annotations"]:
            if a["id"] in ann_ids:
                errors.append(f"{coco_path.name}: duplicate annotation id {a['id']}")
            ann_ids.add(a["id"])
            if a["image_id"] not in imgs or a["category_id"] not in cats:
                errors.append(f"{coco_path.name}: dangling annotation {a['id']}")
                continue
            im = imgs[a["image_id"]]
            x, y, w, h = a["bbox"]
            if w <= 0 or h <= 0 or x < -1 or y < -1 or x + w > im["width"] + 1 or y + h > im["height"] + 1:
                errors.append(f"{coco_path.name}: invalid bbox ann {a['id']}")
            if "provenance" not in a:
                errors.append(f"{coco_path.name}: annotation without provenance {a['id']}")
            if "keypoints" in a and len(a["keypoints"]) != 51:
                errors.append(f"{coco_path.name}: bad keypoints ann {a['id']}")
        fed = [i for i in doc["images"] if "neg_category_ids" in i]
        if fed:                                       # federated files: negatives never annotated; not_exhaustive only where boxes exist
            pos = defaultdict(set)
            for a in doc["annotations"]:
                pos[a["image_id"]].add(a["category_id"])
            for i in fed:
                if set(i["neg_category_ids"]) & pos[i["id"]]:
                    errors.append(f"{coco_path.name}: {i['sample_id']} has boxes for a verified-absent category")
                if not set(i["not_exhaustive_category_ids"]) <= pos[i["id"]]:
                    errors.append(f"{coco_path.name}: {i['sample_id']} not_exhaustive category without boxes")
                if not (set(i["neg_category_ids"]) | set(i["not_exhaustive_category_ids"])) <= cats:
                    errors.append(f"{coco_path.name}: {i['sample_id']} federated id outside categories")
            stats[f"federated_images:{coco_path.parent.name}/{coco_path.name}"] = len(fed)
        stats[f"annotations:{coco_path.parent.name}/{coco_path.name}"] = len(doc["annotations"])
    missing = set(split_of) - seen_images
    if missing:
        errors.append(f"{len(missing)} manifest samples absent from detection exports")
    for yaml in sorted((rel / "detection").glob("*/yolo/data.yaml")):
        nc = int(next(l for l in yaml.read_text().splitlines() if l.startswith("nc:")).split(":")[1])
        root = yaml.parent
        n_lab = 0
        for lab in (root / "labels").rglob("*.txt"):
            n_lab += 1
            img_dir = root / "images" / lab.parent.name
            if not any((img_dir / (lab.stem + ext)).exists() for ext in (".jpg", ".png")):
                errors.append(f"label without image {lab.name}")
            for line in lab.read_text().splitlines():
                parts = line.split()
                if len(parts) != 5 or not (0 <= int(parts[0]) < nc) or any(not (0 <= float(v) <= 1) for v in parts[1:]):
                    errors.append(f"bad YOLO line in {lab.name}: {line}")
                    break
        stats[f"yolo_label_files:{root.parent.name}"] = n_lab
    for gt in sorted((rel / "tracking").rglob("gt/gt.txt")) if (rel / "tracking").exists() else []:
        seq = gt.parent.parent
        info = dict(l.split("=", 1) for l in (seq / "seqinfo.ini").read_text().splitlines() if "=" in l)
        n, w, h = int(info["seqLength"]), int(info["imWidth"]), int(info["imHeight"])
        if len(list((seq / "img1").glob("*.jpg"))) != n:
            errors.append(f"{seq.name}: frame count mismatch")
        per_frame = defaultdict(set)
        for line in gt.read_text().split():
            f, tid, x, y, bw, bh, _c, _k, vis = line.split(",")
            if tid in per_frame[f]:
                errors.append(f"{seq.name}: duplicate track {tid} in frame {f}")
            per_frame[f].add(tid)
            if not (1 <= int(f) <= n) or int(x) < 0 or int(y) < 0 or int(x) + int(bw) > w or int(y) + int(bh) > h or not (0 < float(vis) <= 1):
                errors.append(f"{seq.name}: invalid MOT line {line}")
                break
        stats["tracking_sequences"] += 1
    occ = (rel / "occupancy" / "table_observations.csv")
    if occ.exists():
        stats["occupancy_rows"] = sum(1 for _ in occ.open()) - 1
    if any("synthetic" in m["source"] and m["origin"] != "synthetic" for m in manifest):
        errors.append("synthetic sample not marked synthetic")
    from . import governance
    try:
        gov = governance.release_problems(rel)
    except Exception as e:  # missing registry copy etc.
        gov = {"error": [f"{type(e).__name__}: {e}"]}
    gov_errors = [f"{k}: {m}" for k, v in gov.items() for m in v]
    if errors:
        cls = "Blocked (structural errors)"
    elif gov_errors:
        cls = "Provisional training dataset (structurally valid; governance errata recorded; human review required)"
    else:
        cls = "Provisional training dataset (structurally valid; human review required)"
    return {"structurally_valid": not errors, "errors": errors[:50], "error_count": len(errors), "warnings": warnings, "stats": dict(stats),
            "governance_valid": not gov_errors, "governance_errors": gov_errors[:50], "classification": cls}
