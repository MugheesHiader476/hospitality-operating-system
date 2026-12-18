import json

import pytest

from ssds import export, split as S, synthetic_images as SI
from ssds.audit import audit_release
from ssds.dedup import group
from ssds.manifest import append_jsonl, sha256_file
from ssds.media import inspect_image
from conftest import jpeg


def _mini(lay):
    real = []
    for i in range(4):
        p = jpeg(lay.root / "raw" / "coco2017" / "images" / "train2017" / f"{i:012d}.jpg", 64, 48, seed=i)
        info = inspect_image(p)
        real.append({"sample_id": f"coco2017:train2017:{i}", "source": "coco2017", "origin": "real", "split_source": "train2017",
                     "path": str(p.relative_to(lay.root)), "media": "image", "width": 64, "height": 48, "sha256": sha256_file(p),
                     "image": info.dict(), "status": "ok", "licence_pool": "commercial_candidate" if i < 3 else "sharealike_restricted",
                     "licence_name": "Attribution License", "attribution": {"flickr_url": "http://example.invalid"}})
    append_jsonl(lay.path("processed") / "samples.jsonl", real)
    norm = [{"sample_id": s["sample_id"], "width": 64, "height": 48, "coverage": {"person": "exhaustive"},
             "objects": [{"id": f"{s['sample_id']}#1", "class": "person", "bbox": [5, 5, 20, 30], "area": 600, "iscrowd": 0, "provenance": "source_provided",
                          "keypoints": [10, 10, 2] * 17, "num_keypoints": 17},
                         {"id": f"{s['sample_id']}#2", "class": "dining_table", "bbox": [20, 25, 40, 20], "area": 800, "iscrowd": 0, "provenance": "source_provided"}]}
            for s in real]
    append_jsonl(lay.path("normalized") / "coco2017_train2017.jsonl", norm)
    append_jsonl(lay.path("candidates") / "rtdetr.jsonl", [{"sample_id": s["sample_id"], "model": "PekingU/rtdetr_r50vd", "model_revision": "df939e661d8c52e80608d1ec566561aabd25a4e7",
                 "objects": [{"class": "person", "bbox": [5, 5, 20, 30], "score": .9}]} for s in real])
    from ssds import relations as R
    append_jsonl(lay.path("candidates") / "relations.jsonl", [{"sample_id": n["sample_id"], "from_source": {
        "persons": [], "relations": [], "occupancy": R.occupancy([o for o in n["objects"] if o["class"] == "dining_table"], [], [], 64, 48, "exhaustive")},
        "from_candidates": {"occupancy": []}} for n in norm])
    syn = []
    for seed in (1, 2):
        r = SI.render(seed, lay.path("synthetic") / "images")
        r.update(sha256=sha256_file(lay.root / r["path"]), image=inspect_image(lay.root / r["path"]).dict(), media="image")
        syn.append(r)
    append_jsonl(lay.path("synthetic") / "images" / "samples.jsonl", syn)
    from ssds import synthetic_video as V
    V.sequence(300002, lay.path("synthetic") / "tracking", 4)
    d = group([s for s in real] + syn)
    split_of = S.assign(real[:3], d["groups"], 8, {"train": .7, "val": .15, "test": .15})
    split_of.update(S.assign(syn, d["groups"], 8, {"train": .7, "val": .15, "test": .15}))
    split_of["coco2017:train2017:3"] = "train"                 # gate must still exclude it (share-alike pool)
    return split_of, d


def test_release_build_audit_tamper_and_immutability(lay):
    split_of, d = _mini(lay)
    cfg = {"paths": {"root": str(lay.root)}}
    r = export.build(cfg, lay, "t-1", split_of, d["groups"], {"note": "test"})
    assert r["real_samples"] == 3 and r["synthetic_samples"] == 2 and r["excluded"] == 1
    rel = lay.path("releases") / "t-1"
    lic = json.loads((rel / "license_manifest.json").read_text())
    assert lic["excluded"][0]["sample_id"] == "coco2017:train2017:3"
    a = audit_release(rel)
    assert a["structurally_valid"], a["errors"]
    assert a["stats"]["tracking_sequences"] == 1 and (rel / "temporal" / "synthetic_events.jsonl").exists()
    with pytest.raises(FileExistsError):
        export.build(cfg, lay, "t-1", split_of, d["groups"], {})
    yolo = next((rel / "detection" / "real" / "yolo" / "labels").rglob("*.txt"))
    yolo.write_text("0 0.5 0.5 1.5 0.2\n")
    a2 = audit_release(rel)
    assert not a2["structurally_valid"] and any("checksum" in e for e in a2["errors"]) and any("bad YOLO" in e for e in a2["errors"])



def test_export_gate_refuses_unregistered_model(lay):
    split_of, d = _mini(lay)
    append_jsonl(lay.path("candidates") / "zz_unknown.jsonl", [{"sample_id": "x", "model": "someone/unlicensed-model", "objects": []}])
    with pytest.raises(RuntimeError, match="governance gate failed"):
        export.build({"paths": {"root": str(lay.root)}}, lay, "t-gov", split_of, d["groups"], {"note": "test"})
    assert not (lay.path("releases") / "t-gov").exists()
    assert not list(lay.path("releases").glob(".t-gov*"))     # temp build removed
