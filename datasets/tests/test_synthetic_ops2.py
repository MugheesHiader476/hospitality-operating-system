import json

import pyarrow.parquet as pq

from ssds import synthetic_ops2 as O


def test_ops_v2_small_run_is_valid_and_covers_new_scenarios(tmp_path):
    r = O.generate(tmp_path, 400, 9)
    assert r["invariant_violations"] == 0, r["violations_sample"]
    sc = r["scenario_sessions"]
    for k in ("split_bill", "staff_reassignment", "long_session", "partial_delivery", "observation_noise"):
        assert sc.get(k, 0) > 0, k
    out = tmp_path / "synthetic" / "ops_v2"
    cols = pq.read_schema(out / "events.parquet").names
    assert {"session", "line", "table", "bill", "reservation", "waitlist"} <= set(cols)     # union schema, nothing dropped
    cmds = [json.loads(l) for l in open(out / "commands.jsonl")]
    splits = [c for c in cmds if c["op"] == "REST_BILL_ISSUE" and "lines" in c["body"]]
    assert splits and all(len(set(c["body"]["lines"])) == len(c["body"]["lines"]) for c in splits)
    obs = pq.read_table(out / "observations_advisory.parquet").to_pylist()
    assert obs and all(o["advisory"] and o["provenance"] == "synthetic_observation" for o in obs)


def test_check_v2_detects_double_billing():
    ev = [{"branch": 1, "t": 1.0, "type": "restaurant.item_served", "session": 1, "line": 5}]
    bills = {(1, 1): {"session": 1, "lines": [5], "settled": True}, (1, 2): {"session": 1, "lines": [5], "settled": True}}
    errs = O.check_v2(ev, [], bills)
    assert any("billed twice" in e for e in errs)
