import pytest

from ssds.licenses import EXPECTED_COCO_IDS, LicenceTableMismatch, coco_pool_map, gate, guard_acquisition, source_registry


def test_coco_pool_map_matches_verified_table():
    pools = coco_pool_map([{"id": i, "name": n, "url": ""} for i, n in EXPECTED_COCO_IDS.items()])
    assert {i for i, p in pools.items() if p == "commercial_candidate"} == {4, 7, 8}
    assert pools[5] == "sharealike_restricted" and pools[6] == "excluded_noderivs" and pools[1] == pools[2] == pools[3] == "excluded_noncommercial"


def test_changed_licence_table_refuses():
    t = [{"id": i, "name": n} for i, n in EXPECTED_COCO_IDS.items()]
    t[0]["name"] = "Attribution License"
    with pytest.raises(LicenceTableMismatch):
        coco_pool_map(t)


def test_release_gate():
    reg = source_registry()
    ok = {"source": "coco2017", "licence_pool": "commercial_candidate", "attribution": {"flickr_url": "x"}}
    assert gate(ok, reg)[0]
    assert not gate(dict(ok, licence_pool="sharealike_restricted"), reg)[0]
    assert not gate(dict(ok, attribution=None), reg)[0]
    assert not gate(dict(ok, source="ava_actions"), reg)[0]
    assert not gate(dict(ok, source="stanford_moma"), reg)[0]
    assert gate({"source": "synthetic_floor_v1", "licence_pool": "synthetic"}, reg)[0]


@pytest.mark.parametrize("src", ["ava_actions", "stanford_moma", "roboflow_restaurant_tables", "authorized_restaurant_recordings", "unknown"])
def test_acquisition_refused_for_unapproved_sources(src):
    with pytest.raises(PermissionError):
        guard_acquisition(src)
