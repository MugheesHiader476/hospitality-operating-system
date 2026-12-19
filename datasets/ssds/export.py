"""Versioned, immutable dataset release. Only samples passing the licence gate are exported. Source labels, AI
candidates, heuristic derivations and synthetic labels are written to separate files and never mixed."""
from __future__ import annotations
import json
import os
import shutil
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

from . import ontology
from .config import REPO, Layout
from .licenses import DOCS, gate, source_registry
from .manifest import now, read_jsonl, sha256_file, write_json

SYN_CLASSES = ["person", "dining_table", "chair", "booth", "bench", "plate", "cup", "glass", "bowl"]


def _link(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists():
        return
    try:
        os.link(src, dst)
    except OSError:
        shutil.copy2(src, dst)


def build_time() -> str:
    """Reproducible build timestamp: SOURCE_DATE_EPOCH if set, else the HEAD commit time (same commit -> same bytes)."""
    import datetime
    epoch = os.environ.get("SOURCE_DATE_EPOCH")
    if not epoch:
        try:
            epoch = subprocess.run(["git", "-C", str(REPO), "log", "-1", "--format=%ct"], capture_output=True, text=True, timeout=10).stdout.strip()
        except Exception:
            epoch = ""
    if not epoch:
        return now()
    return datetime.datetime.fromtimestamp(int(epoch), datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _git_dirty() -> bool | None:
    try:
        return bool(subprocess.run(["git", "-C", str(REPO), "status", "--porcelain", "--", "datasets", "../docs"],
                                   capture_output=True, text=True, timeout=10).stdout.strip())
    except Exception:
        return None


def _git_commit() -> str:
    try:
        return subprocess.run(["git", "-C", str(REPO), "rev-parse", "HEAD"], capture_output=True, text=True, timeout=10).stdout.strip()
    except Exception:
        return "unknown"


def _coco_doc(cats, images, anns, desc):
    return {"info": {"description": desc, "version": "see release manifest", "date_created": build_time()},
            "licenses": [], "categories": cats, "images": images, "annotations": anns}


def build(cfg: dict, lay: Layout, version: str, split_of: dict, groups: dict, verification: dict) -> dict:
    rel = lay.path("releases") / version
    earlier = sorted(p.name for p in lay.path("releases").glob("ssds-*") if p.is_dir() and p.name != version)
    if earlier and not cfg.get("release", {}).get("relationship"):
        raise ValueError(f"earlier releases {earlier} exist: pass --relationship describing how {version} relates to them")
    if rel.exists():
        raise FileExistsError(f"release {version} exists and is immutable; choose a new version")
    tmp = lay.path("releases") / f".{version}.building"
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    reg = source_registry()
    real = [s for s in read_jsonl(lay.path("processed") / "samples.jsonl") if s["status"] == "ok"]
    syn = list(read_jsonl(lay.path("synthetic") / "images" / "samples.jsonl"))
    for s in syn:
        s.setdefault("source", "synthetic_floor_v1")
    refs = {}
    for f in sorted(lay.path("normalized").glob("coco2017_*.jsonl")):
        refs.update({r["sample_id"]: r for r in read_jsonl(f)})
    excluded, lic_rows = [], []
    kept_real, kept_syn = [], []
    for s in real + syn:
        ok, why = gate(s, reg)
        if not ok:
            excluded.append({"sample_id": s["sample_id"], "reason": why})
            continue
        if s["sample_id"] not in split_of:
            excluded.append({"sample_id": s["sample_id"], "reason": "no split assignment (exact duplicate excluded)"})
            continue
        (kept_syn if s.get("origin") == "synthetic" else kept_real).append(s)
        lic_rows.append({"sample_id": s["sample_id"], "source": s["source"], "licence": s.get("licence_name", "project-owned synthetic"),
                         "licence_pool": s["licence_pool"], "attribution": s.get("attribution")})
    real_classes = [c for c, v in ontology.coverage("coco2017").items() if v == "exhaustive"]
    counts = {"samples": {}, "objects": {}, "occupancy": {}, "keypoint_persons": {}}

    def det_export(samples, classes, origin, label_fn):
        cat_ids = {c: i + 1 for i, c in enumerate(classes)}
        cats = [{"id": cat_ids[c], "name": c, "ontology_id": ontology.class_id(c)} for c in classes]
        per_split = defaultdict(lambda: ([], []))
        for s in sorted(samples, key=lambda x: x["sample_id"]):
            sp = split_of[s["sample_id"]]
            src = lay.root / s["path"]
            name = f"{s['sample_id'].replace(':', '_')}{Path(s['path']).suffix}"
            img_rel = Path("detection") / origin / "yolo" / "images" / sp / name
            _link(src, tmp / img_rel)
            images, anns = per_split[sp]
            iid = len(images) + 1
            images.append({"id": iid, "file_name": str(img_rel), "width": s["width"], "height": s["height"], "sample_id": s["sample_id"]})
            lines = []
            for o in label_fn(s):
                if o["class"] not in cat_ids:
                    continue
                x, y, w, h = o["bbox"]
                a = {"id": len(anns) + 1, "image_id": iid, "category_id": cat_ids[o["class"]], "bbox": [round(v, 2) for v in o["bbox"]],
                     "area": o.get("area") or w * h, "iscrowd": o.get("iscrowd", 0), "provenance": o["provenance"]}
                if o.get("segmentation") is not None:
                    a["segmentation"] = o["segmentation"]
                for k in ("visible_fraction", "bbox_amodal", "posture", "role"):
                    if k in o:
                        a[k] = o[k]
                anns.append(a)
                counts["objects"][f"{origin}/{sp}/{o['class']}"] = counts["objects"].get(f"{origin}/{sp}/{o['class']}", 0) + 1
                if not o.get("iscrowd"):
                    W, H = s["width"], s["height"]
                    cx, cy = min(max((x + w / 2) / W, 0), 1), min(max((y + h / 2) / H, 0), 1)
                    lines.append(f"{cat_ids[o['class']] - 1} {cx:.6f} {cy:.6f} {min(w / W, 1):.6f} {min(h / H, 1):.6f}")
            lab = tmp / "detection" / origin / "yolo" / "labels" / sp / (Path(name).stem + ".txt")
            lab.parent.mkdir(parents=True, exist_ok=True)
            lab.write_text("\n".join(lines) + ("\n" if lines else ""))
            counts["samples"][f"{origin}/{sp}"] = counts["samples"].get(f"{origin}/{sp}", 0) + 1
        for sp, (images, anns) in per_split.items():
            write_json(tmp / "detection" / origin / f"coco_{sp}.json", _coco_doc(cats, images, anns,
                       f"SecureStore {origin} detection {sp}: {'COCO source labels (provenance source_provided)' if origin == 'real' else 'synthetic exact geometry'}"))
        yaml = [f"# SecureStore {origin} detection ({'source labels' if origin == 'real' else 'synthetic'}). Only classes with exhaustive coverage in this origin.",
                "path: .", "train: images/train", "val: images/val", "test: images/test", f"nc: {len(classes)}", "names:"] + [f"  {i}: {c}" for i, c in enumerate(classes)]
        (tmp / "detection" / origin / "yolo" / "data.yaml").write_text("\n".join(yaml) + "\n")
        return {sp: (len(i), len(a)) for sp, (i, a) in per_split.items()}

    kept_coco = [s for s in kept_real if s["source"].startswith("coco")]
    kept_oi = [s for s in kept_real if s["source"] == "openimages_v7"]
    other = [s["source"] for s in kept_real if not s["source"].startswith("coco") and s["source"] != "openimages_v7"]
    if other:
        raise ValueError(f"export has no label layout for sources {sorted(set(other))}")
    det_real = det_export(kept_coco, real_classes, "real", lambda s: refs.get(s["sample_id"], {"objects": []})["objects"])

    def federated_export(samples, classes, subdir, recs, desc, link_images=True):
        """LVIS-style federated COCO: per image neg_category_ids (verified absent), not_exhaustive_category_ids (boxes present,
        coverage unknown) and the full coverage map; classes not listed for an image are unannotated there and must be ignored."""
        cat_ids = {c: i + 1 for i, c in enumerate(classes)}
        cats = [{"id": cat_ids[c], "name": c, "ontology_id": ontology.class_id(c)} for c in classes]
        per_split = defaultdict(lambda: ([], []))
        for s in sorted(samples, key=lambda x: x["sample_id"]):
            r = recs.get(s["sample_id"])
            if r is None:
                continue
            sp = split_of[s["sample_id"]]
            name = f"{s['sample_id'].replace(':', '_')}{Path(s['path']).suffix}"
            img_rel = (Path("detection") / subdir / "images" / sp / name) if link_images else \
                      (Path("detection") / "real" / "yolo" / "images" / sp / name)
            if link_images:
                _link(lay.root / s["path"], tmp / img_rel)
            images, anns = per_split[sp]
            iid = len(images) + 1
            cov = {c: r["coverage"].get(c, "unknown") for c in classes}
            present = {o["class"] for o in r["objects"] if o["class"] in cat_ids}
            images.append({"id": iid, "file_name": str(img_rel), "width": s["width"], "height": s["height"], "sample_id": s["sample_id"],
                           "neg_category_ids": sorted(cat_ids[c] for c, v in cov.items() if v == "absent"),
                           "not_exhaustive_category_ids": sorted(cat_ids[c] for c in present if cov[c] != "exhaustive"),
                           "coverage": cov})
            for o in r["objects"]:
                if o["class"] not in cat_ids:
                    continue
                x, y, w, h = o["bbox"]
                anns.append({"id": len(anns) + 1, "image_id": iid, "category_id": cat_ids[o["class"]], "bbox": [round(v, 2) for v in o["bbox"]],
                             "area": o.get("area") or w * h, "iscrowd": o.get("iscrowd", 0), "provenance": o.get("provenance", "source_provided"),
                             "flags": o.get("flags", [])})
                k = f"{subdir}/{sp}/{o['class']}"
                counts["objects"][k] = counts["objects"].get(k, 0) + 1
            counts["samples"][f"{subdir}/{sp}"] = counts["samples"].get(f"{subdir}/{sp}", 0) + 1
        for sp, (images, anns) in per_split.items():
            write_json(tmp / "detection" / subdir / f"coco_{sp}.json", _coco_doc(cats, images, anns, f"{desc} {sp}"))
        return {sp: (len(i), len(a)) for sp, (i, a) in per_split.items()}

    oi_refs = {r["sample_id"]: r for r in read_jsonl(lay.path("normalized") / "openimages_v7.jsonl")}
    oi_classes = [c for c in ontology.classes() if c in set(ontology.source_map("openimages_v7").values())]
    det_oi = federated_export(kept_oi, oi_classes, "openimages", oi_refs,
                              "Open Images V7 human boxes (CC BY 4.0), federated per-image coverage (ontology rule v2); no YOLO export")
    lvis_refs = {r["sample_id"]: r for r in read_jsonl(lay.path("normalized") / "overlay_lvis_v1.jsonl")}
    overlay_cls = {c for r in lvis_refs.values() for c in r["coverage"]}            # classes the overlay adds (COCO keeps the rest)
    lvis_classes = [c for c in ontology.classes() if c in overlay_cls]
    det_lvis = federated_export(kept_coco, lvis_classes, "lvis_overlay", lvis_refs,
                                "LVIS v1 overlay (CC BY 4.0) on COCO images, federated per-image coverage", link_images=False)
    det_syn = det_export(kept_syn, SYN_CLASSES, "synthetic", lambda s: s["objects"])

    # keypoints (real, source labels)
    kp_split = defaultdict(lambda: ([], []))
    kept_ids = {s["sample_id"] for s in kept_real}
    for sid in sorted(s["sample_id"] for s in kept_coco):       # keypoints exist only in COCO source labels
        r = refs.get(sid)
        sp = split_of[sid]
        images, anns = kp_split[sp]
        persons = [o for o in r["objects"] if o["class"] == "person" and o.get("keypoints") is not None]
        if not persons:
            continue
        iid = len(images) + 1
        images.append({"id": iid, "sample_id": sid, "width": r["width"], "height": r["height"],
                       "file_name": f"detection/real/yolo/images/{sp}/{sid.replace(':', '_')}.jpg"})
        for o in persons:
            anns.append({"id": len(anns) + 1, "image_id": iid, "category_id": 1, "bbox": o["bbox"], "area": o.get("area"), "iscrowd": o["iscrowd"],
                         "keypoints": o["keypoints"], "num_keypoints": o.get("num_keypoints"), "provenance": "source_provided"})
        counts["keypoint_persons"][sp] = counts["keypoint_persons"].get(sp, 0) + len(persons)
    kp_cat = [{"id": 1, "name": "person", "keypoints": ["nose", "left_eye", "right_eye", "left_ear", "right_ear", "left_shoulder", "right_shoulder",
               "left_elbow", "right_elbow", "left_wrist", "right_wrist", "left_hip", "right_hip", "left_knee", "right_knee", "left_ankle", "right_ankle"],
               "skeleton": [[16, 14], [14, 12], [17, 15], [15, 13], [12, 13], [6, 12], [7, 13], [6, 7], [6, 8], [7, 9], [8, 10], [9, 11], [2, 3], [1, 2], [1, 3], [2, 4], [3, 5], [4, 6], [5, 7]]}]
    for sp, (images, anns) in kp_split.items():
        write_json(tmp / "keypoints" / "real" / f"person_keypoints_{sp}.json", _coco_doc(kp_cat, images, anns, f"COCO source keypoints {sp}"))

    # AI candidates, separately, COCO results format
    cands = {r["sample_id"]: r for r in read_jsonl(lay.path("candidates") / "rtdetr.jsonl")}
    cand_rows = defaultdict(list)
    for sid in sorted(kept_ids):
        for o in cands.get(sid, {}).get("objects", []):
            cand_rows[split_of[sid]].append({"sample_id": sid, "class": o["class"], "bbox": o["bbox"], "score": o["score"], "provenance": "ai_candidate",
                                             "model": cands[sid]["model"], "model_revision": cands[sid]["model_revision"]})
    for sp, rows in cand_rows.items():
        write_json(tmp / "candidates" / f"rtdetr_{sp}.json", {"note": "AI candidates, NOT ground truth", "candidates": rows})

    # occupancy + relations
    import pyarrow as pa
    import pyarrow.parquet as pq
    occ_rows, rel_lines = [], []
    relations = {r["sample_id"]: r for r in read_jsonl(lay.path("candidates") / "relations.jsonl")}
    for sid in sorted(kept_ids):
        r = relations.get(sid)
        if not r:
            continue
        tables = {o["id"]: o for o in refs[sid]["objects"] if o["class"] == "dining_table"}
        for o in r["from_source"]["occupancy"]:
            occ_rows.append({"sample_id": sid, "split": split_of[sid], "origin": "real", "table_ref": o["table"], "bbox": json.dumps(tables[o["table"]]["bbox"]),
                             "observation": o["observation"], "guest_count": o["guest_count_candidate"], "provenance": "heuristic_candidate",
                             "basis": "source labels + source keypoints (rule " + o["rule"] + ")", "rationale": o["rationale"]})
        rel_lines.append({"sample_id": sid, "split": split_of[sid], "origin": "real", "relations": r["from_source"]["relations"],
                          "provenance": "heuristic_candidate"})
    for s in kept_syn:
        tb = {o["id"]: o for o in s["objects"] if o["class"] == "dining_table"}
        for o in s["table_observations"]:
            occ_rows.append({"sample_id": s["sample_id"], "split": split_of[s["sample_id"]], "origin": "synthetic", "table_ref": o["table"],
                             "bbox": json.dumps(tb[o["table"]]["bbox"]), "observation": o["observation"], "guest_count": o["guests_visible"],
                             "provenance": "synthetic", "basis": "scene geometry (exact)", "rationale": f"guests_true={o['guests_true']} items={o['items_on_table']}"})
        rel_lines.append({"sample_id": s["sample_id"], "split": split_of[s["sample_id"]], "origin": "synthetic", "relations": s["relations"], "provenance": "synthetic"})
    (tmp / "occupancy").mkdir()
    pq.write_table(pa.Table.from_pylist(occ_rows), tmp / "occupancy" / "table_observations.parquet")
    with open(tmp / "occupancy" / "table_observations.csv", "w") as f:
        keys = list(occ_rows[0])
        f.write(",".join(keys) + "\n")
        for r in occ_rows:
            f.write(",".join(json.dumps(r[k]) for k in keys) + "\n")
    for r in occ_rows:
        k = f"{r['origin']}/{r['split']}/{r['observation']}"
        counts["occupancy"][k] = counts["occupancy"].get(k, 0) + 1
    (tmp / "relations").mkdir()
    with open(tmp / "relations" / "relations.jsonl", "w") as f:
        for r in rel_lines:
            f.write(json.dumps(r, sort_keys=True) + "\n")
    counts["relations"] = Counter(f"{r['origin']}/{x['relation']}" for r in rel_lines for x in r["relations"])

    # operational synthetic data (v1 and v2 scenario sets, separate directories)
    for name, dst in (("ops", "synthetic"), ("ops_v2", "synthetic_v2")):
        ops = lay.path("synthetic") / name
        if ops.exists():
            for p in ops.iterdir():
                if p.suffix in (".parquet", ".csv", ".json") or p.name == "commands.jsonl":
                    _link(p, tmp / "operations" / dst / p.name)

    # scene v2 candidates (ai_candidate, never labels)
    sc_rows = [dict(r, split=split_of[r["sample_id"]]) for r in read_jsonl(lay.path("candidates") / "scene_v2.jsonl")
               if r["sample_id"] in split_of and r["sample_id"] in {s["sample_id"] for s in kept_real}]
    if sc_rows:
        (tmp / "candidates").mkdir(exist_ok=True)
        with open(tmp / "candidates" / "scene_v2.jsonl", "w") as f:
            for r in sorted(sc_rows, key=lambda r: r["sample_id"]):
                f.write(json.dumps(r, sort_keys=True) + "\n")

    # synthetic tracking sequences (MOT) + temporal events; the whole sequence is the split unit
    trk = lay.path("synthetic") / "tracking"
    seq_split = {}
    if trk.exists():
        from .split import _bucket
        ev_rows = []
        for sd in sorted(x for x in trk.iterdir() if x.is_dir()):
            sp = _bucket(f"track|{sd.name}", cfg.get("split", {}).get("seed", 8), {"train": .7, "val": .15, "test": .15})
            seq_split[sd.name] = sp
            for f in sd.rglob("*"):
                if f.is_file():
                    _link(f, tmp / "tracking" / "synthetic" / sp / sd.name / f.relative_to(sd))
            meta = json.loads((sd / "annotations.json").read_text())
            for e in meta["events"]:
                ev_rows.append({"sequence": sd.name, "split": sp, "origin": "synthetic", "provenance": "synthetic", **e})
        (tmp / "temporal").mkdir(exist_ok=True)
        with open(tmp / "temporal" / "synthetic_events.jsonl", "w") as f:
            for r in ev_rows:
                f.write(json.dumps(r, sort_keys=True) + "\n")
        write_json(tmp / "tracking" / "split.json", seq_split)
        counts["tracking"] = {"sequences": len(seq_split), "by_split": dict(Counter(seq_split.values())), "temporal_events": len(ev_rows),
                              "events_by_type": dict(Counter(r["event"] for r in ev_rows))}

    # manifests
    allsamples = kept_real + kept_syn
    with open(tmp / "split_manifest.jsonl", "w") as f:
        for s in sorted(allsamples, key=lambda x: x["sample_id"]):
            f.write(json.dumps({"sample_id": s["sample_id"], "split": split_of[s["sample_id"]], "group": groups.get(s["sample_id"], s["sample_id"]),
                                "origin": s.get("origin", "real"), "source": s["source"], "sha256": s.get("sha256")}, sort_keys=True) + "\n")
    write_json(tmp / "license_manifest.json", {"samples": lic_rows, "excluded": excluded})
    shutil.copy2(DOCS / "DATASET_SOURCE_REGISTRY.json", tmp / "source_registry.json")
    shutil.copy2(DOCS / "DATASET_LICENSE_REGISTRY.json", tmp / "license_registry.json")
    shutil.copy2(DOCS / "DATASET_ONTOLOGY.json", tmp / "ontology.json")
    write_json(tmp / "counts.json", counts)
    cfg_snapshot = json.loads(json.dumps(cfg, default=str))
    cfg_snapshot.setdefault("release", {})["version"] = version          # the version actually built, not the config default
    write_json(tmp / "processing_config.json", {"config": cfg_snapshot, "code_commit": _git_commit(), "worktree_dirty": _git_dirty(),
               "requirements_lock_sha256": sha256_file(REPO / "requirements.lock"), "created": build_time()})
    shutil.copy2(REPO / "requirements.lock", tmp / "requirements.lock")
    shutil.copy2(REPO / "pyproject.toml", tmp / "pyproject.toml")
    models_used = set()
    for cf in sorted(lay.path("candidates").glob("*.jsonl")):
        for r in read_jsonl(cf):
            if r.get("model"):
                models_used.add(r["model"])
            break
    write_json(tmp / "provenance.json", {"models_used": sorted(models_used),"real_labels": "source_provided (COCO 2017 human annotations, CC BY 4.0; Open Images V7 human boxes, CC BY 4.0, federated coverage; LVIS v1 overlay, CC BY 4.0, federated coverage)",
               "candidates": "ai_candidate (separate files under candidates/)", "occupancy_real": "heuristic_candidate",
               "synthetic": "synthetic exact geometry", "human_verified": sum(1 for r in read_jsonl(lay.path("verified") / "labels.jsonl") if r.get("provenance") == "human_verified"),
               "verification": verification})
    prev = []
    for r in sorted(lay.path("releases").iterdir()):
        if r.is_dir() and not r.name.startswith(".") and (r / "checksums.sha256").exists():
            prev.append({"version": r.name, "checksums_sha256": sha256_file(r / "checksums.sha256")})
    write_json(tmp / "release_info.json", {"version": version, "previous_releases": prev,
               "relationship": cfg.get("release", {}).get("relationship", ""), "previous_releases_are_immutable": True})
    from . import governance
    gov = governance.release_problems(tmp)
    if any(gov.values()):
        shutil.rmtree(tmp)
        raise RuntimeError(f"governance gate failed: {gov}")
    files = sorted(p for p in tmp.rglob("*") if p.is_file())
    with open(tmp / "checksums.sha256", "w") as f:
        for p in files:
            f.write(f"{sha256_file(p)}  {p.relative_to(tmp)}\n")
    os.replace(tmp, rel)
    return {"release": str(rel), "real_samples": len(kept_real), "synthetic_samples": len(kept_syn), "excluded": len(excluded),
            "detection_real": det_real, "detection_openimages": det_oi, "detection_lvis_overlay": det_lvis, "detection_synthetic": det_syn,
            "files": len(files) + 1}
