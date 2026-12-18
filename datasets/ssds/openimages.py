"""Open Images V7 adapter (official Google Cloud Storage CSVs + CVDF S3 image mirror).

Licences: annotations CC BY 4.0 (Google); images are 'listed as' CC BY 2.0 and Google asks users to verify each
image, so every image's License column must equal the CC BY 2.0 URL or the image is excluded. Image-level labels
with Confidence 1/0 in the human-verified files are human positive/negative verifications; boxes exist for verified
positive boxable classes. A canonical class is 'exhaustive' in an image only if one of its source classes was
verified positive (boxed) and 'absent' if all of its source classes were verified negative; otherwise 'unknown'."""
from __future__ import annotations
import csv
import io
import json
import random
from collections import Counter, defaultdict
from pathlib import Path

from .config import Layout
from .download import fetch, fetch_many
from .licenses import guard_acquisition
from .manifest import Checkpoint, append_jsonl, now, write_json
from .storage import Budget

SOURCE = "openimages_v7"
GCS = "https://storage.googleapis.com/openimages"
META = {
    "classes_boxable": f"{GCS}/v7/oidv7-class-descriptions-boxable.csv",
    "classes_all": f"{GCS}/v7/oidv7-class-descriptions.csv",
    "validation_bbox": f"{GCS}/v5/validation-annotations-bbox.csv",
    "test_bbox": f"{GCS}/v5/test-annotations-bbox.csv",
    "validation_labels": f"{GCS}/v7/oidv7-val-annotations-human-imagelabels.csv",
    "test_labels": f"{GCS}/v7/oidv7-test-annotations-human-imagelabels.csv",
    "validation_images": f"{GCS}/2018_04/validation/validation-images-with-rotation.csv",
    "test_images": f"{GCS}/2018_04/test/test-images-with-rotation.csv",
}
IMAGE_URL = "https://open-images-dataset.s3.amazonaws.com/{subset}/{image_id}.jpg"
CC_BY_2 = {"https://creativecommons.org/licenses/by/2.0/", "http://creativecommons.org/licenses/by/2.0/"}
SPLITS = ("validation", "test")


def acquire_metadata(cfg: dict, lay: Layout, budget: Budget) -> dict:
    guard_acquisition(SOURCE)
    pins = cfg.get("openimages", {}).get("sha256", {})
    out = {}
    for key, url in META.items():
        dest = lay.path("raw") / SOURCE / "metadata" / url.rsplit("/", 1)[-1]
        r = fetch(url, dest, budget=budget, expected_sha256=pins.get(key, ""), timeout=cfg["budget"]["timeout_seconds"],
                  retries=cfg["budget"]["retries"], max_bytes=200_000_000)
        append_jsonl(lay.path("manifests") / "downloads.jsonl", [{"source": SOURCE, "url": url, "path": str(dest), "ok": r.ok, "bytes": r.bytes,
            "sha256": r.sha256, "attempts": r.attempts, "error": r.error, "skipped": r.skipped, "at": now(), "kind": "metadata"}])
        if not r.ok:
            raise RuntimeError(f"{key}: {r.error}")
        out[key] = {"bytes": r.bytes, "sha256": r.sha256, "pinned": bool(pins.get(key))}
    return out


def _csv(lay: Layout, key: str):
    p = lay.path("raw") / SOURCE / "metadata" / META[key].rsplit("/", 1)[-1]
    with open(p, newline="", encoding="utf-8") as f:
        yield from csv.reader(f) if key.startswith("classes") else csv.DictReader(f)


def class_names(lay: Layout) -> dict[str, str]:
    names = {mid: name for mid, name in _csv(lay, "classes_all")}
    names.update({mid: name for mid, name in _csv(lay, "classes_boxable")})
    return names


def mapping(lay: Layout, source_map: dict[str, str]) -> tuple[dict[str, str], list[str]]:
    """Display-name mapping from the ontology -> MID mapping, failing loudly on names that do not exist."""
    by_name = defaultdict(list)
    for mid, name in _csv(lay, "classes_boxable"):
        by_name[name].append(mid)
    mids, missing = {}, []
    for name, canon in source_map.items():
        if name in by_name:
            for m in by_name[name]:
                mids[m] = canon
        else:
            missing.append(name)
    return mids, missing


def scene_mids(lay: Layout, scene_map: dict[str, str]) -> tuple[dict[str, str], list[str]]:
    by_name = defaultdict(list)
    for mid, name in _csv(lay, "classes_all"):
        by_name[name].append(mid)
    out, missing = {}, []
    for name, scene in scene_map.items():
        if name in by_name:
            for m in by_name[name]:
                out[m] = scene
        else:
            missing.append(name)
    return out, missing


def select(lay: Layout, obj_mids: dict[str, str], scene_map: dict[str, str], max_general: int, seed: int) -> dict:
    """Choose images: every eligible image with a human-verified restaurant-type scene label, plus a seeded sample
    of dining-relevant images (verified person + table/chair + dining object). Records exclusions with reasons."""
    counts = Counter()
    info = {}
    for split in SPLITS:
        for r in _csv(lay, f"{split}_images"):
            info[r["ImageID"]] = dict(r, split=split)
    labels = defaultdict(lambda: {"pos": set(), "neg": set(), "scene_pos": set(), "scene_neg": set()})
    for split in SPLITS:
        for r in _csv(lay, f"{split}_labels"):
            mid, conf, iid = r["LabelName"], r["Confidence"], r["ImageID"]
            if mid in obj_mids:
                labels[iid]["pos" if conf == "1" else "neg"].add(obj_mids[mid])
            if mid in scene_map:
                labels[iid]["scene_pos" if conf == "1" else "scene_neg"].add(scene_map[mid])
    dining_objs = {"plate", "bowl", "cup", "glass", "bottle", "cutlery", "food_item", "tray", "food_container"}
    restaurant, general = [], []
    for iid, l in labels.items():
        i = info.get(iid)
        if i is None:
            counts["excluded:no_image_info"] += 1
            continue
        scene = sorted(l["scene_pos"])
        relevant = bool(scene) or ("person" in l["pos"] and l["pos"] & {"dining_table", "chair", "bench", "booth"} and l["pos"] & dining_objs) \
            or (l["pos"] & {"dining_table"} and l["pos"] & dining_objs)
        if not relevant:
            continue
        counts["relevant"] += 1
        if i["License"].strip() not in CC_BY_2:
            counts[f"excluded:licence:{i['License'].strip() or 'empty'}"] += 1
            continue
        rot = (i.get("Rotation") or "").strip()
        if rot not in ("0", "0.0"):
            counts[f"excluded:rotation:{rot or 'missing'}"] += 1
            continue
        (restaurant if scene else general).append(iid)
    rng = random.Random(seed)
    general.sort()
    rng.shuffle(general)
    chosen = sorted(restaurant) + sorted(general[:max_general])
    counts["selected_restaurant_scene_label"] = len(restaurant)
    counts["selected_general"] = min(len(general), max_general)
    counts["eligible_general_not_selected"] = max(0, len(general) - max_general)
    images = []
    for iid in chosen:
        i, l = info[iid], labels[iid]
        images.append({"image_id": iid, "split": i["split"], "url": IMAGE_URL.format(subset=i["split"], image_id=iid),
                       "licence_url": i["License"].strip(), "author": i["Author"], "author_profile": i["AuthorProfileURL"],
                       "landing_url": i["OriginalLandingURL"], "title": i["Title"], "original_md5_b64": i["OriginalMD5"],
                       "verified_pos": sorted(l["pos"]), "verified_neg": sorted(l["neg"] - l["pos"]),
                       "scene_pos": sorted(l["scene_pos"]), "scene_neg": sorted(l["scene_neg"] - l["scene_pos"])})
    sel = {"source": SOURCE, "splits": list(SPLITS), "counts": dict(counts), "images": images, "at": now()}
    write_json(lay.path("manifests") / f"{SOURCE}_selection.json", sel)
    return dict(counts)


def acquire_images(cfg: dict, lay: Layout, budget: Budget) -> dict:
    guard_acquisition(SOURCE)
    sel = json.loads((lay.path("manifests") / f"{SOURCE}_selection.json").read_text())
    ck = Checkpoint(lay.path("checkpoints") / f"{SOURCE}_images.jsonl")
    todo = [i for i in sel["images"] if i["image_id"] not in ck]
    jobs = [(i["url"], lay.path("raw") / SOURCE / "images" / i["split"] / f"{i['image_id']}.jpg") for i in todo]
    by_url = {i["url"]: i for i in todo}
    ok = fail = 0
    failures = Counter()
    for start in range(0, len(jobs), 500):                       # chunks keep progress durable and memory bounded
        results = fetch_many(jobs[start:start + 500], concurrency=cfg["budget"]["concurrency"], budget=budget,
                             timeout=cfg["budget"]["timeout_seconds"], retries=cfg["budget"]["retries"], max_bytes=40_000_000)
        recs = []
        for r in results:
            i = by_url[r.url]
            recs.append({"source": SOURCE, "url": r.url, "path": str(r.path), "ok": r.ok, "bytes": r.bytes, "sha256": r.sha256,
                         "attempts": r.attempts, "error": r.error, "skipped": r.skipped, "at": now(), "kind": "image"})
            if r.ok:
                ok += 1
                ck.mark(i["image_id"], sha256=r.sha256, bytes=r.bytes)
            else:
                fail += 1
                failures[r.error[:60]] += 1
        append_jsonl(lay.path("manifests") / "downloads.jsonl", recs)
    return {"requested": len(sel["images"]), "already_done": len(sel["images"]) - len(todo), "downloaded": ok, "failed": fail,
            "failure_reasons": dict(failures)}


def boxes(lay: Layout, wanted: set[str], obj_mids: dict[str, str]) -> dict[str, list[dict]]:
    """Source boxes (normalised coords) for the selected images, verbatim attributes kept."""
    out = defaultdict(list)
    for split in SPLITS:
        for r in _csv(lay, f"{split}_bbox"):
            if r["ImageID"] in wanted and r["LabelName"] in obj_mids:
                out[r["ImageID"]].append({"source_label": r["LabelName"], "class": obj_mids[r["LabelName"]],
                    "xmin": float(r["XMin"]), "xmax": float(r["XMax"]), "ymin": float(r["YMin"]), "ymax": float(r["YMax"]),
                    "is_occluded": r["IsOccluded"], "is_truncated": r["IsTruncated"], "is_group_of": r["IsGroupOf"],
                    "is_depiction": r["IsDepiction"], "is_inside": r["IsInside"], "source": r["Source"]})
    return out


TRAIN = {
    "train_labels": f"{GCS}/v7/oidv7-train-annotations-human-imagelabels.csv",
    "train_images": f"{GCS}/2018_04/train/train-images-boxable-with-rotation.csv",
    "train_bbox": f"{GCS}/v6/oidv6-train-annotations-bbox.csv",
}


def stream_filter(url: str, dest_gz: Path, keep, *, timeout: float = 60, expected_sha256: str = "") -> dict:
    """Stream a large official CSV once, hashing ALL bytes (provenance of the full file) and keeping only rows for
    which keep(row) is true, gzip-compressed. Nothing else is written; a failed stream leaves no partial output."""
    import gzip
    import hashlib
    import urllib.request
    if dest_gz.exists() and dest_gz.with_suffix(".meta.json").exists():
        meta = json.loads(dest_gz.with_suffix(".meta.json").read_text())
        if meta.get("url") == url:
            return dict(meta, skipped=True)
    h = hashlib.sha256()
    n_bytes = rows = kept = 0
    tmp = dest_gz.with_suffix(".part")
    dest_gz.parent.mkdir(parents=True, exist_ok=True)

    class Hashing(io.RawIOBase):
        def __init__(self, resp):
            self.resp = resp

        def readable(self):
            return True

        def readinto(self, b):
            nonlocal n_bytes
            data = self.resp.read(len(b))
            h.update(data)
            n_bytes += len(data)
            b[:len(data)] = data
            return len(data)

    with urllib.request.urlopen(url, timeout=timeout) as resp:
        text = io.TextIOWrapper(io.BufferedReader(Hashing(resp), 1 << 20), encoding="utf-8", newline="")
        reader = csv.reader(text)
        header = next(reader)
        with gzip.open(tmp, "wt", encoding="utf-8", newline="") as out:
            w = csv.writer(out)
            w.writerow(header)
            idx = {k: i for i, k in enumerate(header)}
            for row in reader:
                rows += 1
                if keep(row, idx):
                    w.writerow(row)
                    kept += 1
    digest = h.hexdigest()
    if expected_sha256 and digest != expected_sha256:
        tmp.unlink(missing_ok=True)
        raise RuntimeError(f"sha256 mismatch for {url}: {digest}")
    tmp.rename(dest_gz)
    meta = {"url": url, "full_file_bytes": n_bytes, "full_file_sha256": digest, "rows": rows, "kept_rows": kept, "at": now()}
    write_json(dest_gz.with_suffix(".meta.json"), meta)
    return meta


def acquire_train_metadata(cfg: dict, lay: Layout, obj_mids: dict[str, str], scene_mids_: dict[str, str],
                           restaurant_scene_mids: set[str]) -> dict:
    """Three sequential streams: labels (relevant MIDs) -> boxable image info (candidate images) -> boxes."""
    guard_acquisition(SOURCE)
    d = lay.path("raw") / SOURCE / "metadata" / "train_filtered"
    pins = cfg.get("openimages", {}).get("sha256", {})
    wanted_mids = set(obj_mids) | set(scene_mids_)
    out = {"train_labels": stream_filter(TRAIN["train_labels"], d / "train_labels.csv.gz",
                                         lambda r, i: r[i["LabelName"]] in wanted_mids, expected_sha256=pins.get("train_labels_full", ""))}
    import gzip
    cand = set()
    pos = defaultdict(set)
    with gzip.open(d / "train_labels.csv.gz", "rt", encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            if r["Confidence"] == "1":
                m = r["LabelName"]
                if m in obj_mids:
                    pos[r["ImageID"]].add(obj_mids[m])
                elif m in restaurant_scene_mids:
                    pos[r["ImageID"]].add("scene")
    dining = {"plate", "bowl", "cup", "glass", "bottle", "cutlery", "food_item", "tray"}
    for iid, s in pos.items():
        if "scene" in s or ("person" in s and s & {"dining_table", "chair", "bench"} and s & dining) or ("dining_table" in s and s & dining):
            cand.add(iid)
    del pos
    out["candidates_after_labels"] = len(cand)
    out["train_images"] = stream_filter(TRAIN["train_images"], d / "train_images.csv.gz", lambda r, i: r[i["ImageID"]] in cand,
                                        expected_sha256=pins.get("train_images_full", ""))
    boxable = set()
    with gzip.open(d / "train_images.csv.gz", "rt", encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            boxable.add(r["ImageID"])
    out["train_bbox"] = stream_filter(TRAIN["train_bbox"], d / "train_bbox.csv.gz",
                                      lambda r, i: r[i["ImageID"]] in boxable and r[i["LabelName"]] in obj_mids,
                                      expected_sha256=pins.get("train_bbox_full", ""))
    out["boxable_candidates"] = len(boxable)
    return out
