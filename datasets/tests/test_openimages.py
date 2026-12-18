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
