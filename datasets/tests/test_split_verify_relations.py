import math

from ssds import relations as R
from ssds import split as S
from ssds import verify as V


def test_grouped_split_pins_val2017_and_never_leaks():
    samples = [{"sample_id": f"coco2017:train2017:{i}"} for i in range(400)] + [{"sample_id": f"coco2017:val2017:{i}"} for i in range(40)]
    groups = {s["sample_id"]: s["sample_id"] for s in samples}
    for i in range(0, 40, 2):                                  # near-duplicate pairs across train ids
        groups[f"coco2017:train2017:{i + 1}"] = f"coco2017:train2017:{i}"
    out = S.assign(samples, groups, 8, {"train": .7, "val": .15, "test": .15})
    for i in range(0, 40, 2):
        assert out[f"coco2017:train2017:{i}"] == out[f"coco2017:train2017:{i + 1}"]
    for i in range(40):
        sid = f"coco2017:val2017:{i}"
        assert out[sid] == ("test" if V.half(sid) == "evaluation" else "val")
    train_share = sum(1 for k, v in out.items() if "train2017" in k and v == "train") / 400
    assert 0.6 < train_share < 0.8
    pairs = [{"a": f"coco2017:train2017:{i}", "b": f"coco2017:train2017:{i + 1}"} for i in range(0, 40, 2)]
    assert S.leakage(out, groups, pairs, samples)["ok"]
    broken = dict(out)
    broken["coco2017:train2017:1"] = "test" if out["coco2017:train2017:0"] != "test" else "train"
    assert not S.leakage(broken, groups, pairs, samples)["ok"]
    assert S.assign(samples, groups, 8, {"train": .7, "val": .15, "test": .15}) == out     # deterministic


def test_matching_metrics_and_crowd():
    refs = [{"bbox": [0, 0, 10, 10], "iscrowd": 0}, {"bbox": [50, 50, 10, 10], "iscrowd": 0}, {"bbox": [100, 0, 50, 50], "iscrowd": 1}]
    cands = [{"bbox": [0, 0, 10, 10], "score": .9}, {"bbox": [110, 10, 10, 10], "score": .8}, {"bbox": [200, 200, 5, 5], "score": .7}]
    m, fp, fn = V.match(cands, refs)
    assert len(m) == 1 and len(fp) == 1 and len(fn) == 1        # the crowd-contained candidate is ignored
    assert V.wilson(0, 0) is None
    lo, hi = V.wilson(98, 100)
    assert lo < 0.98 < hi and hi <= 1
    gt = [10, 10, 2] * 17
    assert math.isclose(V.oks(gt, gt, 100), 1.0)
    assert V.oks(gt, [20, 20, 2] * 17, 100) < 0.5


def test_thresholds_are_class_specific_and_need_support():
    ref = {"objects": [{"class": "person", "bbox": [i * 20, 0, 10, 10], "iscrowd": 0} for i in range(20)]}
    cand = {"objects": [{"class": "person", "bbox": [i * 20, 0, 10, 10], "score": .95} for i in range(20)]
            + [{"class": "person", "bbox": [500 + i * 20, 0, 10, 10], "score": .3} for i in range(10)]}
    th = V.choose_thresholds([(ref, cand)], ["person", "chair"])
    assert th["person"]["threshold"] > 0.3 and th["chair"]["rule"] == "insufficient_support"


def _kp(points):
    k = [0.0, 0.0, 0] * 17
    for i, (x, y) in points.items():
        k[3 * i:3 * i + 3] = [x, y, 2]
    return k


def test_posture_rule():
    seated = _kp({5: (50, 0), 6: (60, 0), 11: (50, 50), 12: (60, 50), 13: (90, 55), 14: (100, 55), 15: (90, 95), 16: (100, 95)})
    standing = _kp({5: (50, 0), 6: (60, 0), 11: (50, 50), 12: (60, 50), 13: (50, 95), 14: (60, 95), 15: (50, 140), 16: (60, 140)})
    assert R.posture(seated)[0] == "seated"
    assert R.posture(standing)[0] == "standing"
    assert R.posture(_kp({5: (50, 0)}))[0] == "unknown"


def test_association_and_occupancy():
    table = {"id": "t", "bbox": [100, 100, 100, 60]}
    sat = {"id": "p1", "bbox": [90, 60, 40, 80], "posture": "seated"}
    passer = {"id": "p2", "bbox": [400, 50, 40, 120], "posture": "standing"}
    rel = R.associate([sat, passer], [table])
    assert [r["subject"] for r in rel] == ["p1"]
    occ = R.occupancy([table], [sat, passer], rel, 640, 480, "exhaustive")
    assert occ[0]["observation"] == "occupied" and occ[0]["guest_count_candidate"] == 1
    assert R.occupancy([table], [], [], 640, 480, "exhaustive")[0]["observation"] == "empty"
    assert R.occupancy([table], [], [], 640, 480, "unknown")[0]["observation"] == "unknown"
    edge = {"id": "e", "bbox": [0, 100, 100, 60]}
    assert R.occupancy([edge], [], [], 640, 480, "exhaustive")[0]["observation"] == "partially_observed"
    standing_at = dict(sat, posture="standing")
    rel2 = R.associate([standing_at], [table])
    assert R.occupancy([table], [standing_at], rel2, 640, 480, "exhaustive")[0]["observation"] == "unknown"
