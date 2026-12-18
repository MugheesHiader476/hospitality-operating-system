"""Scene filtering v2 (P8A.2 §8). Hierarchical zero-shot scene candidates with SigLIP (Apache-2.0, pinned revision)
using several prompts per scene (prompt ensembling), combined with transparent object co-occurrence evidence from
SOURCE labels. Output is ai_candidate scene metadata: never ground truth and never counted as a confirmed restaurant
image. Measured against Open Images human-verified scene labels where available (agreement, not accuracy of a
deployed system: those labels are themselves image-level verifications with their own error rate).

Scenes: restaurant_dining, cafe, bar, hotel_dining, cafeteria, food_court, commercial_kitchen, domestic_dining,
domestic_kitchen, office, meeting_room, transportation, retail, other_indoor, outdoor; 'unknown' when the evidence is
weak (top probability below a floor or the top-2 margin below a minimum)."""
from __future__ import annotations
import time
from collections import Counter, defaultdict

from .config import Layout
from .manifest import Checkpoint, append_jsonl, now, read_jsonl

PROMPTS = {
    "restaurant_dining": ["a restaurant dining room with tables and diners", "people eating at a restaurant table", "a waiter serving food in a restaurant"],
    "cafe": ["a cafe interior with small tables", "people drinking coffee in a cafe", "a coffee shop counter and seating"],
    "bar": ["a bar or pub interior", "people drinking at a bar counter", "a pub with bar stools"],
    "hotel_dining": ["a hotel breakfast room", "a hotel restaurant buffet", "a banquet hall with set tables"],
    "cafeteria": ["a cafeteria with trays and long tables", "a school or office canteen"],
    "food_court": ["a food court in a shopping mall", "fast food counters with shared seating"],
    "commercial_kitchen": ["a commercial restaurant kitchen with stainless steel equipment", "chefs cooking in a professional kitchen"],
    "domestic_dining": ["a family meal at home", "a dining table in a home", "a home dinner party"],
    "domestic_kitchen": ["a home kitchen", "cooking in a kitchen at home"],
    "office": ["an office with desks and computers"],
    "meeting_room": ["a meeting room with a conference table", "people in a business meeting"],
    "transportation": ["the inside of an airplane, train or bus"],
    "retail": ["the inside of a shop or supermarket"],
    "other_indoor": ["an indoor room", "a living room or bedroom"],
    "outdoor": ["an outdoor scene", "people eating outdoors at a picnic", "a street outside"],
}
GROUP = {"restaurant_dining": "food_service_venue", "cafe": "food_service_venue", "bar": "food_service_venue", "hotel_dining": "food_service_venue",
         "cafeteria": "food_service_venue", "food_court": "food_service_venue", "commercial_kitchen": "food_service_venue",
         "domestic_dining": "domestic", "domestic_kitchen": "domestic", "office": "other_indoor_group", "meeting_room": "other_indoor_group",
         "transportation": "other_indoor_group", "retail": "other_indoor_group", "other_indoor": "other_indoor_group", "outdoor": "outdoor_group"}
RESTAURANT_SPECIFIC = {"restaurant_dining", "cafe", "bar", "hotel_dining", "cafeteria", "food_court"}
DINING = {"plate", "bowl", "cup", "glass", "bottle", "cutlery", "food_item", "tray"}


def decide(probs: dict[str, float], objects: set[str], floor: float = 0.05, margin: float = 0.02) -> dict:
    """Combine image-text scores with object evidence. Object evidence never creates a scene by itself; it only
    breaks near-ties toward food-service when dining objects + tables + seating are present (documented rule)."""
    s = dict(probs)
    dining_ctx = bool(objects & DINING) and "dining_table" in objects and bool(objects & {"chair", "bench", "sofa", "booth"})
    if dining_ctx:
        for k in RESTAURANT_SPECIFIC | {"domestic_dining"}:
            s[k] = s[k] * 1.15
    ranked = sorted(s.items(), key=lambda kv: -kv[1])
    (top, p1), (second, p2) = ranked[0], ranked[1]
    group_scores = defaultdict(float)
    for k, v in s.items():
        group_scores[GROUP[k]] = max(group_scores[GROUP[k]], v)
    unknown = p1 < floor or (p1 - p2) < margin * p1
    return {"scene": "unknown" if unknown else top, "scene_raw_top": top, "scene_score": round(p1, 4), "second": second,
            "group": max(group_scores, key=group_scores.get), "dining_context_from_source_labels": dining_ctx,
            "restaurant_specific_candidate": (not unknown) and top in RESTAURANT_SPECIFIC}


def run(lay: Layout, sample_ids: list[str] | None = None, batch: int = 16, model_id: str = "google/siglip-base-patch16-224", revision: str = "main") -> dict:
    from .annotate import _env as _env0, cache_guard, _resolve_revision
    _env0(lay)
    import torch
    from PIL import Image
    from transformers import AutoModel, AutoProcessor
    cache_guard(lay)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    rev = _resolve_revision(model_id, revision)
    proc = AutoProcessor.from_pretrained(model_id, revision=rev)
    model = AutoModel.from_pretrained(model_id, revision=rev).to(device).eval()
    keys = list(PROMPTS)
    flat = [(k, f"This is a photo of {p}.") for k in keys for p in PROMPTS[k]]
    with torch.no_grad():
        t_in = proc(text=[t for _, t in flat], padding="max_length", return_tensors="pt").to(device)
        te = model.get_text_features(**t_in)
        te = te / te.norm(dim=-1, keepdim=True)
    # prompt ensembling: mean of normalised prompt embeddings per scene, renormalised
    import torch as T
    cls_emb = T.stack([te[[i for i, (k, _) in enumerate(flat) if k == key]].mean(0) for key in keys])
    cls_emb = cls_emb / cls_emb.norm(dim=-1, keepdim=True)
    refs = {}
    for f in sorted(lay.path("normalized").glob("*.jsonl")):
        if not f.name.startswith("overlay_"):
            for r in read_jsonl(f):
                refs[r["sample_id"]] = {o["class"] for o in r["objects"]}
    samples = [s for s in read_jsonl(lay.path("processed") / "samples.jsonl") if s["status"] == "ok"]
    if sample_ids is not None:
        want = set(sample_ids)
        samples = [s for s in samples if s["sample_id"] in want]
    out = lay.path("candidates") / "scene_v2.jsonl"
    ck = Checkpoint(lay.path("checkpoints") / "scene_v2.jsonl")
    todo = [s for s in sorted(samples, key=lambda s: s["sample_id"]) if s["sample_id"] not in ck]
    scale, bias = model.logit_scale.exp(), model.logit_bias
    t0 = time.time()
    for i in range(0, len(todo), batch):
        chunk = todo[i:i + batch]
        ims = [Image.open(lay.root / s["path"]).convert("RGB") for s in chunk]
        with torch.no_grad():
            x = proc(images=ims, return_tensors="pt").to(device)
            e = model.get_image_features(**x)
            e = e / e.norm(dim=-1, keepdim=True)
            probs = torch.sigmoid(e @ cls_emb.T * scale + bias).cpu().tolist()
        recs = []
        for s, p in zip(chunk, probs):
            d = decide(dict(zip(keys, p)), refs.get(s["sample_id"], set()))
            recs.append({"sample_id": s["sample_id"], "model": model_id, "model_revision": rev, "provenance": "ai_candidate", **d,
                         "scores": {k: round(v, 4) for k, v in zip(keys, p)}, "method": "siglip prompt-ensemble + source-label co-occurrence tie-break", "at": now()})
        append_jsonl(out, recs)
        for s in chunk:
            ck.mark(s["sample_id"])
    return {"model": model_id, "revision": rev, "scored": len(todo), "seconds": round(time.time() - t0, 1)}


def evaluate_against_openimages(lay: Layout) -> dict:
    """Agreement of scene_v2 with Open Images human-verified image-level scene labels (positive and negative)."""
    from . import metrics as M
    preds = {r["sample_id"]: r for r in read_jsonl(lay.path("candidates") / "scene_v2.jsonl")}
    pairs_food, pairs_rest, n = [], [], 0
    per_label = defaultdict(lambda: Counter())
    for s in read_jsonl(lay.path("processed") / "samples.jsonl"):
        if s.get("source") != "openimages_v7" or s["sample_id"] not in preds:
            continue
        pos, neg = set(s.get("scene_source_labels") or []), set(s.get("scene_source_negatives") or [])
        if not pos and not neg:
            continue
        n += 1
        p = preds[s["sample_id"]]
        # restaurant-type human label (Restaurant/Diner/Fast food/Coffeehouse/Bar/Pub/Tavern/Cafeteria/Canteen/Food court)
        rest_pos = bool(pos & RESTAURANT_SPECIFIC)
        rest_neg = bool(neg & RESTAURANT_SPECIFIC) and not rest_pos
        if rest_pos or rest_neg:
            pairs_rest.append((rest_pos, bool(p["restaurant_specific_candidate"])))
        for lab in pos:
            per_label[lab]["positive"] += 1
            per_label[lab]["predicted_same"] += int(p["scene"] == lab)
            per_label[lab]["predicted_unknown"] += int(p["scene"] == "unknown")
    return {"images_with_human_scene_labels": n, "restaurant_specific_vs_human": M.binary_prf(pairs_rest),
            "per_human_positive_label": {k: dict(v) for k, v in sorted(per_label.items())},
            "caveat": "agreement with Open Images image-level human verifications; zero-shot, uncalibrated; not field accuracy"}
