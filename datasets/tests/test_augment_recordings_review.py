import hashlib
import json

import cv2
import numpy as np
import pytest

from ssds import augment as A
from ssds import recordings as REC
from ssds import review as RV


def test_augment_train_only_and_geometry():
    img = np.zeros((100, 200, 3), np.uint8)
    p = A.draw(1)
    with pytest.raises(ValueError):
        A.apply(img, [[10, 10, 20, 20]], None, p, "test")
    p = A.Params(True, 1, 1, 0, 0, 0, 1.0, (0, 0), None, 1)
    kp = [0.0] * 51
    kp[3 * 5:3 * 5 + 3] = [30, 40, 2]          # left shoulder
    out, boxes, kps, info = A.apply(img, [[10, 10, 20, 20]], [kp], p, "train")
    assert boxes[0] == [170, 10, 20, 20] and info[0]["kept"]
    assert kps[0][3 * 6:3 * 6 + 3] == [170, 40, 2] and kps[0][3 * 5 + 2] == 0     # mirrored into the right shoulder slot
    for seed in range(30):
        out, boxes, kps, info = A.apply(img, [[0, 0, 200, 100], [150, 60, 50, 40]], None, A.draw(seed), "train")
        assert out.shape == img.shape
        for b in boxes:
            assert b[0] >= 0 and b[1] >= 0 and b[0] + b[2] <= 200 + 1e-6 and b[1] + b[3] <= 100 + 1e-6
    assert A.draw(7) == A.draw(7)


def _manifest(tmp_path, **over):
    vid = tmp_path / "cam.avi"
    vw = cv2.VideoWriter(str(vid), cv2.VideoWriter_fourcc(*"MJPG"), 5, (64, 48))
    for i in range(20):
        vw.write(np.full((48, 64, 3), (i * 12) % 255, np.uint8))
    vw.release()
    m = {"schema_version": 1, "tenant_id": 1, "branch_id": 1, "camera_id": "cam-1", "layout_version_id": 3, "calibration_version": "cal-1",
         "session_id": "s1", "authorization": {"reference": "AUTH-1", "approved_by": "Owner", "approved_at": "2027-01-01T00:00:00Z",
         "scope": "test fixture", "signage_confirmed": True, "purpose": "dataset_engineering"},
         "retention": {"policy_reference": "RET-1", "delete_after": "2099-01-01"}, "viewpoint": "oblique", "conditions": {"lighting": "normal"},
         "files": [{"name": "cam.avi", "sha256": hashlib.sha256(vid.read_bytes()).hexdigest(), "start_utc": "2027-01-01T12:00:00Z"}]}
    m.update(over)
    (tmp_path / "m.json").write_text(json.dumps(m))
    return tmp_path / "m.json", m


def test_recording_gates(tmp_path, lay):
    path, m = _manifest(tmp_path)
    assert REC.validate_manifest(m) == []
    r = REC.import_session(lay, path)
    assert r["files"] == 1 and r["frames_sampled"] >= 1
    assert any("authorization" in e for e in REC.validate_manifest({k: v for k, v in m.items() if k != "authorization"}))
    assert REC.validate_manifest(dict(m, audio=True))
    assert REC.validate_manifest(dict(m, authorization=dict(m["authorization"], signage_confirmed=False)))
    assert REC.validate_manifest(dict(m, retention={"policy_reference": "RET-1", "delete_after": "2001-01-01"}))
    p2, _ = _manifest(tmp_path, files=[dict(m["files"][0], sha256="0" * 64)])
    with pytest.raises(REC.RecordingRejected):
        REC.import_session(lay, p2)


def test_review_import_rules(tmp_path, lay):
    q = [{"item_id": f"i{n}", "sample_id": "s", "kind": "low_confidence", "priority": 1, "reason": "", "payload": {}, "status": "pending"} for n in range(3)]
    from ssds.manifest import append_jsonl, read_jsonl
    append_jsonl(lay.path("review_pending") / "queue.jsonl", q)
    classes = ["person", "chair"]

    def dec(name, body):
        p = tmp_path / name
        p.write_text(json.dumps(body))
        return p
    with pytest.raises(ValueError):
        RV.import_decisions(lay, dec("a.json", {"reviewer": "", "decisions": [{"item_id": "i0", "decision": "accept"}]}), classes)
    with pytest.raises(ValueError):
        RV.import_decisions(lay, dec("b.json", {"reviewer": "r1", "decisions": [{"item_id": "zz", "decision": "accept"}]}), classes)
    with pytest.raises(ValueError):
        RV.import_decisions(lay, dec("c.json", {"reviewer": "r1", "decisions": [{"item_id": "i0", "decision": "correct", "corrected_class": "waiter"}]}), classes)
    assert not (lay.path("verified") / "review_log.jsonl").exists()             # nothing partial was imported
    f1 = dec("d.json", {"reviewer": "r1", "decisions": [{"item_id": "i0", "decision": "accept"}, {"item_id": "i1", "decision": "reject"}]})
    assert RV.import_decisions(lay, f1, classes)["imported"] == 2
    assert RV.import_decisions(lay, f1, classes)["duplicate_file"]
    RV.import_decisions(lay, dec("e.json", {"reviewer": "r2", "decisions": [{"item_id": "i0", "decision": "uncertain"}]}), classes)
    log = list(read_jsonl(lay.path("verified") / "review_log.jsonl"))
    labels = {r["item_id"]: r for r in read_jsonl(lay.path("verified") / "labels.jsonl")}
    assert len(log) == 3 and all(r["review_type"] == "human" for r in log)
    # r1 accept vs r2 uncertain -> conflict; i1 has one reviewer -> single_reviewed (never human_verified)
    assert labels["i0"]["provenance"] == "review_conflict" and labels["i1"]["provenance"] == "single_reviewed"
    # same reviewer again does not count twice
    RV.import_decisions(lay, dec("f.json", {"reviewer": "r1", "decisions": [{"item_id": "i1", "decision": "reject", "note": "again"}]}), classes)
    labels = {r["item_id"]: r for r in read_jsonl(lay.path("verified") / "labels.jsonl")}
    assert labels["i1"]["provenance"] == "single_reviewed"
    # a second distinct reviewer agreeing promotes
    RV.import_decisions(lay, dec("g.json", {"reviewer": "r3", "decisions": [{"item_id": "i1", "decision": "reject"}]}), classes)
    labels = {r["item_id"]: r for r in read_jsonl(lay.path("verified") / "labels.jsonl")}
    assert labels["i1"]["provenance"] == "human_verified" and labels["i1"]["basis"] == "two_reviewer_agreement"
    # an adjudicator who reviewed the item is refused; a separate adjudicator resolves the conflict
    with pytest.raises(ValueError):
        RV.import_decisions(lay, dec("h.json", {"reviewer": "r1", "role": "adjudicator", "decisions": [{"item_id": "i0", "decision": "accept"}]}), classes)
    RV.import_decisions(lay, dec("i.json", {"reviewer": "lead", "role": "adjudicator", "decisions": [{"item_id": "i0", "decision": "accept"}]}), classes)
    labels = {r["item_id"]: r for r in read_jsonl(lay.path("verified") / "labels.jsonl")}
    assert labels["i0"]["provenance"] == "human_verified" and labels["i0"]["basis"] == "adjudicated"


def test_review_page_links_only_http():
    from ssds.review import _safe_url
    assert _safe_url("javascript:alert(1)") == "" and _safe_url(" data:text/html,x") == "" and _safe_url(None) == ""
    assert _safe_url("http://farm4.staticflickr.com/x.jpg").startswith("http://")
