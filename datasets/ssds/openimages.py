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
HIERARCHY_URL = f"{GCS}/2018_04/bbox_labels_600_hierarchy.json"   # linked from factsfigures_v7.html (official 600-class hierarchy)
CC_BY_2 = {"https://creativecommons.org/licenses/by/2.0/", "http://creativecommons.org/licenses/by/2.0/"}
SPLITS = ("validation", "test")


def verified(conf: str) -> bool | None:
    """Human-verification Confidence appears as '1', '1.0', '0', '0.0' in the official files."""
    try:
        v = float(conf)
    except (TypeError, ValueError):
        return None
    return v >= 0.5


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


def acquire_hierarchy(cfg: dict, lay: Layout, budget: Budget) -> dict:
    guard_acquisition(SOURCE)
    dest = lay.path("raw") / SOURCE / "metadata" / HIERARCHY_URL.rsplit("/", 1)[-1]
    pin = cfg.get("openimages", {}).get("sha256", {}).get("bbox_hierarchy_600", "")
    r = fetch(HIERARCHY_URL, dest, budget=budget, expected_sha256=pin, timeout=cfg["budget"]["timeout_seconds"],
              retries=cfg["budget"]["retries"], max_bytes=5_000_000)
    append_jsonl(lay.path("manifests") / "downloads.jsonl", [{"source": SOURCE, "url": HIERARCHY_URL, "path": str(dest), "ok": r.ok,
        "bytes": r.bytes, "sha256": r.sha256, "attempts": r.attempts, "error": r.error, "skipped": r.skipped, "at": now(), "kind": "metadata"}])
    if not r.ok:
        raise RuntimeError(f"hierarchy: {r.error}")
    return {"bytes": r.bytes, "sha256": r.sha256, "pinned": bool(pin)}


def ancestors(lay: Layout) -> dict[str, set[str]]:
    """MID -> set of all ancestor MIDs (excluding the root 'Entity') from the official 600-class hierarchy."""
    tree = json.loads((lay.path("raw") / SOURCE / "metadata" / HIERARCHY_URL.rsplit("/", 1)[-1]).read_text())
    out: dict[str, set[str]] = defaultdict(set)

    def walk(node, chain):                 # chain None = at the root 'Entity', which is never an ancestor
        mid = node["LabelName"]
        if chain is not None:
            out[mid] |= set(chain)
        for child in node.get("Subcategory", []):
            walk(child, [] if chain is None else chain + [mid])
    walk(tree, None)
    return dict(out)


def _csv(lay: Layout, key: str):
    if key.startswith("train_"):
        import gzip
        p = lay.path("raw") / SOURCE / "metadata" / "train_filtered" / f"{key}.csv.gz"
        with gzip.open(p, "rt", encoding="utf-8", newline="") as f:
            yield from csv.DictReader(f)
        return
    p = lay.path("raw") / SOURCE / "metadata" / META[key].rsplit("/", 1)[-1]
    with open(p, newline="", encoding="utf-8") as f:
        yield from csv.reader(f) if key.startswith("classes") else csv.DictReader(f)


def available_splits(lay: Layout) -> tuple[str, ...]:
    tf = lay.path("raw") / SOURCE / "metadata" / "train_filtered"
    has_train = all((tf / f"{k}.csv.gz").exists() for k in ("train_labels", "train_images", "train_bbox"))
    return SPLITS + (("train",) if has_train else ())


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
    splits = available_splits(lay)
    for split in splits:
        for r in _csv(lay, f"{split}_images"):
            info[r["ImageID"]] = dict(r, split=split)
    labels = defaultdict(lambda: {"pos": set(), "neg": set(), "scene_pos": set(), "scene_neg": set()})
    for split in splits:
        for r in _csv(lay, f"{split}_labels"):
            mid, conf, iid = r["LabelName"], verified(r["Confidence"]), r["ImageID"]
            if conf is None:
                continue
            if mid in obj_mids:
                labels[iid]["pos" if conf else "neg"].add(obj_mids[mid])
            if mid in scene_map:
                labels[iid]["scene_pos" if conf else "scene_neg"].add(scene_map[mid])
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
    # general pool: keep every val/test image (dev/eval candidates); sample train images, preferring images that
    # verify more of our classes (meaningful combinations), seeded shuffle within each richness level
    rng = random.Random(seed)
    keep = sorted(i for i in general if info[i]["split"] != "train")
    pool = sorted(i for i in general if info[i]["split"] == "train")
    rng.shuffle(pool)
    pool.sort(key=lambda i: -len(labels[i]["pos"]))
    budget_left = max(0, max_general - len(keep))
    chosen = sorted(restaurant) + keep + sorted(pool[:budget_left])
    general = keep + pool
    counts["selected_restaurant_scene_label"] = len(restaurant)
    counts["selected_general"] = len(chosen) - len(restaurant)
    counts["eligible_general_not_selected"] = len(general) - (len(chosen) - len(restaurant))
    counts["selected_by_split"] = dict(Counter(info[i]["split"] for i in chosen))
    images = []
    for iid in chosen:
        i, l = info[iid], labels[iid]
        images.append({"image_id": iid, "split": i["split"], "url": IMAGE_URL.format(subset=i["split"], image_id=iid),
                       "licence_url": i["License"].strip(), "author": i["Author"], "author_profile": i["AuthorProfileURL"],
                       "landing_url": i["OriginalLandingURL"], "title": i["Title"], "original_md5_b64": i["OriginalMD5"],
                       "verified_pos": sorted(l["pos"]), "verified_neg": sorted(l["neg"] - l["pos"]),
                       "scene_pos": sorted(l["scene_pos"]), "scene_neg": sorted(l["scene_neg"] - l["scene_pos"])})
    sel = {"source": SOURCE, "splits": list(splits), "counts": dict(counts), "images": images, "at": now()}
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
    for split in available_splits(lay):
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


def filter_fingerprint(items) -> str:
    """Stable fingerprint of the set a row filter depends on (candidate ids, wanted MIDs)."""
    import hashlib
    return hashlib.sha256("\n".join(sorted(items)).encode()).hexdigest()


def stream_filter(url: str, dest_gz: Path, keep, *, timeout: float = 60, expected_sha256: str = "", filter_id: str = "") -> dict:
    """Stream a large official CSV once, hashing ALL bytes (provenance of the full file) and keeping only rows for
    which keep(row) is true, gzip-compressed. Nothing else is written; a failed stream leaves no partial output."""
    import gzip
    import hashlib
    import urllib.request
    if dest_gz.exists() and dest_gz.with_suffix(".meta.json").exists():
        meta = json.loads(dest_gz.with_suffix(".meta.json").read_text())
        if meta.get("url") == url and meta.get("filter_id", "") == filter_id:
            if expected_sha256 and meta.get("full_file_sha256") != expected_sha256:
                raise ValueError(f"cached filter of {url} was made from a file with sha256 {meta.get('full_file_sha256')}, pin is {expected_sha256}")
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
    meta = {"url": url, "filter_id": filter_id, "full_file_bytes": n_bytes, "full_file_sha256": digest, "rows": rows, "kept_rows": kept, "at": now()}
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
                                         lambda r, i: r[i["LabelName"]] in wanted_mids, expected_sha256=pins.get("train_labels_full", ""),
                                         filter_id="")}   # labels file predates fingerprints; its filter (MIDs only) is Confidence-independent
    import gzip
    cand = set()
    pos = defaultdict(set)
    with gzip.open(d / "train_labels.csv.gz", "rt", encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            if verified(r["Confidence"]):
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
                                        expected_sha256=pins.get("train_images_full", ""), filter_id=filter_fingerprint(cand))
    boxable = set()
    with gzip.open(d / "train_images.csv.gz", "rt", encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            boxable.add(r["ImageID"])
    out["train_bbox"] = stream_filter(TRAIN["train_bbox"], d / "train_bbox.csv.gz",
                                      lambda r, i: r[i["ImageID"]] in boxable and r[i["LabelName"]] in obj_mids,
                                      expected_sha256=pins.get("train_bbox_full", ""),
                                      filter_id=filter_fingerprint(boxable | {f"mid:{m}" for m in obj_mids}))
    out["boxable_candidates"] = len(boxable)
    return out


def ingest(lay: Layout, privacy_person_classes=("person",)) -> dict:
    """Decode-verify downloaded images and add sample records (same schema as COCO samples, plus eligibility)."""
    from .manifest import read_jsonl, sha256_file
    from .media import difficulty_tags, inspect_image
    sel = json.loads((lay.path("manifests") / f"{SOURCE}_selection.json").read_text())
    ck = Checkpoint(lay.path("checkpoints") / f"ingest_{SOURCE}.jsonl")
    done_dl = Checkpoint(lay.path("checkpoints") / f"{SOURCE}_images.jsonl")
    counts = Counter()
    batch = []
    # samples.jsonl is the source of truth: a checkpoint mark without a written record (interrupted run; marks used to be
    # written per record but records only per 200-batch) is re-ingested, never trusted.
    have = {s["sample_id"] for s in read_jsonl(lay.path("processed") / "samples.jsonl") if s.get("source") == SOURCE}
    counts["checkpoint_marks_without_record"] = sum(1 for i in sel["images"] if f"{SOURCE}:{i['split']}:{i['image_id']}" in ck
                                                    and f"{SOURCE}:{i['split']}:{i['image_id']}" not in have)

    def flush():
        append_jsonl(lay.path("processed") / "samples.jsonl", batch)
        for r in batch:
            ck.mark(r["sample_id"])
        batch.clear()

    for i in sel["images"]:
        sid = f"{SOURCE}:{i['split']}:{i['image_id']}"
        if sid in have:
            counts["already"] += 1
            continue
        if i["image_id"] not in done_dl:
            counts["not_downloaded"] += 1
            continue
        path = lay.path("raw") / SOURCE / "images" / i["split"] / f"{i['image_id']}.jpg"
        info = inspect_image(path)
        rec = {"sample_id": sid, "source": SOURCE, "source_version": "v7 (boxes v5/v6)", "split_source": i["split"], "original_id": i["image_id"],
               "path": str(path.relative_to(lay.root)), "media": "image", "origin": "real",
               "licence_name": "CC BY 2.0", "licence_url": i["licence_url"], "licence_pool": "commercial_candidate",
               "attribution": {"author": i["author"], "author_profile": i["author_profile"], "landing_url": i["landing_url"], "title": i["title"],
                               "licence": "CC BY 2.0", "dataset": "Open Images V7 (Google LLC), annotations CC BY 4.0"},
               "scene_source_labels": i["scene_pos"], "scene_source_negatives": i["scene_neg"],
               # copyright eligibility (licence_pool) is separate from privacy/publicity eligibility: a verified person
               # label means identifiable people may be present -> privacy/legal review before commercial deployment
               "eligibility": {"copyright": "commercial_candidate (CC BY 2.0, attribution required)",
                               "privacy": "review_required:person_present" if set(privacy_person_classes) & set(i["verified_pos"]) else
                                          ("no_person_verified" if "person" in i["verified_neg"] else "unknown_person_presence"),
                               "commercial_deployment": "not_approved (legal review pending)"},
               "selection": "restaurant_scene_label" if i["scene_pos"] else "dining_objects", "ingested_at": now(),
               "lineage": [{"step": "acquire", "manifest": f"{SOURCE}_selection.json"}]}
        if info.ok:
            rec.update(sha256=sha256_file(path), bytes=path.stat().st_size, width=info.width, height=info.height, image=info.dict(),
                       difficulty=difficulty_tags(info.dict()))
            issues = [] if info.exif_orientation in (1, None) else [f"exif_orientation_{info.exif_orientation}"]
        else:
            issues = [info.error]
        rec["issues"] = issues
        rec["status"] = "ok" if not issues else "quarantined"
        counts[rec["status"]] += 1
        batch.append(rec)
        if len(batch) >= 200:
            flush()
    flush()
    return dict(counts)


def class_coverage(st: dict[str, bool | None], boxed_mids: set[str], desc: dict[str, set[str]]) -> tuple[str, str]:
    """Coverage of one canonical class on one image from its member MIDs' human verifications (coverage rule v2).
    OI boxes every instance of each human-verified positive label, and its ground truth carries leaf-most labels only, so
    the instances of a positive label are boxed somewhere in its official-hierarchy subtree. Hence, per *top* member
    (no ancestor among the members):
      positive -> settled only if its whole subtree is mapped to this class (else instances may sit under an unmapped
                  label, e.g. Food -> Hamburger, and are dropped) and at least one box exists in that subtree;
      negative -> settled only if every mapped member below it is verified negative too (OI docs do not state downward
                  negative propagation, so it is not assumed);
      unverified -> not settled.
    exhaustive: every top settled and at least one positive; absent: every member verified negative; else unknown (never
    negative). Returns (state, reason) where reason explains a downgrade."""
    mids = set(st)
    if all(v is False for v in st.values()):
        return "absent", ""
    def subtree(m):
        return {m} | desc.get(m, set())
    tops = [m for m in mids if not any(m in desc.get(a, ()) for a in mids if a != m)]
    reason = ""
    for t in tops:
        if st[t] is None:
            return "unknown", ""
        if st[t] is False:
            if not all(st[m] is False for m in subtree(t) & mids):
                return "unknown", ""
            continue
        if not subtree(t) <= mids:
            return "unknown", "open_subtree"
        if not subtree(t) & boxed_mids:
            reason = "downgraded:positive_without_boxes"
    return ("unknown", reason) if reason else ("exhaustive", "")


def normalize(lay: Layout, obj_mids: dict[str, str], classes: list[str], merge_iou: float = 0.7) -> dict:
    """Canonical labels with per-image coverage; hierarchical duplicates merged within a canonical class."""
    from .manifest import read_jsonl
    from .metrics import iou
    from . import ontology
    sel = {i["image_id"]: i for i in json.loads((lay.path("manifests") / f"{SOURCE}_selection.json").read_text())["images"]}
    samples = {s["original_id"]: s for s in read_jsonl(lay.path("processed") / "samples.jsonl") if s["source"] == SOURCE and s["status"] == "ok"}
    members = defaultdict(set)
    for mid, canon in obj_mids.items():
        members[canon].add(mid)
    # human-verified label states per image and MID
    want = set(samples)
    verified_ = defaultdict(dict)
    for split in available_splits(lay):
        for r in _csv(lay, f"{split}_labels"):
            if r["ImageID"] in want and r["LabelName"] in obj_mids:
                v = verified(r["Confidence"])
                if v is not None:
                    verified_[r["ImageID"]][r["LabelName"]] = v
    raw = boxes(lay, want, obj_mids)
    anc = ancestors(lay)
    desc = defaultdict(set)                       # MID -> all hierarchy descendants
    for m, ups in anc.items():
        for a in ups:
            desc[a].add(m)
    out_path = lay.path("normalized") / f"{SOURCE}.jsonl"
    out_path.unlink(missing_ok=True)
    counts = Counter()
    recs = []
    for iid, s in sorted(samples.items()):
        W, H = s["width"], s["height"]
        boxed_mids = {b["source_label"] for b in raw.get(iid, [])}
        cov = {}
        for c in classes:
            mids = members.get(c)
            if not mids:
                cov[c] = "unknown"
                continue
            st = {m: verified_[iid].get(m) for m in mids}
            cov[c], why = class_coverage(st, boxed_mids, desc)
            if why:
                counts[f"coverage_{why}:{c}"] += 1
            counts[f"coverage:{c}:{cov[c]}"] += 1
        objs = []
        for k, b in enumerate(raw.get(iid, [])):
            x, y = b["xmin"] * W, b["ymin"] * H
            w, h = (b["xmax"] - b["xmin"]) * W, (b["ymax"] - b["ymin"]) * H
            if w < 1 or h < 1:
                counts["box_degenerate_quarantined"] += 1
                continue
            flags = [f for f, v in (("occluded", b["is_occluded"]), ("truncated", b["is_truncated"]), ("depiction", b["is_depiction"]),
                                    ("inside", b["is_inside"])) if v == "1"]
            objs.append({"id": f"{s['sample_id']}#{k}", "class": b["class"], "source_class": b["source_label"], "bbox": [x, y, w, h], "area": w * h,
                         "iscrowd": 1 if b["is_group_of"] == "1" else 0, "provenance": "source_provided", "flags": flags,
                         "source_box_origin": b["source"]})
        # merge hierarchical duplicates (e.g. Person+Man on one person) within a canonical class
        objs.sort(key=lambda o: (o["class"], o["iscrowd"], -o["area"]))
        kept = []
        for o in objs:
            dup = next((k for k in kept if k["class"] == o["class"] and k["iscrowd"] == o["iscrowd"] and iou(k["bbox"], o["bbox"]) >= merge_iou), None)
            if dup is not None:
                dup.setdefault("merged_source_classes", []).append(o["source_class"])
                counts["merged_hierarchical_duplicates"] += 1
                continue
            kept.append(o)
        for o in kept:
            counts[f"class:{o['class']}"] += 1
            if cov.get(o["class"]) != "exhaustive":
                o["flags"].append(f"class_coverage_{cov.get(o['class'])}")
        counts["normalized_labels"] += len(kept)
        recs.append({"sample_id": s["sample_id"], "width": W, "height": H, "objects": kept, "coverage": cov,
                     "crowd_regions": sum(o["iscrowd"] for o in kept), "ontology_version": ontology.load()["version"], "normalized_at": now()})
    append_jsonl(out_path, recs)
    counts["samples"] = len(recs)
    return dict(counts)


def coverage_sanity(lay: Layout) -> dict:
    """Consistency of per-image coverage against the boxes actually present, per source split and class.
    exhaustive_zero_boxes: class verified present (coverage exhaustive) but no box -> boxes are not exhaustive there;
    absent_with_boxes: class verified absent but a box exists (contradiction). Also person-coverage distribution."""
    from .manifest import read_jsonl
    split_of = {s["sample_id"]: s["split_source"] for s in read_jsonl(lay.path("processed") / "samples.jsonl") if s["source"] == SOURCE}
    tally = defaultdict(Counter)
    person = Counter()
    for r in read_jsonl(lay.path("normalized") / f"{SOURCE}.jsonl"):
        sp = split_of.get(r["sample_id"], "?")
        n = Counter(o["class"] for o in r["objects"])
        person[f"{sp}:{r['coverage'].get('person', 'unknown')}"] += 1
        for c, st in r["coverage"].items():
            t = tally[c]
            t[f"{sp}:{st}"] += 1
            if st == "exhaustive" and n[c] == 0:
                t[f"{sp}:exhaustive_zero_boxes"] += 1
            if st == "absent" and n[c] > 0:
                t[f"{sp}:absent_with_boxes"] += 1
            if st == "unknown" and n[c] > 0:
                t[f"{sp}:unknown_with_boxes"] += 1
    out = {"by_class": {c: dict(sorted(t.items())) for c, t in sorted(tally.items())}, "person_coverage": dict(sorted(person.items()))}
    write_json(lay.path("reports") / "openimages_coverage_sanity.json", out)
    return {"person_coverage": out["person_coverage"],
            "exhaustive_zero_boxes": sum(v for t in tally.values() for k, v in t.items() if k.endswith("exhaustive_zero_boxes")),
            "absent_with_boxes": sum(v for t in tally.values() for k, v in t.items() if k.endswith("absent_with_boxes"))}
