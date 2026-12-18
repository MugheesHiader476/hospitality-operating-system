import json
from pathlib import Path

from ssds import governance as G
from ssds.config import REPO
from ssds.licenses import DOCS


def test_repo_lock_pins_every_declared_dependency():
    assert G.lock_problems((REPO / "pyproject.toml").read_text(), (REPO / "requirements.lock").read_text()) == []


def test_lock_check_detects_missing_and_mismatched():
    py = '[project]\nname="x"\nversion="0"\ndependencies=["a==1.0","b==2.0","c>=1"]\n'
    lock = "a==1.0 \\\n    --hash=sha256:00\nb==2.1 \\\n    --hash=sha256:00\n"
    probs = G.lock_problems(py, lock)
    assert any("b: pyproject 2.0 != lock 2.1" in p for p in probs) and any("c is not pinned" in p for p in probs)
    assert G.lock_problems('[project]\nname="x"\nversion="0"\ndependencies=["torch==2.7.1"]\n', "torch==2.7.1+cu126 \\\n --hash=sha256:0\n") == []
    assert G.lock_problems('[project]\nname="x"\nversion="0"\ndependencies=["protobuf==6.33.1"]\n', "numpy==2 \\\n --hash=sha256:0\n") == \
        ["dependency protobuf==6.33.1 missing from lock"]


def test_current_registry_covers_models_and_pools():
    reg = json.loads((DOCS / "DATASET_LICENSE_REGISTRY.json").read_text())
    used = {"PekingU/rtdetr_r50vd", "torchvision/fasterrcnn_resnet50_fpn_v2", "usyd-community/vitpose-base-simple", "google/siglip-base-patch16-224"}
    assert G.model_licence_problems(used, reg) == []
    assert G.coco_pool_problems(reg) == []


def test_registry_checks_catch_the_010_errata():
    reg = {"models": [{"id": "m1", "license": "apache-2.0", "revision": "abc"}, {"id": "clip", "license": "none declared on model card", "use": "REJECTED"}],
           "coco_image_licences": {str(i): {"pool": "commercial_candidate"} for i in range(1, 9)}}
    probs = G.model_licence_problems({"m1", "m2", "clip"}, reg)
    assert any("'m2' used but has no licence" in p for p in probs) and any("'clip' is rejected" in p for p in probs)
    pools = G.coco_pool_problems(reg)
    assert any("id 5" in p and "sharealike_restricted" in p for p in pools)


def test_audit_reports_governance_errata_of_original_release_if_present():
    rel = Path(REPO).parents[1] / "data" / "releases" / "ssds-0.1.0"
    if not rel.exists():
        return
    g = G.release_problems(rel)
    # 0.1.0's frozen registry lacks Faster R-CNN and a pinned RT-DETR revision, predates pool fields and has no embedded lock
    assert any("fasterrcnn" in m for m in g["model_licences"]) and any("rtdetr" in m for m in g["model_licences"])
    assert g["coco_pools"] and g["lock"]


def test_cache_guard_rejects_cache_outside_models(lay, monkeypatch):
    import pytest
    from huggingface_hub import constants
    from ssds.annotate import cache_guard
    monkeypatch.setattr(constants, "HF_HUB_CACHE", "/tmp/elsewhere/hub")
    with pytest.raises(RuntimeError, match="outside"):
        cache_guard(lay)
    monkeypatch.setattr(constants, "HF_HUB_CACHE", str(lay.path("models") / "hf" / "hub"))
    cache_guard(lay)


def test_explicit_rejected_status_blocks_model():
    from ssds import governance as G
    reg = {"models": [{"id": "x/y", "license": "apache-2.0", "revision": "abc", "use": "benchmark", "status": "REJECTED"}]}
    assert any("rejected" in p for p in G.model_licence_problems({"x/y"}, reg))
