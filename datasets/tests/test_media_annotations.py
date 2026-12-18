import cv2
import numpy as np
import pytest
from PIL import Image

from ssds import dedup
from ssds.media import hamming, inspect_image, inspect_video, phash64, sample_frames
from ssds.normalize import validate_bbox, validate_keypoints, validate_polygons
from conftest import jpeg


def test_decode_and_corruption(tmp_path):
    p = jpeg(tmp_path / "a.jpg", 64, 48)
    i = inspect_image(p, (64, 48))
    assert i.ok and (i.width, i.height) == (64, 48) and len(i.phash) == 16
    assert not inspect_image(p, (65, 48)).ok
    t = tmp_path / "trunc.jpg"
    t.write_bytes(p.read_bytes()[:200])
    assert not inspect_image(t).ok
    (tmp_path / "x.jpg").write_bytes(b"not an image")
    assert not inspect_image(tmp_path / "x.jpg").ok


def test_exif_orientation_is_recorded(tmp_path):
    im = Image.new("RGB", (40, 20), (200, 10, 10))
    exif = Image.Exif()
    exif[0x0112] = 6
    im.save(tmp_path / "o.jpg", exif=exif)
    assert inspect_image(tmp_path / "o.jpg").exif_orientation == 6


def test_quality_tags_do_not_fail(tmp_path):
    dark = jpeg(tmp_path / "d.jpg", 64, 64, color=(5, 5, 5))
    i = inspect_image(dark)
    assert i.ok and i.luminance_mean < 20


def test_perceptual_hash_near_duplicates(tmp_path):
    base = jpeg(tmp_path / "a.jpg", 128, 96, seed=1)
    Image.open(base).resize((256, 192)).save(tmp_path / "b.jpg", quality=80)
    other = jpeg(tmp_path / "c.jpg", 128, 96, seed=2)
    a, b, c = (inspect_image(p) for p in (base, tmp_path / "b.jpg", other))
    assert hamming(int(a.phash, 16), int(b.phash, 16)) <= 6
    assert hamming(int(a.phash, 16), int(c.phash, 16)) > 12
    samples = [{"sample_id": f"s{i}", "sha256": h, "image": x.dict()} for i, (x, h) in enumerate([(a, "h1"), (b, "h2"), (c, "h3"), (a, "h1")])]
    r = dedup.group(samples)
    assert r["groups"]["s0"] == r["groups"]["s1"] == r["groups"]["s3"] != r["groups"]["s2"]
    assert r["exact_duplicates"] == [{"kept": "s0", "excluded": "s3", "reason": "exact_duplicate_sha256", "sha256": "h1"}]


def _video(path, frames):
    vw = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"MJPG"), 10, (160, 120))
    for f in frames:
        vw.write(f)
    vw.release()
    return path


def test_video_decode_and_adaptive_sampling(tmp_path):
    static = [np.full((120, 160, 3), 90, np.uint8)] * 100                 # 10 s static
    p = _video(tmp_path / "static.avi", static)
    info = inspect_video(p)
    assert info.ok and info.frames == 100 and abs(info.duration_s - 10) < 0.2
    kept = sample_frames(p, tmp_path / "f1", max_gap_s=20)
    assert len(kept) == 1                                                  # static video: no near-identical frames
    scenes = [np.full((120, 160, 3), v, np.uint8) for v in (20, 20, 20, 200, 200, 200, 60, 60)] * 2
    kept = sample_frames(_video(tmp_path / "scenes.avi", scenes), tmp_path / "f2", min_gap_s=0.1)
    assert len(kept) >= 4 and all(k["t_s"] >= 0 for k in kept) and kept[0]["frame_index"] == 0
    bad = tmp_path / "bad.avi"
    bad.write_bytes(b"\0" * 1000)
    assert not inspect_video(bad).ok


@pytest.mark.parametrize("box,sev,code", [([0, 0, 10, 10], None, None), ([-0.5, 0, 10, 10], "warning", "bbox_edge_overhang_within_tolerance"),
                                          ([-5, 0, 10, 10], "error", "bbox_out_of_bounds"), ([0, 0, 0, 10], "error", "bbox_non_positive"),
                                          ([0, 0, 1, 1], "warning", "bbox_tiny"), ([0, 0, 10], "error", "bbox_malformed")])
def test_bbox_validation(box, sev, code):
    assert validate_bbox(box, 100, 100) == (sev, code)


def test_polygon_and_keypoint_validation():
    assert validate_polygons([[0, 0, 10, 0, 10, 10]], 100, 100) == (None, None)
    assert validate_polygons([[0, 0, 10, 0]], 100, 100)[1] == "polygon_invalid"
    assert validate_polygons([[0, 0, 500, 0, 10, 10]], 100, 100)[1] == "polygon_out_of_bounds"
    assert validate_polygons({"size": [100, 100], "counts": "x"}, 100, 100) == (None, None)
    assert validate_polygons({"size": [50, 100], "counts": "x"}, 100, 100)[1] == "rle_size_mismatch"
    kp = [0, 0, 0] * 17
    assert validate_keypoints(kp, 0) == (None, None)
    assert validate_keypoints(kp[:-3], 0)[1] == "keypoints_length"
    kp2 = list(kp); kp2[2] = 3
    assert validate_keypoints(kp2, 0)[1] == "keypoint_visibility"
    kp3 = list(kp); kp3[2] = 2
    assert validate_keypoints(kp3, 0)[1] == "num_keypoints_mismatch"


def test_semantic_pairs_merge_only_above_threshold():
    hashes = {"a": ("0000000000000000", "ffffffffffffffff"), "b": ("ffffffffffffffff", "0000000000000000"), "c": ("00000000ffffffff", "ffffffff00000000")}
    s = [{"sample_id": i, "sha256": i, "image": {"phash": p, "dhash": d}} for i, (p, d) in hashes.items()]
    r = dedup.group(s, semantic_pairs=[{"a": "a", "b": "b", "cosine": 0.99}, {"a": "a", "b": "c", "cosine": 0.96}, {"a": "a", "b": "zz", "cosine": 1.0}])
    assert r["groups"]["a"] == r["groups"]["b"] != r["groups"]["c"]
    assert r["semantic_pairs_reported"] == 2 and r["semantic_merged"] == 1
