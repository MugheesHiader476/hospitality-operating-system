import random

import numpy as np
import pytest

from ssds import association as A
from ssds.synthetic_images import Camera, generate_layout, pick_camera


def test_ray_to_plane_inverts_projection():
    rng = random.Random(3)
    for _ in range(20):
        layout, _, _ = generate_layout(rng)
        cam, _ = pick_camera(rng, layout)
        inv = A.Cam(cam.params)
        x, y, z = rng.uniform(0, layout["width"]), rng.uniform(0, layout["height"]), rng.choice([0.0, 130.0])
        p = cam.project(x, y, z)
        if p is None:
            continue
        back = inv.ray_to_plane(p[0], p[1], z)
        assert back == pytest.approx((x, y), abs=0.5)     # stored camera params are rounded to 0.1 cm


def test_dist_to_table_rect_rotated_and_round():
    rect = {"x": 100, "y": 100, "w": 120, "h": 80, "rotation": 90, "shape": "rect"}
    assert A.dist_to_table(100, 100, rect) == 0
    assert A.dist_to_table(100, 100 + 60 + 10, rect) == pytest.approx(10)      # rotated: long side along y
    rnd = {"x": 0, "y": 0, "w": 100, "h": 100, "rotation": 0, "shape": "round"}
    assert A.dist_to_table(80, 0, rnd) == pytest.approx(30)


def test_mask_contact_and_bbox_methods():
    mask = np.zeros((50, 50), np.int64)
    mask[10:20, 10:30] = 7          # table oid 7
    mask[20:30, 12:18] = 9          # person below, touching
    person = {"oid": 9, "bbox": [12, 20, 6, 10]}
    assert A.assign_image("mask_contact", person, {}, None, {}, mask, {"T1": {7}}) == "T1"
    assert A.assign_image("bbox_overlap", person, {"T1": [10, 10, 20, 10]}, None, {}) is None   # box only touches
    far = {"oid": 9, "bbox": [40, 40, 5, 5]}
    assert A.assign_image("bbox_centre", far, {"T1": [10, 10, 20, 10]}, None, {}) is None
