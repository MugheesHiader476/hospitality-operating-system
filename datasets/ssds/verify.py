"""Candidate-vs-reference measurement. With COCO the reference is the SOURCE's human annotation (provenance
source_provided), not an independent SecureStore review, and the models were trained on COCO train2017 — so these
numbers are 'agreement with source labels' and can never pass the Phase 8A quality gates by themselves."""
from __future__ import annotations
import hashlib
import math
from collections import defaultdict

from .relations import iou, posture

# COCO keypoint sigmas (cocoeval), nose..right ankle
OKS_SIGMAS = [.026, .025, .025, .035, .035, .079, .079, .072, .072, .062, .062, .107, .107, .087, .087, .089, .089]


def wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float] | None:
    if n == 0:
        return None
    p = k / n
    d = 1 + z * z / n
    c = p + z * z / (2 * n)
    r = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return (round((c - r) / d, 4), round((c + r) / d, 4))


def half(group_id: str) -> str:
    """Deterministic grouped partition: 'calibration' or 'evaluation'."""
    return "calibration" if hashlib.sha256(group_id.encode()).digest()[0] % 2 == 0 else "evaluation"


def match(cands: list[dict], refs: list[dict], thr_iou: float = 0.5) -> tuple[list, list, list]:
    """Greedy score-ordered matching within one class. Crowd references absorb matches without counting.
    Returns (matches[(cand, ref, iou)], unmatched_cands, unmatched_refs (non-crowd))."""
    cands = sorted(cands, key=lambda c: -c.get("score", 1.0))
    used, matches, fps = set(), [], []
    normal = [r for r in refs if not r.get("iscrowd")]
    crowd = [r for r in refs if r.get("iscrowd")]
    for c in cands:
        best, bi = 0.0, None
        for i, r in enumerate(normal):
            if i in used:
                continue
            v = iou(c["bbox"], r["bbox"])
            if v > best:
                best, bi = v, i
        if bi is not None and best >= thr_iou:
            used.add(bi)
            matches.append((c, normal[bi], best))
        elif any(iou(c["bbox"], r["bbox"]) >= thr_iou or _inside(c["bbox"], r["bbox"]) for r in crowd):
            continue
        else:
            fps.append(c)
    return matches, fps, [r for i, r in enumerate(normal) if i not in used]


def _inside(a, b) -> bool:
    return a[0] >= b[0] and a[1] >= b[1] and a[0] + a[2] <= b[0] + b[2] and a[1] + a[3] <= b[1] + b[3]


def per_class_counts(pairs: list[tuple[dict, dict]], classes: list[str], thresholds: dict[str, float]) -> dict:
    """pairs: (normalized record, candidate record). Returns per-class tp/fp/fn/iou75 at the given thresholds."""
    out = {c: {"tp": 0, "fp": 0, "fn": 0, "iou75": 0, "images": 0} for c in classes}
    for ref, cand in pairs:
        for c in classes:
            refs = [o for o in ref["objects"] if o["class"] == c]
            cs = [o for o in cand["objects"] if o["class"] == c and o["score"] >= thresholds.get(c, 0.5)]
            if not refs and not cs:
                continue
            m, fp, fn = match(cs, refs)
            o = out[c]
            o["tp"] += len(m); o["fp"] += len(fp); o["fn"] += len(fn); o["images"] += 1
            o["iou75"] += sum(1 for *_, v in m if v >= 0.75)
    for c, o in out.items():
        o["precision"] = round(o["tp"] / (o["tp"] + o["fp"]), 4) if o["tp"] + o["fp"] else None
        o["recall"] = round(o["tp"] / (o["tp"] + o["fn"]), 4) if o["tp"] + o["fn"] else None
        o["precision_ci95"] = wilson(o["tp"], o["tp"] + o["fp"])
        o["recall_ci95"] = wilson(o["tp"], o["tp"] + o["fn"])
        o["matched_iou75_fraction"] = round(o["iou75"] / o["tp"], 4) if o["tp"] else None
    return out


def choose_thresholds(pairs, classes, grid=None, target_precision=0.9, min_support=10) -> dict:
    """Class-specific thresholds chosen on the calibration half only: lowest threshold whose precision meets the target
    with >= min_support matches; else the max-F1 threshold; classes without support get 'insufficient_support'."""
    grid = grid or [round(0.15 + 0.05 * i, 2) for i in range(17)]
    chosen = {}
    for c in classes:
        rows = []
        for t in grid:
            o = per_class_counts(pairs, [c], {c: t})[c]
            rows.append((t, o))
        support = rows[0][1]["tp"] + rows[0][1]["fn"]
        if support < min_support:
            chosen[c] = {"threshold": None, "rule": "insufficient_support", "support": support}
            continue
        ok = [(t, o) for t, o in rows if o["precision"] is not None and o["precision"] >= target_precision and o["tp"] >= min_support]
        if ok:
            t, o = ok[0]
            chosen[c] = {"threshold": t, "rule": f"min threshold with calibration precision>={target_precision}", "support": support,
                         "calibration_precision": o["precision"], "calibration_recall": o["recall"]}
        else:
            def f1(o):
                p, r = o["precision"] or 0, o["recall"] or 0
                return 2 * p * r / (p + r) if p + r else 0
            t, o = max(rows, key=lambda z: f1(z[1]))
            chosen[c] = {"threshold": t, "rule": "max-F1 (precision target not reachable)", "support": support,
                         "calibration_precision": o["precision"], "calibration_recall": o["recall"]}
    return chosen


def calibration(pairs, classes, bins: int = 10) -> dict:
    """Expected calibration error of candidate scores vs 'matched a source label' over all candidates >= 0.15."""
    acc = defaultdict(lambda: [0, 0, 0.0])
    for ref, cand in pairs:
        for c in classes:
            refs = [o for o in ref["objects"] if o["class"] == c]
            cs = [o for o in cand["objects"] if o["class"] == c]
            m, fp, _ = match(cs, refs)
            for o, hit in [(x[0], 1) for x in m] + [(x, 0) for x in fp]:
                b = min(int(o["score"] * bins), bins - 1)
                acc[b][0] += hit; acc[b][1] += 1; acc[b][2] += o["score"]
    n = sum(v[1] for v in acc.values())
    ece = sum(abs(v[0] / v[1] - v[2] / v[1]) * v[1] / n for v in acc.values() if v[1]) if n else None
    return {"ece": round(ece, 4) if ece is not None else None, "candidates": n,
            "bins": {f"{b / bins:.1f}-{(b + 1) / bins:.1f}": {"n": v[1], "match_rate": round(v[0] / v[1], 3), "mean_score": round(v[2] / v[1], 3)}
                     for b, v in sorted(acc.items())}}


def oks(gt_kp: list, pred_kp: list, area: float) -> float | None:
    s2 = max(area, 1.0)
    num = den = 0.0
    for i in range(17):
        if gt_kp[3 * i + 2] > 0:
            dx, dy = gt_kp[3 * i] - pred_kp[3 * i], gt_kp[3 * i + 1] - pred_kp[3 * i + 1]
            k2 = (2 * OKS_SIGMAS[i]) ** 2
            num += math.exp(-(dx * dx + dy * dy) / (2 * s2 * k2))
            den += 1
    return num / den if den else None


def keypoint_agreement(pairs_pose: list[tuple[dict, dict]]) -> dict:
    """ViTPose (on RT-DETR person boxes) vs COCO source keypoints, matched by box IoU >= 0.5; plus posture-rule
    agreement when the same rule is applied to source and predicted keypoints (both remain candidates)."""
    oks_vals, post = [], defaultdict(int)
    for ref, pose in pairs_pose:
        refs = [o for o in ref["objects"] if o["class"] == "person" and o.get("keypoints") and (o.get("num_keypoints") or 0) >= 5 and not o["iscrowd"]]
        cands = [{"bbox": p["bbox"], "score": p["det_score"], "p": p} for p in pose["persons"]]
        m, _, _ = match(cands, refs)
        for c, r, _ in m:
            v = oks(r["keypoints"], c["p"]["keypoints"], r.get("area") or r["bbox"][2] * r["bbox"][3])
            if v is not None:
                oks_vals.append(v)
            ps, _ = posture(r["keypoints"])
            post[(ps, c["p"]["posture"])] += 1
    oks_vals.sort()
    n = len(oks_vals)
    agree = sum(v for (a, b), v in post.items() if a == b and a != "unknown")
    decided = sum(v for (a, b), v in post.items() if a != "unknown" and b != "unknown")
    return {"matched_persons": n, "oks_mean": round(sum(oks_vals) / n, 4) if n else None,
            "oks_median": round(oks_vals[n // 2], 4) if n else None, "oks_ge_0_75_fraction": round(sum(v >= .75 for v in oks_vals) / n, 4) if n else None,
            "posture_rule_confusion(source_kp->pred_kp)": {f"{a}->{b}": v for (a, b), v in sorted(post.items())},
            "posture_rule_agreement_when_both_decided": round(agree / decided, 4) if decided else None,
            "posture_rule_agreement_ci95": wilson(agree, decided)}


def disagreement(a: dict, b: dict, thresholds: dict) -> list[dict]:
    """Objects one detector family reports (above its class threshold) that the other does not (IoU 0.5, same class)."""
    out = []
    classes = {o["class"] for o in a["objects"]} | {o["class"] for o in b["objects"]}
    for c in classes:
        t = thresholds.get(c) or 0.5
        ca = [o for o in a["objects"] if o["class"] == c and o["score"] >= t]
        cb = [dict(o, iscrowd=0) for o in b["objects"] if o["class"] == c and o["score"] >= t]
        _, only_a, only_b = match(ca, cb)
        out += [{"class": c, "bbox": o["bbox"], "score": o["score"], "only_in": a["model"]} for o in only_a]
        out += [{"class": c, "bbox": o["bbox"], "score": o["score"], "only_in": b["model"]} for o in only_b]
    return out
