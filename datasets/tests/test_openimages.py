import csv

from ssds import openimages as OI


def test_verified_parses_all_official_forms():
    assert OI.verified("1") is True and OI.verified("1.0") is True
    assert OI.verified("0") is False and OI.verified("0.0") is False
    assert OI.verified("") is None and OI.verified("x") is None and OI.verified(None) is None


def _write(path, header, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def test_select_counts_decimal_confidence_as_positive(tmp_path):
    from ssds.config import Layout
    lay = Layout(root=tmp_path)
    md = lay.path("raw") / OI.SOURCE / "metadata"
    lic = "https://creativecommons.org/licenses/by/2.0/"
    for split in OI.SPLITS:
        _write(md / OI.META[f"{split}_images"].rsplit("/", 1)[-1],
               ["ImageID", "Subset", "OriginalURL", "OriginalLandingURL", "License", "AuthorProfileURL", "Author", "Title", "OriginalSize", "OriginalMD5", "Thumbnail300KURL", "Rotation"],
               [[f"{split}1", split, "u", "l", lic, "a", "au", "t", "1", "md5", "", "0.0"]])
        # person/table/plate verified with decimal "1.0"; restaurant scene with "1.0"
        _write(md / OI.META[f"{split}_labels"].rsplit("/", 1)[-1], ["ImageID", "Source", "LabelName", "Confidence"],
               [[f"{split}1", "verification", m, "1.0"] for m in ("/m/p", "/m/t", "/m/pl", "/m/r")])
    import json
    counts = OI.select(lay, {"/m/p": "person", "/m/t": "dining_table", "/m/pl": "plate"}, {"/m/r": "restaurant_dining"}, max_general=10, seed=1)
    assert counts["relevant"] == 2
    sel = json.loads((lay.path("manifests") / f"{OI.SOURCE}_selection.json").read_text())
    imgs = {i["image_id"]: i for i in sel["images"]}
    assert set(imgs) == {"validation1", "test1"}
    assert set(imgs["validation1"]["verified_pos"]) == {"person", "dining_table", "plate"} and not imgs["validation1"]["verified_neg"]
    assert imgs["validation1"]["scene_pos"] == ["restaurant_dining"]


def test_stream_filter_cache_is_keyed_by_filter(tmp_path):
    import hashlib
    src = tmp_path / "src.csv"
    src.write_text("ImageID,X\na,1\nb,2\nc,3\n")
    url = src.as_uri()
    dest = tmp_path / "out" / "f.csv.gz"
    sha = hashlib.sha256(src.read_bytes()).hexdigest()
    r1 = OI.stream_filter(url, dest, lambda r, i: r[i["ImageID"]] in {"a"}, expected_sha256=sha, filter_id=OI.filter_fingerprint({"a"}))
    assert r1["kept_rows"] == 1 and r1["full_file_sha256"] == sha and not r1.get("skipped")
    same = OI.stream_filter(url, dest, lambda r, i: r[i["ImageID"]] in {"a"}, filter_id=OI.filter_fingerprint({"a"}))
    assert same.get("skipped")
    # a different candidate set must NOT reuse the cached output (the P8A.2 stale-cache defect)
    r2 = OI.stream_filter(url, dest, lambda r, i: r[i["ImageID"]] in {"a", "b"}, filter_id=OI.filter_fingerprint({"a", "b"}))
    assert not r2.get("skipped") and r2["kept_rows"] == 2
    import pytest
    with pytest.raises(ValueError):
        OI.stream_filter(url, dest, lambda r, i: True, expected_sha256="0" * 64, filter_id=OI.filter_fingerprint({"a", "b"}))


def test_ingest_reingests_checkpoint_marks_without_records(tmp_path):
    """Regression: an interrupted ingest left checkpoint marks for samples whose records were never written
    (marks per record, records per 200-batch). Records are the source of truth; marks follow the flush."""
    import json
    from PIL import Image
    from ssds.config import Layout
    from ssds.manifest import Checkpoint, read_jsonl
    lay = Layout(root=tmp_path)
    imgs = []
    for k in range(3):
        iid = f"img{k}"
        p = lay.path("raw") / OI.SOURCE / "images" / "train" / f"{iid}.jpg"
        p.parent.mkdir(parents=True, exist_ok=True)
        Image.new("RGB", (32, 24), (k * 40, 10, 10)).save(p)
        Checkpoint(lay.path("checkpoints") / f"{OI.SOURCE}_images.jsonl").mark(iid)
        imgs.append({"image_id": iid, "split": "train", "licence_url": "l", "author": "a", "author_profile": "ap", "landing_url": "lu",
                     "title": "t", "scene_pos": [], "scene_neg": [], "verified_pos": ["person"], "verified_neg": []})
    lay.path("manifests").mkdir(parents=True, exist_ok=True)
    (lay.path("manifests") / f"{OI.SOURCE}_selection.json").write_text(json.dumps({"images": imgs}))
    # simulate the interrupted state: img0 recorded + marked, img1 marked but never recorded
    OI.ingest(lay)
    recs = [r for r in read_jsonl(lay.path("processed") / "samples.jsonl")]
    keep = [r for r in recs if r["original_id"] == "img0"]
    (lay.path("processed") / "samples.jsonl").write_text("".join(json.dumps(r) + "\n" for r in keep))
    out = OI.ingest(lay)
    assert out["checkpoint_marks_without_record"] == 2 and out["ok"] == 2
    ids = [r["original_id"] for r in read_jsonl(lay.path("processed") / "samples.jsonl")]
    assert sorted(ids) == ["img0", "img1", "img2"]
    assert OI.ingest(lay).get("ok", 0) == 0                      # idempotent


def test_normalize_positive_without_boxes_is_not_exhaustive(tmp_path):
    """Regression: image-level verified positives without any box were marked 'exhaustive' (2,426 OI image-class pairs,
    mostly Bottle). 'positives boxed' is part of the coverage definition -> unknown, never a negative."""
    import json
    from ssds.config import Layout
    from ssds.manifest import append_jsonl, read_jsonl
    lay = Layout(root=tmp_path)
    md = lay.path("raw") / OI.SOURCE / "metadata"
    bh = ["ImageID", "Source", "LabelName", "Confidence", "XMin", "XMax", "YMin", "YMax", "IsOccluded", "IsTruncated", "IsGroupOf", "IsDepiction", "IsInside"]
    for split in OI.SPLITS:
        rows = [] if split == "test" else [
            ["v1", "verification", "/m/c", "1"], ["v1", "verification", "/m/b", "1"], ["v1", "verification", "/m/n", "0"]]
        _write(md / OI.META[f"{split}_labels"].rsplit("/", 1)[-1], ["ImageID", "Source", "LabelName", "Confidence"], rows)
        boxes = [] if split == "test" else [["v1", "xclick", "/m/c", "1", "0.1", "0.5", "0.1", "0.5", "0", "0", "0", "0", "0"]]
        _write(md / OI.META[f"{split}_bbox"].rsplit("/", 1)[-1], bh, boxes)
    (md / OI.HIERARCHY_URL.rsplit("/", 1)[-1]).write_text(json.dumps({"LabelName": "/m/root", "Subcategory": [
        {"LabelName": "/m/c"}, {"LabelName": "/m/b"}, {"LabelName": "/m/n"}]}))
    lay.path("manifests").mkdir(parents=True, exist_ok=True)
    (lay.path("manifests") / f"{OI.SOURCE}_selection.json").write_text(json.dumps({"images": [{"image_id": "v1", "split": "validation"}]}))
    append_jsonl(lay.path("processed") / "samples.jsonl", [{"sample_id": f"{OI.SOURCE}:validation:v1", "source": OI.SOURCE,
                                                             "original_id": "v1", "status": "ok", "width": 100, "height": 100}])
    out = OI.normalize(lay, {"/m/c": "cup", "/m/b": "bottle", "/m/n": "plate"}, ["cup", "bottle", "plate", "tray"])
    rec = next(read_jsonl(lay.path("normalized") / f"{OI.SOURCE}.jsonl"))
    assert rec["coverage"] == {"cup": "exhaustive", "bottle": "unknown", "plate": "absent", "tray": "unknown"}
    assert out["coverage_downgraded:positive_without_boxes:bottle"] == 1


def test_class_coverage_rule_v2_hierarchy():
    """Person-like closed subtree: a boxed positive top covers unverified children (leaf-most GT boxes);
    an open subtree (Food -> unmapped Hamburger) falls back to rule v1; negatives are not propagated downward."""
    desc = {"P": {"M", "W"}, "F": {"Z", "H"}}
    assert OI.class_coverage({"P": True, "M": None, "W": None}, {"M"}, desc) == ("exhaustive", "")      # boxes only as Man
    assert OI.class_coverage({"P": True, "M": None, "W": None}, set(), desc)[0] == "unknown"           # positive, no box
    assert OI.class_coverage({"P": False, "M": None, "W": None}, set(), desc)[0] == "unknown"          # no downward negatives
    assert OI.class_coverage({"P": False, "M": False, "W": False}, set(), desc) == ("absent", "")
    assert OI.class_coverage({"P": None, "M": True, "W": True}, {"M", "W"}, desc)[0] == "unknown"      # top unverified
    # open subtree: H (Hamburger) is not a member -> F positive cannot vouch; v1 needs all members verified
    assert OI.class_coverage({"F": True, "Z": None}, {"Z"}, desc) == ("unknown", "open_subtree")
    assert OI.class_coverage({"F": True, "Z": True}, {"Z"}, desc) == ("unknown", "open_subtree")       # Hamburger boxes dropped
    assert OI.class_coverage({"F": False, "Z": False}, set(), desc) == ("absent", "")
    assert OI.class_coverage({"P": True, "M": True, "W": False}, set(), desc) == ("unknown", "downgraded:positive_without_boxes")
    # siblings (Plate/Platter): each is a top and must be settled on its own
    assert OI.class_coverage({"A": True, "B": None}, {"A"}, {}) == ("unknown", "")
    assert OI.class_coverage({"A": True, "B": False}, {"A"}, {}) == ("exhaustive", "")
