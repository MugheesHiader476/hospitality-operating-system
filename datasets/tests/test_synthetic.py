import copy
import hashlib

import numpy as np
from PIL import Image

from ssds import synthetic_images as SI
from ssds import synthetic_ops as SO


def test_render_is_deterministic_and_exact(tmp_path):
    a = SI.render(123, tmp_path / "a")
    b = SI.render(123, tmp_path / "b")
    ha = hashlib.sha256((tmp_path / "a" / "syn_000123.png").read_bytes()).hexdigest()
    hb = hashlib.sha256((tmp_path / "b" / "syn_000123.png").read_bytes()).hexdigest()
    assert ha == hb and a["objects"] == b["objects"]
    mask = np.asarray(Image.open(tmp_path / "a" / "syn_000123_mask.png"))
    ids = {o["id"] for o in a["objects"]}
    for o in a["objects"]:
        x, y, w, h = o["bbox"]
        assert 0 <= x and 0 <= y and x + w <= SI.W and y + h <= SI.H and 0 < o["visible_fraction"] <= 1
        oid = int(o["id"].split("#")[1])
        ys, xs = np.nonzero(mask == oid)
        assert (xs.min(), ys.min(), xs.max() - xs.min() + 1, ys.max() - ys.min() + 1) == tuple(o["bbox"])     # box == visible mask extent
        assert o["provenance"] == "synthetic"
    for r in a["relations"]:
        assert r["subject"] in ids and r["object"] in ids
    for t in a["table_observations"]:
        assert t["observation"] in ("occupied", "empty", "partially_observed", "obstructed")
        if t["observation"] == "occupied":
            assert t["guests_visible"] >= 1
        if t["observation"] == "obstructed":
            assert t["guests_true"] >= 1 and t["guests_visible"] == 0


def test_layout_document_shape():
    import random
    layout, _, _ = SI.generate_layout(random.Random(5))
    assert layout["unit"] == "cm" and layout["width"] >= 100
    for e in layout["elements"]:
        assert e["type"] in ("table", "chair") and e["w"] > 0 and 0 <= e["rotation"] < 360 and e["shape"] in ("rect", "round")


def _run(n=300, seed=3):
    events, commands = [], []
    for branch, t in ((1, 10), (2, 12)):
        sim = SO.Sim(seed, branch, t)
        d = 0
        while sim.ids["session"] < n // 2 and d < 50:
            sim.day(d, n // 2)
            d += 1
        while sim.q:
            tt, _, fn, a = __import__("heapq").heappop(sim.q)
            if fn in (sim.arrival, sim.arrival_retry):
                continue
            fn(tt, *a)
        events += sim.events
        commands += sim.commands
    return events, commands


def test_ops_valid_and_deterministic():
    e1, c1 = _run()
    e2, c2 = _run()
    assert e1 == e2 and c1 == c2
    assert SO.check_invariants(e1, c1) == []
    types = {e["type"] for e in e1}
    for t in ("restaurant.waitlist_joined", "restaurant.reservation_noshow", "restaurant.order_item_cancelled", "restaurant.table_ready"):
        assert t in types


def test_invariant_checker_catches_violations():
    e, c = _run(120)
    # 1. double seating at a busy table
    first = next(x for x in e if x["type"] == "restaurant.table_assigned")
    bad = e + [dict(first, t=first["t"] + 0.01, session=99999)]
    assert any("busy" in v for v in SO.check_invariants(bad, c))
    # 2. line served before it was ready
    bad = copy.deepcopy(e)
    i = next(k for k, x in enumerate(bad) if x["type"] == "restaurant.kitchen_ready")
    j = next(k for k, x in enumerate(bad) if x["type"] == "restaurant.item_served" and x["line"] == bad[i]["line"])
    bad[j]["t"] = bad[i]["t"] - 5
    assert any("line order" in v or "departed before" in v for v in SO.check_invariants(bad, c))
    # 3. table marked ready without cleaning
    bad = copy.deepcopy(e)
    bad = [x for x in bad if not (x["type"] == "restaurant.table_cleaning")]
    assert any("ready from" in v for v in SO.check_invariants(bad, c))
    # 4. session closed without a settled bill
    bad = [x for x in copy.deepcopy(e) if x["type"] != "restaurant.bill_settled"]
    assert any("unsettled" in v for v in SO.check_invariants(bad, c))


def test_tracking_sequence_exact_and_valid(tmp_path):
    import json
    from ssds import synthetic_video as V
    r = V.sequence(300001, tmp_path, 10)
    d = tmp_path / r["sequence"]
    meta = json.loads((d / "annotations.json").read_text())
    gt = (d / "gt" / "gt.txt").read_text().splitlines()
    assert V.check_sequence(meta, gt) == []
    assert len(list((d / "img1").glob("*.jpg"))) == 10 and "frameRate=2" in (d / "seqinfo.ini").read_text()
    ids_by_frame = {}
    for line in gt:
        f, t = line.split(",")[:2]
        ids_by_frame.setdefault(int(f), set()).add(int(t))
    assert all(len(v) == len(set(v)) for v in ids_by_frame.values())
    for e in meta["events"]:
        assert e["end_s"] <= meta["duration_s"] and e["event"] in ("staff_approach", "staff_table_interaction", "food_delivery", "arrival", "seating", "customer_departure")
    bad = dict(meta, events=[dict(meta["events"][0], end_s=-1.0)])
    assert V.check_sequence(bad, gt)
    r2 = V.sequence(300001, tmp_path / "again", 10)
    assert (tmp_path / "again" / r["sequence"] / "gt" / "gt.txt").read_text() == "\n".join(gt) + "\n"


def test_tracking_v2_omits_zero_visibility_slivers():
    """Regression: a few-pixel sliver whose 3-decimal visible fraction rounds to 0.0 must not enter MOT gt / per_frame
    (seq2_400044/400092/400173 carried such 1x1 boxes, failing check_sequence)."""
    from ssds import synthetic_video as V
    from ssds import synthetic_video2 as V2
    assert not V2.person_annotatable({"class": "person", "visible_fraction": 0.0})
    assert V2.person_annotatable({"class": "person", "visible_fraction": 0.001})
    assert not V2.person_annotatable({"class": "chair", "visible_fraction": 1.0})
    meta = {"frames": 2, "duration_s": 1.0, "events": []}
    assert V.check_sequence(meta, ["1,5,10,10,1,1,1,1,0.0"]) == ["visibility 1,5,10,10,1,1,1,1,0.0"]
