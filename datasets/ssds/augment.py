"""Training-only, reproducible on-the-fly augmentation that keeps boxes and keypoints valid. Never applied to val/test.
Per-clip parameters are drawn once per clip (same transform for every frame) so temporal semantics are preserved.
Excluded on purpose: vertical flips and large rotations (invert seated/standing semantics and camera geometry)."""
from __future__ import annotations
import random
from dataclasses import dataclass

import cv2
import numpy as np

FLIP_PAIRS = [(1, 2), (3, 4), (5, 6), (7, 8), (9, 10), (11, 12), (13, 14), (15, 16)]
CONFIG = {"hflip_p": 0.5, "brightness": (0.6, 1.4), "contrast": (0.7, 1.3), "hue_shift_deg": 8, "noise_sigma": (0, 8),
          "blur_p": 0.2, "blur_sigma": (0.5, 1.8), "scale": (0.75, 1.25), "crop_min_keep": 0.4, "cutout_p": 0.3, "cutout_frac": (0.05, 0.15),
          "perspective_p": 0.0, "min_box_visible_fraction": 0.35}


@dataclass
class Params:
    hflip: bool
    brightness: float
    contrast: float
    hue: float
    noise: float
    blur: float
    scale: float
    crop_xy: tuple[float, float]
    cutout: tuple[float, float, float, float] | None
    seed: int


def draw(seed: int, cfg: dict = CONFIG) -> Params:
    r = random.Random(seed)
    cut = None
    if r.random() < cfg["cutout_p"]:
        f = r.uniform(*cfg["cutout_frac"])
        cut = (r.random(), r.random(), f, f)
    return Params(r.random() < cfg["hflip_p"], r.uniform(*cfg["brightness"]), r.uniform(*cfg["contrast"]), r.uniform(-1, 1) * cfg["hue_shift_deg"],
                  r.uniform(*cfg["noise_sigma"]), r.uniform(*cfg["blur_sigma"]) if r.random() < cfg["blur_p"] else 0.0, r.uniform(*cfg["scale"]),
                  (r.random(), r.random()), cut, seed)


def apply(img: np.ndarray, boxes: list[list[float]], keypoints: list[list[float]] | None, p: Params, split: str,
          cfg: dict = CONFIG) -> tuple[np.ndarray, list[list[float]], list[list[float]] | None, list[dict]]:
    """img HxWx3 uint8 RGB, boxes [x,y,w,h] pixels, keypoints per box 51 floats (COCO) or None.
    Returns (image, boxes, keypoints, per-box info{kept, visible_fraction}). Raises on non-train splits."""
    if split != "train":
        raise ValueError("augmentation is training-only; evaluation data must stay untouched")
    h, w = img.shape[:2]
    out = img.astype(np.float32)
    boxes = [list(map(float, b)) for b in boxes]
    kps = [list(k) for k in keypoints] if keypoints is not None else None
    if p.hflip:
        out = out[:, ::-1]
        boxes = [[w - b[0] - b[2], b[1], b[2], b[3]] for b in boxes]
        if kps is not None:
            nk = []
            for k in kps:
                pts = [k[3 * i:3 * i + 3] for i in range(17)]
                pts = [[w - x if v > 0 else x, y, v] for x, y, v in pts]
                for a, b in FLIP_PAIRS:
                    pts[a], pts[b] = pts[b], pts[a]
                nk.append([c for pt in pts for c in pt])
            kps = nk
    # photometric
    out = (out - 128) * p.contrast + 128
    out = out * p.brightness
    if p.hue:
        hsv = cv2.cvtColor(np.clip(out, 0, 255).astype(np.uint8), cv2.COLOR_RGB2HSV).astype(np.int16)
        hsv[..., 0] = (hsv[..., 0] + int(p.hue / 2)) % 180
        out = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2RGB).astype(np.float32)
    if p.blur:
        out = cv2.GaussianBlur(out, (0, 0), p.blur)
    if p.noise:
        out = out + np.random.default_rng(p.seed).normal(0, p.noise, out.shape)
    # geometric: scale then crop/pad back to the original size (aspect ratio preserved)
    nh, nw = max(1, int(round(h * p.scale))), max(1, int(round(w * p.scale)))
    scaled = cv2.resize(np.clip(out, 0, 255).astype(np.uint8), (nw, nh), interpolation=cv2.INTER_LINEAR)
    canvas = np.full((h, w, 3), 114, np.uint8)
    ox = int((nw - w) * p.crop_xy[0]) if nw > w else -int((w - nw) * p.crop_xy[0])
    oy = int((nh - h) * p.crop_xy[1]) if nh > h else -int((h - nh) * p.crop_xy[1])
    sx0, sy0 = max(ox, 0), max(oy, 0)
    dx0, dy0 = max(-ox, 0), max(-oy, 0)
    cw, ch = min(nw - sx0, w - dx0), min(nh - sy0, h - dy0)
    canvas[dy0:dy0 + ch, dx0:dx0 + cw] = scaled[sy0:sy0 + ch, sx0:sx0 + cw]
    info, nb = [], []
    for b in boxes:
        x0, y0 = b[0] * p.scale - ox, b[1] * p.scale - oy
        x1, y1 = x0 + b[2] * p.scale, y0 + b[3] * p.scale
        cx0, cy0, cx1, cy1 = max(x0, 0), max(y0, 0), min(x1, w), min(y1, h)
        full = (x1 - x0) * (y1 - y0)
        vis = max(0, cx1 - cx0) * max(0, cy1 - cy0)
        frac = vis / full if full > 0 else 0
        nb.append([cx0, cy0, max(0.0, cx1 - cx0), max(0.0, cy1 - cy0)])
        info.append({"kept": frac >= cfg["min_box_visible_fraction"], "visible_fraction": round(frac, 3)})
    if kps is not None:
        nk = []
        for k in kps:
            pts = []
            for i in range(17):
                x, y, v = k[3 * i:3 * i + 3]
                x, y = x * p.scale - ox, y * p.scale - oy
                if v > 0 and not (0 <= x < w and 0 <= y < h):
                    v = 0                                      # left the frame: no longer labelled
                pts += [x, y, v]
            nk.append(pts)
        kps = nk
    if p.cutout:
        cx, cy, fw, fh = p.cutout
        x0, y0 = int(cx * w * (1 - fw)), int(cy * h * (1 - fh))
        canvas[y0:y0 + int(fh * h), x0:x0 + int(fw * w)] = 114
        for i, b in enumerate(nb):
            ix = max(0, min(b[0] + b[2], x0 + fw * w) - max(b[0], x0))
            iy = max(0, min(b[1] + b[3], y0 + fh * h) - max(b[1], y0))
            if b[2] * b[3] > 0:
                info[i]["occluded_by_cutout"] = round(ix * iy / (b[2] * b[3]), 3)
    return canvas, nb, kps, info
