import math

import pytest

from ssds import metrics as M


def test_iou_and_wilson():
    assert M.iou([0, 0, 10, 10], [5, 0, 10, 10]) == pytest.approx(50 / 150)
    assert M.iou([0, 0, 1, 1], [5, 5, 1, 1]) == 0
    assert M.wilson(0, 0) is None and M.wilson(10, 10)[1] == 1.0


def test_ap_perfect_and_half():
    perfect = {1: {"dets": [(0.9, [0, 0, 10, 10])], "refs": [([0, 0, 10, 10], False)]},
               2: {"dets": [(0.8, [0, 0, 10, 10])], "refs": [([0, 0, 10, 10], False)]}}
    assert M.average_precision(perfect)["ap"] == pytest.approx(1.0)
    # one TP (score .9) and one missed reference -> recall max .5, precision 1 up to r=.5 -> AP = 51/101
    half = {1: {"dets": [(0.9, [0, 0, 10, 10])], "refs": [([0, 0, 10, 10], False)]},
            2: {"dets": [], "refs": [([0, 0, 10, 10], False)]}}
    assert M.average_precision(half)["ap"] == pytest.approx(51 / 101)
    # FP ranked above the TP: precision at r=1 is .5 -> AP = .5
    fp_first = {1: {"dets": [(0.9, [50, 50, 10, 10]), (0.5, [0, 0, 10, 10])], "refs": [([0, 0, 10, 10], False)]}}
    assert M.average_precision(fp_first)["ap"] == pytest.approx(0.5)


def test_crowd_ignored_and_ap75():
    im = {1: {"dets": [(0.9, [0, 0, 10, 10]), (0.8, [100, 100, 20, 20])], "refs": [([0, 0, 10, 10], False), ([100, 100, 20, 20], True)]}}
    assert M.average_precision(im)["ap"] == pytest.approx(1.0)        # det on crowd is neither TP nor FP
    loose = {1: {"dets": [(0.9, [0, 0, 10, 8])], "refs": [([0, 0, 10, 10], False)]}}   # IoU .8
    s = M.detection_summary({"person": loose})["per_class"]["person"]
    assert s["AP50"] == pytest.approx(1.0) and s["AP75"] == pytest.approx(1.0) and s["mAP"] < 1.0


def test_prf_counts_and_binary():
    im = {1: {"dets": [(0.9, [0, 0, 10, 10]), (0.2, [30, 30, 5, 5])], "refs": [([0, 0, 10, 10], False), ([60, 60, 5, 5], False)]}}
    r = M.prf_at_threshold(im, 0.5)
    assert (r["tp"], r["fp"], r["fn"]) == (1, 0, 1) and r["precision"] == 1.0 and r["recall"] == 0.5
    c = M.count_metrics([(2, 2), (3, 1), (0, 1)])
    assert c["exact_accuracy"] == pytest.approx(1 / 3) and c["mae"] == pytest.approx(1.0)
    b = M.binary_prf([(True, True), (True, False), (False, True), (False, False)])
    assert b["precision"] == 0.5 and b["recall"] == 0.5 and b["accuracy"] == 0.5


def test_idf1_and_hota_perfect_and_switch():
    box = lambda x: [x, 0, 10, 10]
    gt = {f: {1: box(0), 2: box(50)} for f in range(10)}
    assert M.idf1(gt, gt)["idf1"] == pytest.approx(1.0)
    assert M.hota(gt, gt)["hota"] == pytest.approx(1.0)
    # identity switch halfway: predicted ids swap at frame 5
    sw = {f: ({1: box(0), 2: box(50)} if f < 5 else {2: box(0), 1: box(50)}) for f in range(10)}
    r = M.idf1(gt, sw)
    assert r["idf1"] == pytest.approx(0.5)
    h = M.hota(gt, sw)
    assert h["deta"] == pytest.approx(1.0) and h["assa"] == pytest.approx(1 / 3) and h["hota"] == pytest.approx(math.sqrt(1 / 3))


def test_temporal_events():
    ref = [{"event": "arrival", "start_s": 0, "end_s": 10, "table_id": "T1"}, {"event": "food_delivery", "start_s": 20, "end_s": 20, "table_id": "T1"}]
    pred = [{"event": "arrival", "start_s": 1, "end_s": 11, "table_id": "T1"}, {"event": "food_delivery", "start_s": 20.5, "end_s": 20.5, "table_id": "T1"},
            {"event": "arrival", "start_s": 0, "end_s": 10, "table_id": "T2"}]
    r = M.temporal_events(ref, pred)
    assert r["tp"] == 2 and r["precision"] == pytest.approx(2 / 3) and r["recall"] == 1.0
    assert r["mean_boundary_error_s"] == pytest.approx((1 + 0.5) / 2)


def test_bootstrap_is_seeded():
    im = {i: {"dets": [(0.9, [0, 0, 10, 10])], "refs": [([0, 0, 10, 10], False)] * (1 + i % 2)} for i in range(20)}
    f = lambda d: M.prf_at_threshold(d, 0.5)["recall"]
    assert M.bootstrap_ci(im, f, n=50) == M.bootstrap_ci(im, f, n=50)


def test_iou75_uses_true_positive_pairs_only():
    # one exact match plus a duplicate (IoU .8 with the same reference): duplicate is an FP and must not count
    im = {1: {"dets": [(0.9, [0, 0, 10, 10]), (0.8, [0, 0, 10, 8])], "refs": [([0, 0, 10, 10], False)]}}
    r = M.prf_at_threshold(im, 0.5)
    assert (r["tp"], r["fp"]) == (1, 1) and r["iou75_fraction"] == 1.0
    im2 = {1: {"dets": [(0.9, [0, 0, 10, 6])], "refs": [([0, 0, 10, 10], False)]}}     # IoU .6: TP at .5, not >= .75
    assert M.prf_at_threshold(im2, 0.5)["iou75_fraction"] == 0.0
