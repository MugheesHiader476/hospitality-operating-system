"""Person-to-table association study on synthetic data (P8A.2 §11). Synthetic geometry gives exact truth, so the study
compares *methods*, not field accuracy. Each method sees only what a deployed system could see: the image-space person
box (visible), the instance mask where the method needs segmentation, the calibrated camera and the floor plan
(layoutDocument). Truth: a seated person belongs to its table; a standing/walking person belongs to no table.

Methods:
  bbox_centre      person box centre inside a table's image box expanded by 25%; nearest table centre wins
  bbox_overlap     >= 20% of the person box area inside the expanded table box; largest overlap wins
  foot_point       bottom-centre of the person box back-projected to the floor (z=0), nearest table edge within 75 cm
  head_point       top-centre of the box back-projected to a 130 cm plane (seated head height ~ standing chest height)
  mask_contact     person mask dilated by 4 px touching the table's or its seats' masks; most contact pixels wins
Temporal (sequences): per-frame foot point vs a persistence filter (same table for >= k consecutive frames)."""
from __future__ import annotations
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

from . import metrics as M

METHODS = ("bbox_centre", "bbox_overlap", "foot_point", "head_point", "mask_contact")
ORACLE = "mask_contact+posture_oracle"     # upper bound: uses TRUE posture (not available to a real system)


class Cam:
    """Inverse of synthetic_images.Camera (same conventions)."""

    def __init__(self, params: dict):
        self.pos = np.array(params["position_cm"], float)
        f = np.array(params["target_cm"], float) - self.pos
        self.fwd = f / np.linalg.norm(f)
        right = np.cross(self.fwd, np.array([0, 0, 1.0]))
        if np.linalg.norm(right) < 1e-6:
            right = np.array([1.0, 0, 0])
        self.right = right / np.linalg.norm(right)
        self.up = np.cross(self.right, self.fwd)
        self.W, self.H = params["image"]
        self.f = (self.W / 2) / math.tan(math.radians(params["fov_deg"]) / 2)

    def ray_to_plane(self, u: float, v: float, z: float):
        d = self.fwd + ((u - self.W / 2) / self.f) * self.right - ((v - self.H / 2) / self.f) * self.up
        if abs(d[2]) < 1e-9:
            return None
        s = (z - self.pos[2]) / d[2]
        if s <= 0:
            return None
        p = self.pos + s * d
        return float(p[0]), float(p[1])


def tables_from_layout(layout: dict) -> dict:
    return {e["tableId"]: e for e in layout["elements"] if e["type"] == "table"}


def dist_to_table(x: float, y: float, t: dict) -> float:
    """Distance (cm) from a floor point to the table footprint (0 inside)."""
    if t["shape"] == "round":
        return max(0.0, math.hypot(x - t["x"], y - t["y"]) - t["w"] / 2)
    r = math.radians(-t["rotation"])
    dx, dy = x - t["x"], y - t["y"]
    lx, ly = dx * math.cos(r) - dy * math.sin(r), dx * math.sin(r) + dy * math.cos(r)
    ex, ey = max(0.0, abs(lx) - t["w"] / 2), max(0.0, abs(ly) - t["h"] / 2)
    return math.hypot(ex, ey)


def _expand(b, k=0.25):
    x, y, w, h = b
    return [x - w * k / 2, y - h * k / 2, w * (1 + k), h * (1 + k)]


def _inside(px, py, b):
    return b[0] <= px <= b[0] + b[2] and b[1] <= py <= b[1] + b[3]


def _inter(a, b):
    iw = max(0.0, min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0]))
    ih = max(0.0, min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1]))
    return iw * ih


def assign_image(method: str, person: dict, tables_img: dict, cam: Cam | None, tables_plan: dict, mask=None, seat_oids=None,
                 radius_cm: float = 75.0):
    """Return the table id a method associates with one person, or None."""
    x, y, w, h = person["bbox"]
    if method == "bbox_centre":
        cx, cy = x + w / 2, y + h / 2
        hits = [(math.hypot(cx - (b[0] + b[2] / 2), cy - (b[1] + b[3] / 2)), t) for t, b in tables_img.items() if _inside(cx, cy, _expand(b))]
        return min(hits)[1] if hits else None
    if method == "bbox_overlap":
        hits = [(_inter(person["bbox"], _expand(b)) / max(w * h, 1), t) for t, b in tables_img.items()]
        hits = [hh for hh in hits if hh[0] >= 0.2]
        return max(hits)[1] if hits else None
    if method in ("foot_point", "head_point"):
        u, v, z = (x + w / 2, y + h, 0.0) if method == "foot_point" else (x + w / 2, y, 130.0)
        p = cam.ray_to_plane(u, v, z)
        if p is None:
            return None
        hits = [(dist_to_table(p[0], p[1], t), tid) for tid, t in tables_plan.items()]
        hits = [hh for hh in hits if hh[0] <= radius_cm]
        return min(hits)[1] if hits else None
    if method == "mask_contact":
        from scipy.ndimage import binary_dilation
        pm = mask == person["oid"]
        if not pm.any():
            return None
        ring = binary_dilation(pm, iterations=4) & ~pm
        vals = mask[ring]
        best, bt = 0, None
        for tid, oids in seat_oids.items():
            c = int(np.isin(vals, list(oids)).sum())
            if c > best:
                best, bt = c, tid
        return bt
    raise ValueError(method)


def image_study(root: Path, limit: int | None = None) -> dict:
    from PIL import Image
    rows = []
    per_method_tables = {m: [] for m in METHODS + (ORACLE,)}
    n_img = 0
    with open(root / "synthetic" / "images" / "samples.jsonl") as f:
        for line in f:
            s = json.loads(line)
            if limit and n_img >= limit:
                break
            n_img += 1
            cam = Cam(s["camera"])
            plan = tables_from_layout(s["layout"])
            mask = np.asarray(Image.open(root / s["mask_path"])).astype(np.int64)
            tables_img = {o["table_id"]: o["bbox"] for o in s["objects"] if o["class"] == "dining_table" and "table_id" in o}
            seat_oids = defaultdict(set)
            for o in s["objects"]:
                if o["class"] in ("dining_table", "chair", "booth") and "table_id" in o:
                    seat_oids[o["table_id"]].add(int(o["id"].split("#")[1]))
            truth_count = Counter()
            pred_count = {m: Counter() for m in METHODS + (ORACLE,)}
            for o in s["objects"]:
                if o["class"] != "person":
                    continue
                p = dict(o, oid=int(o["id"].split("#")[1]))
                truth = o.get("table_id") if o.get("posture") == "seated" else None
                if truth:
                    truth_count[truth] += 1
                r = {"image": s["sample_id"], "viewpoint": s["viewpoint"], "lighting": s["lighting"], "posture": o.get("posture"), "role": o.get("role"),
                     "visible_fraction": o["visible_fraction"], "truth": truth,
                     "vis_bucket": "<0.5" if o["visible_fraction"] < 0.5 else "0.5-0.9" if o["visible_fraction"] < 0.9 else ">=0.9"}
                for m in METHODS:
                    a = assign_image(m, p, tables_img, cam, plan, mask, seat_oids)
                    r[m] = a
                    if a:
                        pred_count[m][a] += 1
                r[ORACLE] = r["mask_contact"] if o.get("posture") == "seated" else None
                if r[ORACLE]:
                    pred_count[ORACLE][r[ORACLE]] += 1
                rows.append(r)
            for m in METHODS + (ORACLE,):
                for tid in plan:
                    if tid in tables_img:            # only tables visible in the image are scored
                        per_method_tables[m].append((truth_count[tid], pred_count[m][tid]))
    return {"images": n_img, "persons": len(rows), "summary": {m: _summ(rows, m, per_method_tables[m]) for m in METHODS + (ORACLE,)},
            "oracle_note": f"{ORACLE} uses ground-truth posture; it bounds what a posture classifier could add and is not achievable as reported",
            "by_viewpoint": {m: M.by_stratum(rows, "viewpoint", lambda rr, m=m: _acc(rr, m)) for m in METHODS},
            "by_visibility": {m: M.by_stratum(rows, "vis_bucket", lambda rr, m=m: _acc(rr, m)) for m in METHODS},
            "by_posture": {m: M.by_stratum(rows, "posture", lambda rr, m=m: _acc(rr, m)) for m in METHODS}}


def _acc(rows, m):
    ok = sum(1 for r in rows if r[m] == r["truth"])
    return {"n": len(rows), "accuracy": round(ok / len(rows), 4) if rows else None, "ci95": M.wilson(ok, len(rows))}


def _summ(rows, m, table_pairs):
    seated = [r for r in rows if r["truth"]]
    not_seated = [r for r in rows if not r["truth"]]
    assigned = [r for r in rows if r[m]]
    correct = sum(1 for r in assigned if r[m] == r["truth"])
    wrong_table = sum(1 for r in seated if r[m] and r[m] != r["truth"])
    false_assoc = sum(1 for r in not_seated if r[m])
    occ = M.binary_prf([(t > 0, p > 0) for t, p in table_pairs])
    return {"accuracy": _acc(rows, m), "association_precision": round(correct / len(assigned), 4) if assigned else None,
            "association_precision_ci95": M.wilson(correct, len(assigned)),
            "association_recall": round(sum(1 for r in seated if r[m] == r["truth"]) / len(seated), 4) if seated else None,
            "wrong_table_rate_seated": round(wrong_table / len(seated), 4) if seated else None,
            "false_association_rate_not_seated": round(false_assoc / len(not_seated), 4) if not_seated else None,
            "guest_count": M.count_metrics(table_pairs), "occupancy": {k: occ[k] for k in ("precision", "recall", "accuracy", "precision_ci95", "recall_ci95")}}


def temporal_study(root: Path, generator_prefix: str = "seq2_", ks=(1, 2, 4, 6)) -> dict:
    """Per-frame foot-point association vs persistence filters on sequences with per-frame table truth (v2).
    v2 sequences are named seq2_*; the old default "seq_" matched only v1 sequences, which are then all skipped (0 usable)."""
    out = {}
    seqs = sorted((root / "synthetic" / "tracking").glob(f"{generator_prefix}*/annotations.json"))
    usable = 0
    res = {k: {"frames": 0, "correct": 0, "false_assoc": 0, "not_seated": 0, "transient_false": 0} for k in ks}
    for p in seqs:
        a = json.loads(p.read_text())
        if a.get("generator") != "synthetic_track_v2":
            continue
        usable += 1
        cam, plan = Cam(a["camera"]), tables_from_layout(a["layout"])
        hist = defaultdict(list)                      # track -> per-frame raw assignment
        for fr in a["per_frame"]:
            if fr.get("obstructed"):
                continue
            for pr in fr["persons"]:
                raw = assign_image("foot_point", pr, {}, cam, plan)
                hist[pr["track"]].append((raw, pr.get("table_id"), pr.get("activity")))
        for k in ks:
            st = res[k]
            for tr, seq in hist.items():
                for i, (raw, truth, act) in enumerate(seq):
                    window = [s[0] for s in seq[max(0, i - k + 1): i + 1]]
                    pred = raw if len(window) == k and all(w == raw for w in window) else None
                    st["frames"] += 1
                    st["correct"] += int(pred == truth)
                    if truth is None:
                        st["not_seated"] += 1
                        st["false_assoc"] += int(pred is not None)
                        st["transient_false"] += int(pred is not None and act in ("walking", "walking_past"))
    for k, st in res.items():
        out[f"persist_{k}"] = {"frames": st["frames"], "accuracy": round(st["correct"] / st["frames"], 4) if st["frames"] else None,
                               "accuracy_ci95": M.wilson(st["correct"], st["frames"]),
                               "false_association_rate_not_seated": round(st["false_assoc"] / st["not_seated"], 4) if st["not_seated"] else None,
                               "walking_false_associations": st["transient_false"]}
    if not usable:
        raise RuntimeError(f"no synthetic_track_v2 sequences matched {generator_prefix}* under {root}")
    return {"sequences_v2": usable, "by_persistence_frames": out, "fps": 2.0}
