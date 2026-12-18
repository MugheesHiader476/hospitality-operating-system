import pytest

from ssds import ensemble as E


def test_wbf_fuses_agreeing_boxes_and_downweights_single_model():
    pm = {"a": [{"class": "person", "bbox": [0, 0, 10, 10], "score": 0.9}, {"class": "cup", "bbox": [50, 50, 5, 5], "score": 0.8}],
          "b": [{"class": "person", "bbox": [2, 0, 10, 10], "score": 0.6}]}
    f = {x["class"]: x for x in E.fuse(pm)}
    p = f["person"]
    assert p["models"] == ["a", "b"] and p["agreement"] == "all_models"
    assert p["bbox"][0] == pytest.approx((0.9 * 0 + 0.6 * 2) / 1.5)          # score-weighted mean
    assert p["score"] == pytest.approx(0.75)
    c = f["cup"]
    assert c["agreement"] == "single_model" and c["score"] == pytest.approx(0.4) and c["mean_model_score"] == 0.8
    assert [d["class"] for d in E.disagreements(E.fuse(pm))] == ["cup"]
    assert all(x["provenance"] == "ai_ensemble_candidate" for x in f.values())


def test_classes_never_merge_and_nms_keeps_top_box():
    pm = {"a": [{"class": "cup", "bbox": [0, 0, 10, 10], "score": 0.9}], "b": [{"class": "glass", "bbox": [0, 0, 10, 10], "score": 0.9}]}
    assert len(E.fuse(pm)) == 2
    pm2 = {"a": [{"class": "cup", "bbox": [0, 0, 10, 10], "score": 0.9}], "b": [{"class": "cup", "bbox": [1, 0, 10, 10], "score": 0.5}]}
    n = E.fuse(pm2, method="nms")[0]
    assert n["bbox"] == [0, 0, 10, 10] and n["score"] == 0.9
