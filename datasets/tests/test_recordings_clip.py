from ssds.recordings import validate_clip_annotations


def _doc(**kw):
    d = {"annotator": "a1", "track_ids": "anonymous, scoped to this clip",
         "events": [{"event": "arrival", "start_s": 1.0, "end_s": 4.0, "uncertainty_s": 0.5, "visibility": "partial", "tracks": [3], "table_id": "T1"}]}
    d.update(kw)
    return d


def test_valid_clip_annotations_pass():
    assert validate_clip_annotations(_doc(), 60) == []


def test_identity_fields_times_and_types_rejected():
    bad = _doc(events=[{"event": "face_match", "start_s": 5, "end_s": 2, "uncertainty_s": -1, "visibility": "x", "tracks": ["bob"],
                        "customer_name": "x"}])
    errs = validate_clip_annotations(bad, 60)
    joined = " ".join(errs)
    for frag in ("identity-like", "unknown event", "times must", "uncertainty", "visibility", "tracks must"):
        assert frag in joined, frag
    assert validate_clip_annotations(_doc(annotator=""), 60) == ["annotator id required"]
