"""Image and video processing: decoding, validation, orientation, quality metrics, perceptual hashing and
adaptive frame sampling. Quality metrics only tag samples (difficulty); they never discard them."""
from __future__ import annotations
from dataclasses import dataclass, asdict
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

EXIF_ORIENTATION = 0x0112


@dataclass
class ImageInfo:
    ok: bool
    width: int = 0
    height: int = 0
    format: str = ""
    mode: str = ""
    exif_orientation: int = 1
    error: str = ""
    blur_laplacian_var: float = 0.0
    luminance_mean: float = 0.0
    dark_fraction: float = 0.0
    bright_fraction: float = 0.0
    phash: str = ""
    dhash: str = ""

    def dict(self):
        return asdict(self)


def phash64(gray: np.ndarray) -> int:
    """DCT perceptual hash (64 bits) of a grayscale image."""
    small = cv2.resize(gray, (32, 32), interpolation=cv2.INTER_AREA).astype(np.float32)
    dct = cv2.dct(small)[:8, :8]
    med = np.median(dct.flatten()[1:])
    bits = (dct > med).flatten()
    return int("".join("1" if b else "0" for b in bits), 2)


def dhash64(gray: np.ndarray) -> int:
    small = cv2.resize(gray, (9, 8), interpolation=cv2.INTER_AREA)
    bits = (small[:, 1:] > small[:, :-1]).flatten()
    return int("".join("1" if b else "0" for b in bits), 2)


def hamming(a: int, b: int) -> int:
    return (a ^ b).bit_count()


def quality(gray: np.ndarray) -> dict:
    lap = cv2.Laplacian(gray, cv2.CV_64F).var()
    return {"blur_laplacian_var": round(float(lap), 2), "luminance_mean": round(float(gray.mean()), 2),
            "dark_fraction": round(float((gray < 25).mean()), 4), "bright_fraction": round(float((gray > 235).mean()), 4)}


def difficulty_tags(q: dict) -> list[str]:
    """Tags for difficult-scene coverage. Thresholds are documented heuristics, not labels."""
    tags = []
    if q["blur_laplacian_var"] < 60:
        tags.append("possibly_blurred")
    if q["luminance_mean"] < 60 or q["dark_fraction"] > 0.5:
        tags.append("low_light")
    if q["bright_fraction"] > 0.25:
        tags.append("overexposed_or_backlit")
    return tags


def inspect_image(path: Path, expect: tuple[int, int] | None = None) -> ImageInfo:
    """Fully decode (not just header-parse) so truncated/corrupted files are detected."""
    try:
        with Image.open(path) as im:
            fmt, mode = im.format or "", im.mode
            orient = int(im.getexif().get(EXIF_ORIENTATION, 1) or 1)
            im.load()
            w, h = im.size                       # stored-pixel geometry: what COCO annotations refer to
            gray = np.asarray(im.convert("L"))
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError) as e:
        return ImageInfo(False, error=f"{type(e).__name__}: {e}"[:200])
    info = ImageInfo(True, w, h, fmt, mode, orient, **quality(gray), phash=f"{phash64(gray):016x}", dhash=f"{dhash64(gray):016x}")
    if expect and (w, h) != tuple(expect):
        info.ok, info.error = False, f"dimension mismatch: file {w}x{h} vs annotation {expect[0]}x{expect[1]}"
    return info


def oriented(path: Path) -> Image.Image:
    """Display-orientation image. Annotation geometry is in stored-pixel space; callers must transform boxes if the
    EXIF orientation is not 1 (inspect_image records it; normalisation quarantines such samples rather than guess)."""
    return ImageOps.exif_transpose(Image.open(path))


# ---------------------------------------------------------------- video
@dataclass
class VideoInfo:
    ok: bool
    frames: int = 0
    fps: float = 0.0
    width: int = 0
    height: int = 0
    duration_s: float = 0.0
    error: str = ""


def inspect_video(path: Path) -> VideoInfo:
    cap = cv2.VideoCapture(str(path))
    try:
        if not cap.isOpened():
            return VideoInfo(False, error="cannot open")
        fps = cap.get(cv2.CAP_PROP_FPS) or 0.0
        n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        w, h = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        decoded = 0
        while True:
            ok, _ = cap.read()
            if not ok:
                break
            decoded += 1
        if decoded == 0:
            return VideoInfo(False, error="no decodable frames")
        return VideoInfo(True, decoded, fps, w, h, decoded / fps if fps else 0.0,
                         "" if decoded == n or n == 0 else f"header frames {n} != decoded {decoded}")
    finally:
        cap.release()


def sample_frames(path: Path, out_dir: Path, *, min_gap_s: float = 0.5, max_gap_s: float = 10.0,
                  scene_threshold: float = 0.35, dup_hamming: int = 4, max_frames: int = 2000,
                  keepalive_s: float = 60.0) -> list[dict]:
    """Adaptive temporal sampling: keep a frame on scene change (histogram distance) or after max_gap_s, never closer
    than min_gap_s, and drop perceptual near-duplicates of the last kept frame. Timestamps and frame indices are kept."""
    out_dir.mkdir(parents=True, exist_ok=True)
    cap = cv2.VideoCapture(str(path))
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    kept, last_t, last_hist, last_hash, idx = [], -1e9, None, None, -1
    try:
        while len(kept) < max_frames:
            ok, frame = cap.read()
            if not ok:
                break
            idx += 1
            t = idx / fps
            if t - last_t < min_gap_s:
                continue
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            hist = cv2.calcHist([gray], [0], None, [64], [0, 256])
            cv2.normalize(hist, hist)
            change = 1.0 if last_hist is None else float(cv2.compareHist(last_hist, hist, cv2.HISTCMP_BHATTACHARYYA))
            is_scene = change >= scene_threshold
            if not is_scene and t - last_t < max_gap_s:
                continue
            h = phash64(gray)
            # periodic (max-gap) candidates that look identical to the last kept frame are dropped, except for a sparse
            # keep-alive so long static stretches still have temporal coverage; scene changes are always kept
            if not is_scene and last_hash is not None and hamming(h, last_hash) <= dup_hamming and t - last_t < keepalive_s:
                continue
            name = f"f{idx:08d}.jpg"
            cv2.imwrite(str(out_dir / name), frame, [cv2.IMWRITE_JPEG_QUALITY, 95])
            kept.append({"frame_index": idx, "t_s": round(t, 3), "file": name, "scene_change": round(change, 3),
                         "reason": "first" if last_hist is None else ("scene_change" if is_scene else "max_gap"),
                         **quality(gray), "phash": f"{h:016x}"})
            last_t, last_hist, last_hash = t, hist, h
    finally:
        cap.release()
    return kept
