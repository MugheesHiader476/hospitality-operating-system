"""Rule-based candidate derivations: posture from keypoints, person-table association and table occupancy.
Everything produced here is provenance 'heuristic_candidate' — evidence for review, never ground truth."""
from __future__ import annotations

# COCO-17 indices
L_SH, R_SH, L_HIP, R_HIP, L_KNEE, R_KNEE, L_ANK, R_ANK = 5, 6, 11, 12, 13, 14, 15, 16
RULE_VERSION = "posture-rule-1/assoc-rule-1"


def _pt(kp, i, min_vis=1, scores=None, min_score=0.3):
    x, y, v = kp[3 * i], kp[3 * i + 1], kp[3 * i + 2]
    if scores is not None:
        return (x, y) if scores[i] >= min_score else None
    return (x, y) if v >= min_vis else None


def _mid(a, b):
    if a and b:
        return ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    return a or b


def posture(kp: list[float], scores: list[float] | None = None) -> tuple[str, str]:
    """Return (posture, rationale). Seated: thighs near-horizontal relative to torso length. Standing: thighs and shins
    near-vertical and extended. Otherwise unknown. Camera viewpoint can defeat this (overhead views) — hence candidate."""
    sh = _mid(_pt(kp, L_SH, scores=scores), _pt(kp, R_SH, scores=scores))
    hip = _mid(_pt(kp, L_HIP, scores=scores), _pt(kp, R_HIP, scores=scores))
    knee = _mid(_pt(kp, L_KNEE, scores=scores), _pt(kp, R_KNEE, scores=scores))
    ank = _mid(_pt(kp, L_ANK, scores=scores), _pt(kp, R_ANK, scores=scores))
    if not (sh and hip and knee):
        return "unknown", "missing shoulder/hip/knee keypoints"
    torso = abs(hip[1] - sh[1])
    if torso < 5:
        return "unknown", "torso not vertical/too small (lying, overhead or tiny)"
    thigh_dy, thigh_dx = knee[1] - hip[1], abs(knee[0] - hip[0])
    if thigh_dy < 0.45 * torso and thigh_dx > 0.25 * torso:
        return "seated", f"thigh_dy/torso={thigh_dy / torso:.2f}"
    if thigh_dy > 0.7 * torso and (ank is None or ank[1] - knee[1] > 0.5 * torso):
        return "standing", f"thigh_dy/torso={thigh_dy / torso:.2f}"
    return "unknown", f"ambiguous thigh_dy/torso={thigh_dy / torso:.2f}"


def iou(a, b) -> float:
    ax2, ay2, bx2, by2 = a[0] + a[2], a[1] + a[3], b[0] + b[2], b[1] + b[3]
    iw, ih = max(0.0, min(ax2, bx2) - max(a[0], b[0])), max(0.0, min(ay2, by2) - max(a[1], b[1]))
    inter = iw * ih
    union = a[2] * a[3] + b[2] * b[3] - inter
    return inter / union if union > 0 else 0.0


def ioa(a, b) -> float:
    """Intersection over area of a."""
    ax2, ay2, bx2, by2 = a[0] + a[2], a[1] + a[3], b[0] + b[2], b[1] + b[3]
    iw, ih = max(0.0, min(ax2, bx2) - max(a[0], b[0])), max(0.0, min(ay2, by2) - max(a[1], b[1]))
    return iw * ih / (a[2] * a[3]) if a[2] * a[3] > 0 else 0.0


def expand(b, f: float):
    dx, dy = b[2] * f, b[3] * f
    return [b[0] - dx, b[1] - dy, b[2] + 2 * dx, b[3] + 2 * dy]


def associate(persons: list[dict], tables: list[dict], min_ioa: float = 0.15) -> list[dict]:
    """person_at_table candidates: the lower half of a person box overlapping a table box expanded by 15%."""
    rel = []
    for p in persons:
        x, y, w, h = p["bbox"]
        lower = [x, y + h / 2, w, h / 2]
        best = max(((ioa(lower, expand(t["bbox"], 0.15)), t) for t in tables), default=(0, None), key=lambda z: z[0])
        if best[1] is not None and best[0] >= min_ioa:
            rel.append({"relation": "person_at_table", "subject": p["id"], "object": best[1]["id"], "score": round(best[0], 3),
                        "provenance": "heuristic_candidate", "rule": RULE_VERSION})
    return rel


def occupancy(tables: list[dict], persons: list[dict], relations: list[dict], width: int, height: int,
              person_coverage: str) -> list[dict]:
    """Visual table observation candidates (not readiness, not billing)."""
    out = []
    for t in tables:
        x, y, w, h = t["bbox"]
        at_border = x <= 2 or y <= 2 or x + w >= width - 2 or y + h >= height - 2
        linked = [r["subject"] for r in relations if r["object"] == t["id"]]
        seated = [p for p in persons if p["id"] in linked and p.get("posture") == "seated"]
        if seated:
            state, why = "occupied", f"{len(seated)} seated person(s) associated"
        elif linked:
            state, why = "unknown", "associated person(s) not seated (could be staff, passer-by or standing guest)"
        elif at_border:
            state, why = "partially_observed", "table box touches image border"
        elif person_coverage == "exhaustive":
            state, why = "empty", "no person associated; persons exhaustively annotated in source"
        else:
            state, why = "unknown", "no person associated but person coverage not exhaustive"
        out.append({"table": t["id"], "observation": state, "guest_count_candidate": len(seated), "rationale": why,
                    "provenance": "heuristic_candidate", "rule": RULE_VERSION})
    return out
