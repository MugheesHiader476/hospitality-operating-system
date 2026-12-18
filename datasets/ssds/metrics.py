"""Evaluation metrics (P8A.2). Pure functions with hand-checked tests. Used for annotation-agreement studies now and
for model evaluation in 8B. Nothing here creates labels; every metric needs a reference supplied by the caller.

Boxes are [x, y, w, h]. Detection AP follows COCO: per class, detections sorted by score, greedy matching at an IoU
threshold, crowd/ignore references absorb matches without counting, 101-point interpolated precision."""
from __future__ import annotations
import math
import random
from collections import defaultdict

import numpy as np


def iou(a, b) -> float:
    ax2, ay2, bx2, by2 = a[0] + a[2], a[1] + a[3], b[0] + b[2], b[1] + b[3]
    iw, ih = max(0.0, min(ax2, bx2) - max(a[0], b[0])), max(0.0, min(ay2, by2) - max(a[1], b[1]))
    inter = iw * ih
    u = a[2] * a[3] + b[2] * b[3] - inter
    return inter / u if u > 0 else 0.0


def wilson(k: int, n: int, z: float = 1.96) -> list[float] | None:
    if n == 0:
        return None
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return [round(max(0.0, c - h), 4), round(min(1.0, c + h), 4)]


def _match_image(dets, refs, thr):
    """dets: [(score, box)], refs: [(box, ignore)]. Returns (score, tp, matched_iou) per detection. Highest score first: match the best unused non-ignored reference
    with IoU >= thr (TP); otherwise, if it overlaps an ignore region (crowd/group-of) at >= thr, it is ignored (None);
    otherwise FP. Returns ([(score, True|False|None)], number of non-ignored references)."""
    used = set()
    out = []
    for s, b in sorted(dets, key=lambda x: -x[0]):
        best, bj = thr, -1
        for j, (rb, ign) in enumerate(refs):
            if ign or j in used:
                continue
            v = iou(b, rb)
            if v >= best:
                best, bj = v, j
        if bj >= 0:
            used.add(bj)
            out.append((s, True, best))
        elif any(ign and iou(b, rb) >= thr for rb, ign in refs):
            out.append((s, None, None))
        else:
            out.append((s, False, None))
    return out, sum(1 for _, ign in refs if not ign)


def average_precision(per_image: dict, thr: float = 0.5) -> dict:
    """per_image: {image_id: {"dets": [(score, box)], "refs": [(box, ignore_bool)]}} for ONE class.
    Returns AP (101-point), precision/recall at every score, n_refs."""
    scored, n_ref = [], 0
    for im in per_image.values():
        m, n = _match_image(im["dets"], im["refs"], thr)
        n_ref += n
        scored += [x[:2] for x in m if x[1] is not None]
    if n_ref == 0:
        return {"ap": None, "n_refs": 0, "n_dets": len(scored)}
    scored.sort(key=lambda x: -x[0])
    tp = np.cumsum([1 if t else 0 for _, t in scored]) if scored else np.array([])
    fp = np.cumsum([0 if t else 1 for _, t in scored]) if scored else np.array([])
    rec = tp / n_ref if len(scored) else np.array([])
    prec = tp / np.maximum(tp + fp, 1e-12) if len(scored) else np.array([])
    # monotone precision envelope
    env = prec.copy()
    for i in range(len(env) - 2, -1, -1):
        env[i] = max(env[i], env[i + 1])
    pts = np.linspace(0, 1, 101)
    ap = 0.0
    for r in pts:
        idx = np.searchsorted(rec, r, side="left")
        ap += env[idx] if idx < len(env) else 0.0
    return {"ap": float(ap / 101), "n_refs": n_ref, "n_dets": len(scored),
            "max_recall": float(rec[-1]) if len(rec) else 0.0}


def detection_summary(per_class: dict, thresholds=(0.5, 0.75)) -> dict:
    """per_class: {cls: per_image dict as above}. AP50, AP75 and mAP@[.5:.95] per class plus macro means."""
    out = {}
    for c, data in per_class.items():
        aps = {t: average_precision(data, t)["ap"] for t in np.round(np.arange(0.5, 0.96, 0.05), 2)}
        r50 = average_precision(data, 0.5)
        out[c] = {"AP50": aps[0.5], "AP75": aps[0.75], "mAP": (float(np.mean([v for v in aps.values()])) if aps[0.5] is not None else None),
                  "n_refs": r50["n_refs"], "n_dets": r50["n_dets"]}
    valid = [v for v in out.values() if v["AP50"] is not None]
    macro = {k: (float(np.mean([v[k] for v in valid])) if valid else None) for k in ("AP50", "AP75", "mAP")}
    return {"per_class": out, "macro": macro}


def prf_at_threshold(per_image: dict, score_thr: float, iou_thr: float = 0.5) -> dict:
    tp = fp = n_ref = 0
    ious = []
    for im in per_image.values():
        dets = [(s, b) for s, b in im["dets"] if s >= score_thr]
        m, n = _match_image(dets, im["refs"], iou_thr)
        n_ref += n
        tp += sum(1 for _, t, _ in m if t)
        fp += sum(1 for _, t, _ in m if t is False)
        ious += [v for _, t, v in m if t]          # true-positive pairs only (duplicates are FPs and excluded)
    p = tp / (tp + fp) if tp + fp else None
    r = tp / n_ref if n_ref else None
    f1 = 2 * p * r / (p + r) if p and r else 0.0 if (p is not None and r is not None) else None
    return {"precision": p, "recall": r, "f1": f1, "tp": tp, "fp": fp, "fn": n_ref - tp, "n_refs": n_ref,
            "precision_ci95": wilson(tp, tp + fp), "recall_ci95": wilson(tp, n_ref),
            "iou75_fraction": (sum(1 for v in ious if v >= 0.75) / len(ious)) if ious else None}


def bootstrap_ci(per_image: dict, fn, n: int = 200, seed: int = 8) -> list[float] | None:
    """Image-level bootstrap 95% interval for any statistic fn(per_image_subset) -> float|None."""
    keys = sorted(per_image)
    if not keys:
        return None
    rng = random.Random(seed)
    vals = []
    for _ in range(n):
        sample = {}
        for i in range(len(keys)):
            k = keys[rng.randrange(len(keys))]
            sample[(k, i)] = per_image[k]
        v = fn(sample)
        if v is not None:
            vals.append(v)
    if not vals:
        return None
    vals.sort()
    return [round(vals[int(0.025 * (len(vals) - 1))], 4), round(vals[int(0.975 * (len(vals) - 1))], 4)]


def count_metrics(pairs: list[tuple[int, int]]) -> dict:
    """pairs: (reference_count, predicted_count) per table or image."""
    n = len(pairs)
    if not n:
        return {"n": 0}
    exact = sum(1 for r, p in pairs if r == p)
    return {"n": n, "exact_accuracy": exact / n, "exact_ci95": wilson(exact, n), "mae": sum(abs(r - p) for r, p in pairs) / n,
            "mean_signed_error": sum(p - r for r, p in pairs) / n}


def binary_prf(pairs: list[tuple[bool, bool]]) -> dict:
    """pairs: (reference_positive, predicted_positive), e.g. table occupied."""
    tp = sum(1 for r, p in pairs if r and p)
    fp = sum(1 for r, p in pairs if not r and p)
    fn = sum(1 for r, p in pairs if r and not p)
    tn = sum(1 for r, p in pairs if not r and not p)
    p = tp / (tp + fp) if tp + fp else None
    r = tp / (tp + fn) if tp + fn else None
    return {"n": len(pairs), "precision": p, "recall": r, "accuracy": (tp + tn) / len(pairs) if pairs else None,
            "precision_ci95": wilson(tp, tp + fp), "recall_ci95": wilson(tp, tp + fn), "tp": tp, "fp": fp, "fn": fn, "tn": tn}


# ---------------- tracking ----------------

def _hungarian(cost):
    from scipy.optimize import linear_sum_assignment
    return linear_sum_assignment(cost)


def idf1(gt: dict, pr: dict, thr: float = 0.5) -> dict:
    """gt/pr: {frame: {track_id: box}}. Global min-cost ID assignment (Ristani et al. 2016)."""
    gt_ids = sorted({t for f in gt.values() for t in f})
    pr_ids = sorted({t for f in pr.values() for t in f})
    if not gt_ids and not pr_ids:
        return {"idf1": None}
    gi, pi = {t: i for i, t in enumerate(gt_ids)}, {t: i for i, t in enumerate(pr_ids)}
    overlap = np.zeros((len(gt_ids), len(pr_ids)))
    gt_len = np.zeros(len(gt_ids))
    pr_len = np.zeros(len(pr_ids))
    for f in set(gt) | set(pr):
        g, p = gt.get(f, {}), pr.get(f, {})
        for t in g:
            gt_len[gi[t]] += 1
        for t in p:
            pr_len[pi[t]] += 1
        for tg, bg in g.items():
            for tp_, bp in p.items():
                if iou(bg, bp) >= thr:
                    overlap[gi[tg], pi[tp_]] += 1
    n, m = len(gt_ids), len(pr_ids)
    big = np.zeros((n + m, n + m))
    # cost of matching = FN + FP for the pair; unmatched rows/cols pay their full length
    for i in range(n):
        for j in range(m):
            big[i, j] = gt_len[i] + pr_len[j] - 2 * overlap[i, j]
    big[:n, m:] = 1e9
    for i in range(n):
        big[i, m + i] = gt_len[i]
    big[n:, :m] = 1e9
    for j in range(m):
        big[n + j, j] = pr_len[j]
    big[n:, m:] = 0
    r, c = _hungarian(big)
    idtp = sum(overlap[i, j] for i, j in zip(r, c) if i < n and j < m)
    idfp, idfn = pr_len.sum() - idtp, gt_len.sum() - idtp
    return {"idf1": float(2 * idtp / (2 * idtp + idfp + idfn)) if (2 * idtp + idfp + idfn) else None,
            "idp": float(idtp / (idtp + idfp)) if idtp + idfp else None, "idr": float(idtp / (idtp + idfn)) if idtp + idfn else None}


def hota(gt: dict, pr: dict, alphas=np.arange(0.05, 0.96, 0.05)) -> dict:
    """HOTA (Luiten et al. 2021), following the TrackEval definition: per alpha, Hungarian matching per frame on a
    similarity that favours globally co-occurring id pairs, DetA = TP/(TP+FN+FP), AssA = mean over TPs of
    TPA/(TPA+FNA+FPA); HOTA_alpha = sqrt(DetA*AssA); HOTA = mean over alphas."""
    frames = sorted(set(gt) | set(pr))
    gt_ids = sorted({t for f in gt.values() for t in f})
    pr_ids = sorted({t for f in pr.values() for t in f})
    gi, pi = {t: i for i, t in enumerate(gt_ids)}, {t: i for i, t in enumerate(pr_ids)}
    # global potential-match counts (similarity-weighted), as in TrackEval
    pot = np.zeros((len(gt_ids), len(pr_ids)))
    gt_cnt, pr_cnt = np.zeros(len(gt_ids)), np.zeros(len(pr_ids))
    sims = {}
    for f in frames:
        g, p = gt.get(f, {}), pr.get(f, {})
        gl, pl = list(g), list(p)
        S = np.array([[iou(g[a], p[b]) for b in pl] for a in gl]) if gl and pl else np.zeros((len(gl), len(pl)))
        sims[f] = (gl, pl, S)
        if S.size:
            denom = S.sum(0)[None, :] + S.sum(1)[:, None] - S
            norm = np.divide(S, denom, out=np.zeros_like(S), where=denom > 0)
            for a, ta in enumerate(gl):
                for b, tb in enumerate(pl):
                    pot[gi[ta], pi[tb]] += norm[a, b]
        for t in gl:
            gt_cnt[gi[t]] += 1
        for t in pl:
            pr_cnt[pi[t]] += 1
    gsize = gt_cnt[:, None] + pr_cnt[None, :] - pot if pot.size else pot
    glob = np.divide(pot, gsize, out=np.zeros_like(pot), where=gsize > 0) if pot.size else pot
    res = []
    for alpha in alphas:
        tp = fn = fp = 0
        match_counts = np.zeros((len(gt_ids), len(pr_ids)))
        for f in frames:
            gl, pl, S = sims[f]
            if not gl or not pl:
                fn += len(gl)
                fp += len(pl)
                continue
            score = np.array([[glob[gi[a], pi[b]] * 1000 + S[ia, ib] for ib, b in enumerate(pl)] for ia, a in enumerate(gl)])
            r, c = _hungarian(-score)
            ok = [(i, j) for i, j in zip(r, c) if S[i, j] >= alpha - 1e-12]
            tp += len(ok)
            fn += len(gl) - len(ok)
            fp += len(pl) - len(ok)
            for i, j in ok:
                match_counts[gi[gl[i]], pi[pl[j]]] += 1
        if tp == 0:
            res.append((0.0, 0.0, 0.0))
            continue
        det = tp / (tp + fn + fp)
        ass_num = 0.0
        for i, j in zip(*np.nonzero(match_counts)):
            tpa = match_counts[i, j]
            ass_num += tpa * (tpa / (gt_cnt[i] + pr_cnt[j] - tpa))
        ass = ass_num / tp
        res.append((math.sqrt(det * ass), det, ass))
    arr = np.array(res)
    return {"hota": float(arr[:, 0].mean()), "deta": float(arr[:, 1].mean()), "assa": float(arr[:, 2].mean())}


# ---------------- temporal events ----------------

def tiou(a, b) -> float:
    inter = max(0.0, min(a[1], b[1]) - max(a[0], b[0]))
    union = max(a[1], b[1]) - min(a[0], b[0])
    if union <= 0:
        return 1.0 if abs(a[0] - b[0]) < 1e-9 else 0.0   # instantaneous events: equal times
    return inter / union


def temporal_events(ref: list[dict], pred: list[dict], tiou_thr: float = 0.5, instant_tol_s: float = 1.0) -> dict:
    """Events {event, start_s, end_s[, table_id]}. Same type (and table when both give one) required. Instantaneous
    events (start==end) match within instant_tol_s. Greedy by tIoU. Reports P/R/F1 and mean |boundary| error."""
    used = set()
    tp, errs = 0, []
    for p in pred:
        best, bj = -1.0, -1
        for j, r in enumerate(ref):
            if j in used or r["event"] != p["event"]:
                continue
            if r.get("table_id") and p.get("table_id") and r["table_id"] != p["table_id"]:
                continue
            inst = r["end_s"] - r["start_s"] < 1e-9 and p["end_s"] - p["start_s"] < 1e-9
            v = (1.0 if abs(r["start_s"] - p["start_s"]) <= instant_tol_s else 0.0) if inst else tiou((r["start_s"], r["end_s"]), (p["start_s"], p["end_s"]))
            if v >= tiou_thr and v > best:
                best, bj = v, j
        if bj >= 0:
            used.add(bj)
            tp += 1
            r = ref[bj]
            errs.append((abs(r["start_s"] - p["start_s"]) + abs(r["end_s"] - p["end_s"])) / 2)
    P = tp / len(pred) if pred else None
    R = tp / len(ref) if ref else None
    return {"precision": P, "recall": R, "f1": (2 * P * R / (P + R)) if P and R else 0.0 if P is not None and R is not None else None,
            "tp": tp, "n_ref": len(ref), "n_pred": len(pred), "mean_boundary_error_s": (sum(errs) / len(errs)) if errs else None,
            "precision_ci95": wilson(tp, len(pred)), "recall_ci95": wilson(tp, len(ref))}


def by_stratum(rows: list[dict], key: str, fn) -> dict:
    """Group rows by row[key] (e.g. lighting, occlusion, viewpoint) and apply fn to each group."""
    g = defaultdict(list)
    for r in rows:
        g[r.get(key, "unknown")].append(r)
    return {k: fn(v) for k, v in sorted(g.items())}
