"""Candidate ensembling (P8A.2 §10). Fuses AI candidate boxes from several models into ai_ensemble_candidate records
with explicit agreement metadata. Never reads or writes source labels: fusion output is stored separately and keeps
the contributing model ids, so agreement is evidence for review priority, NOT correctness (models share biases).

Weighted Box Fusion (Solovyev et al. 2021): per class, boxes sorted by score are clustered greedily against the
running fused box at IoU >= thr; the fused box is the score-weighted mean of cluster members; the fused score is the
mean score rescaled by min(n_models_in_cluster, n_models) / n_models, so single-model boxes are down-weighted.
`nms` keeps the single highest-scoring box per cluster instead (for comparison)."""
from __future__ import annotations
from collections import defaultdict

from .metrics import iou


def _xyxy(b):
    return [b[0], b[1], b[0] + b[2], b[1] + b[3]]


def _xywh(b):
    return [b[0], b[1], b[2] - b[0], b[3] - b[1]]


def fuse(per_model: dict[str, list[dict]], thr: float = 0.55, method: str = "wbf", weights: dict[str, float] | None = None,
         skip_below: float = 0.0) -> list[dict]:
    """per_model: {model_id: [{"class", "bbox" [x,y,w,h], "score"}]} for ONE image.
    Returns fused candidates: {"class","bbox","score","models","n_models","support","agreement", "provenance"}."""
    models = sorted(per_model)
    n_models = len(models) or 1
    weights = weights or {m: 1.0 for m in models}
    by_cls = defaultdict(list)
    for m in models:
        for o in per_model[m]:
            if o["score"] >= skip_below:
                by_cls[o["class"]].append((o["score"] * weights.get(m, 1.0), m, _xyxy(o["bbox"]), o["score"]))
    out = []
    for cls, boxes in sorted(by_cls.items()):
        boxes.sort(key=lambda x: (-x[0], x[1]))
        clusters: list[dict] = []
        for ws, m, b, raw in boxes:
            best, bc = thr, None
            for c in clusters:
                v = iou(_xywh(c["fused"]), _xywh(b))
                if v >= best:
                    best, bc = v, c
            if bc is None:
                clusters.append({"members": [(ws, m, b, raw)], "fused": list(b)})
                continue
            bc["members"].append((ws, m, b, raw))
            tot = sum(x[0] for x in bc["members"]) or 1e-9
            bc["fused"] = [sum(x[0] * x[2][k] for x in bc["members"]) / tot for k in range(4)]
        for c in clusters:
            mem = c["members"]
            ms = sorted({x[1] for x in mem})
            if method == "nms":
                top = max(mem, key=lambda x: x[0])
                box, score = top[2], top[3]
            else:
                box = c["fused"]
                score = sum(x[3] for x in mem) / len(mem) * min(len(ms), n_models) / n_models
            out.append({"class": cls, "bbox": [round(v, 2) for v in _xywh(box)], "score": round(score, 4),
                        "mean_model_score": round(sum(x[3] for x in mem) / len(mem), 4), "models": ms,
                        "n_models": len(ms), "support": len(mem), "agreement": "all_models" if len(ms) == n_models else ("single_model" if len(ms) == 1 else "partial"),
                        "provenance": "ai_ensemble_candidate"})
    return out


def disagreements(fused: list[dict], score_floor: float = 0.5) -> list[dict]:
    """Fused candidates that only some models produced (review priority input; not an error claim)."""
    return [f for f in fused if f["agreement"] != "all_models" and f["mean_model_score"] >= score_floor]
