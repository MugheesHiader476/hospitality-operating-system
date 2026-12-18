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
