"""Semantic scene filtering and embedding similarity with SigLIP (google/siglip-base-patch16-224, Apache-2.0).
Environment tags are ai_candidate scene attributes (zero-shot, uncalibrated, never ground truth). Embedding pairs above
a very high cosine threshold are reported as semantic near-duplicates and merged into duplicate groups only at >= MERGE."""
from __future__ import annotations
import time

from .config import Layout
from .manifest import Checkpoint, append_jsonl, now, read_jsonl

MODEL = "google/siglip-base-patch16-224"
ENVIRONMENTS = {
    "restaurant_dining": "a restaurant dining room with tables and diners",
    "cafe": "a cafe interior",
    "bar": "a bar or pub interior",
    "kitchen": "a kitchen",
    "outdoor_dining": "people eating at tables outdoors",
    "home_dining": "a family meal at home",
    "other_indoor": "an indoor room that is not a restaurant",
    "other_outdoor": "an outdoor scene that is not a dining area",
}
REPORT, MERGE = 0.95, 0.985


def run(lay: Layout, batch: int = 16, model_id: str = MODEL, revision: str = "main") -> dict:
    from .annotate import _env as _env0, cache_guard
    _env0(lay)
    import torch
    from PIL import Image
    from transformers import AutoModel, AutoProcessor
    from .annotate import _resolve_revision
    cache_guard(lay)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    rev = _resolve_revision(model_id, revision)
    proc = AutoProcessor.from_pretrained(model_id, revision=rev)
    model = AutoModel.from_pretrained(model_id, revision=rev).to(device).eval()
    texts = [f"This is a photo of {v}." for v in ENVIRONMENTS.values()]
    with torch.no_grad():
        t_in = proc(text=texts, padding="max_length", return_tensors="pt").to(device)
        t_emb = model.get_text_features(**t_in)
        t_emb = t_emb / t_emb.norm(dim=-1, keepdim=True)
    real = [s for s in read_jsonl(lay.path("processed") / "samples.jsonl") if s["status"] == "ok"]
    syn = list(read_jsonl(lay.path("synthetic") / "images" / "samples.jsonl"))
    allsamples = sorted(real + syn, key=lambda s: s["sample_id"])
    out_path = lay.path("candidates") / "siglip_scene.jsonl"
    ck = Checkpoint(lay.path("checkpoints") / "semantic_siglip.jsonl")
    todo = [s for s in allsamples if s["sample_id"] not in ck]
    keys = list(ENVIRONMENTS)
    t0 = time.time()
    scale, bias = model.logit_scale.exp(), model.logit_bias
    for i in range(0, len(todo), batch):
        chunk = todo[i:i + batch]
        ims = [Image.open(lay.root / s["path"]).convert("RGB") for s in chunk]
        with torch.no_grad():
            x = proc(images=ims, return_tensors="pt").to(device)
            e = model.get_image_features(**x)
            e = e / e.norm(dim=-1, keepdim=True)
            probs = torch.sigmoid(e @ t_emb.T * scale + bias)
        recs = []
        for s, emb, p in zip(chunk, e.cpu().tolist(), probs.cpu().tolist()):
            top = max(range(len(keys)), key=lambda k: p[k])
            recs.append({"sample_id": s["sample_id"], "model": model_id, "model_revision": rev, "provenance": "ai_candidate",
                         "environment": keys[top], "environment_scores": {k: round(v, 4) for k, v in zip(keys, p)},
                         "embedding": [round(v, 5) for v in emb], "at": now()})
        append_jsonl(out_path, recs)
        for s in chunk:
            ck.mark(s["sample_id"])
    return {"model": model_id, "revision": rev, "embedded": len(todo), "seconds": round(time.time() - t0, 1)}


def similar_pairs(lay: Layout) -> dict:
    import numpy as np
    rows = list(read_jsonl(lay.path("candidates") / "siglip_scene.jsonl"))
    ids = [r["sample_id"] for r in rows]
    E = np.asarray([r["embedding"] for r in rows], dtype=np.float32)
    pairs = []
    for i in range(0, len(ids), 512):
        sims = E[i:i + 512] @ E.T
        for a, b in zip(*np.nonzero(sims >= REPORT)):
            a2 = i + a
            if a2 < b:
                pairs.append({"a": ids[a2], "b": ids[b], "cosine": round(float(sims[a, b]), 4)})
    return {"pairs": pairs, "report_threshold": REPORT, "merge_threshold": MERGE}
