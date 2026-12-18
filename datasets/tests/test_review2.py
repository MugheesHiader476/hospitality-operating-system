import json
import threading
import urllib.error
import urllib.request

import pytest

from ssds import review2 as R


def test_tiers_and_requirements():
    mk = lambda kind, cls=None: {"kind": kind, "payload": {"candidate": {"class": cls}} if cls else {}}
    assert R.tier_of(mk("evaluation_sample")) == "P0" and R.tier_of(mk("table_occupancy")) == "P0"
    assert R.tier_of(mk("model_disagreement", "person")) == "P1" and R.tier_of(mk("possible_missing_source_label", "cup")) == "P1"
    assert R.tier_of(mk("model_disagreement", "bowl")) == "P2" and R.tier_of(mk("low_confidence", "chair")) == "P2"
    assert R.tier_of(mk("random_audit", "chair")) == "P3"
    assert R.TIER_RULES["P0"]["required_reviews"] == 2 and not R.TIER_RULES["P0"]["may_train_single"]


def test_audit_sample_size_known_values():
    big = R.audit_sample_size(10**9, max_error=0.02, confidence=0.95)
    assert big["zero_failure_n"] == 149                   # ln(0.05)/ln(0.98) = 148.3
    assert big["estimation_n"] == 753                     # 1.96^2*.02*.98/.01^2 = 752.9
    small = R.audit_sample_size(100, max_error=0.02)
    assert small["zero_failure_n"] < 149 and small["estimation_n"] <= 100


def test_serve_whitelists_resolved_paths(tmp_path):
    (tmp_path / "reports" / "review_app").mkdir(parents=True)
    (tmp_path / "reports" / "review_app" / "index.html").write_text("ok")
    (tmp_path / "raw").mkdir()
    (tmp_path / "raw" / "a.jpg").write_bytes(b"x")
    (tmp_path / "annotations").mkdir()
    (tmp_path / "annotations" / "secret.jsonl").write_text("no")
    srv = R.serve(tmp_path, 0)
    port = srv.server_address[1]
    assert srv.server_address[0] == "127.0.0.1"
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    try:
        get = lambda u: urllib.request.urlopen(f"http://127.0.0.1:{port}{u}", timeout=5).status
        assert get("/reports/review_app/index.html") == 200 and get("/raw/a.jpg") == 200
        for bad in ("/raw/../annotations/secret.jsonl", "/annotations/secret.jsonl", "/raw/", "/reports/review_app/../../annotations/secret.jsonl"):
            with pytest.raises(urllib.error.HTTPError) as e:
                urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{port}{bad}"), timeout=5)
            assert e.value.code == 404, bad
    finally:
        srv.shutdown()
