"""Bounded annotation-model benchmark (P8A.2 §9). Runs registered, licence-checked candidate models on the Open
Images DEVELOPMENT subset (validation split) and scores them against Open Images human boxes, only for (image, class)
pairs whose coverage is exhaustive; group-of boxes are ignore regions. The locked evaluation subset (test split) is
never used here (enforced). Results are agreement with Open Images source labels, NOT independent accuracy, and they
say nothing about CCTV restaurant footage.

Candidates: RT-DETR r18/r50/r101 (closed vocabulary, COCO), Faster R-CNN v2 (COCO), OWLv2 and Grounding DINO tiny
(open vocabulary; prompted with ontology class names, which also covers plate/tray that COCO models lack).
Excluded before download: YOLO family (AGPL-3.0, no commercial licence held), rtdetr_r50vd_coco_o365 (Objects365
terms unclear), SAM/ViTPose/VLMs (not box detectors; ViTPose already used for pose candidates in 8A)."""
from __future__ import annotations
import json
import time
from collections import defaultdict

from .config import Layout
from .manifest import atomic_write, now, read_jsonl
from . import metrics as M

PROMPTS = {"person": "person", "dining_table": "dining table", "chair": "chair", "bench": "bench", "sofa": "sofa", "plate": "plate",
           "tray": "serving tray", "bowl": "bowl", "cup": "cup", "glass": "wine glass", "bottle": "bottle", "cutlery": "fork, knife or spoon",
           "food_item": "food", "kitchen_equipment": "oven, sink or refrigerator"}
LOCKED_SPLIT = "test"          # Open Images test split images are the locked evaluation pool


class ZeroShot:
    def __init__(self, model_id, revision, device, kind):
        from transformers import AutoModelForZeroShotObjectDetection, AutoProcessor
        self.id, self.revision, self.device, self.kind = model_id, revision, device, kind
        self.proc = AutoProcessor.from_pretrained(model_id, revision=revision)
        self.model = AutoModelForZeroShotObjectDetection.from_pretrained(model_id, revision=revision).to(device).eval()
        self.classes = list(PROMPTS)
        self.family = "open-vocabulary " + kind

    def __call__(self, images, threshold):
        import torch
        out = []
        for im in images:                      # batch 1: memory-bounded on a 4 GB GPU
            if self.kind == "owlv2":
                inp = self.proc(text=[[f"a photo of a {PROMPTS[c]}" for c in self.classes]], images=im, return_tensors="pt").to(self.device)
                with torch.no_grad():
                    o = self.model(**inp)
                r = self.proc.post_process_grounded_object_detection(o, threshold=threshold, target_sizes=[(im.height, im.width)])[0]
                out.append([(self.classes[int(l)], float(s), [float(v) for v in b]) for s, l, b in zip(r["scores"], r["labels"], r["boxes"])])
            else:
                text = ". ".join(PROMPTS[c] for c in self.classes) + "."
                inp = self.proc(images=im, text=text, return_tensors="pt").to(self.device)
                with torch.no_grad():
                    o = self.model(**inp)
                r = self.proc.post_process_grounded_object_detection(o, inp.input_ids, threshold=threshold, text_threshold=threshold,
                                                                     target_sizes=[(im.height, im.width)])[0]
                labels = r.get("text_labels") or r.get("labels")
                rev = {v: k for k, v in PROMPTS.items()}
                dets = []
                for s, l, b in zip(r["scores"], labels, r["boxes"]):
                    c = rev.get(str(l).strip()) or next((k for k, v in PROMPTS.items() if str(l).strip() and str(l).strip() in v), None)
                    if c:
                        dets.append((c, float(s), [float(v) for v in b]))
                out.append(dets)
        return out


def _dev_samples(lay: Layout, limit: int):
    ss = [s for s in read_jsonl(lay.path("processed") / "samples.jsonl") if s.get("source") == "openimages_v7" and s["status"] == "ok"]
    dev = sorted([s for s in ss if s["split_source"] == "validation"], key=lambda s: s["sample_id"])[:limit]
    assert all(s["split_source"] != LOCKED_SPLIT for s in dev), "locked evaluation images must never be benchmarked/tuned on"
    return dev


def run(cfg: dict, lay: Layout, which: str, limit: int = 300, threshold: float = 0.05) -> dict:
    from .annotate import _env, cache_guard, RTDetr, FasterRCNN, _canon
    from . import ontology
    _env(lay)
    import torch
    from PIL import Image
    cache_guard(lay)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    models = cfg["benchmark"]["models"]
    m = models[which]
    if m["kind"] == "rtdetr":
        det = RTDetr(m["id"], m["revision"], device)
    elif m["kind"] == "fasterrcnn":
        det = FasterRCNN(device)
    else:
        det = ZeroShot(m["id"], m["revision"], device, m["kind"])
    smap = ontology.source_map("coco2017")
    samples = _dev_samples(lay, limit)
    if device == "cuda":
        torch.cuda.reset_peak_memory_stats()
    recs, t_inf = [], 0.0
    for s in samples:
        im = Image.open(lay.root / s["path"]).convert("RGB")
        if device == "cuda":
            torch.cuda.synchronize()
        t1 = time.time()
        d = det([im], threshold)[0]
        if device == "cuda":
            torch.cuda.synchronize()
        t_inf += time.time() - t1
        objs = []
        for name, score, (x1, y1, x2, y2) in d:
            c = name if m["kind"] in ("owlv2", "gdino") else _canon(name, smap)
            if c:
                objs.append({"class": c, "bbox": [x1, y1, x2 - x1, y2 - y1], "score": round(score, 4)})
        recs.append({"sample_id": s["sample_id"], "objects": objs})
    peak = torch.cuda.max_memory_allocated() if device == "cuda" else 0
    out = lay.path("candidates") / "benchmark" / f"{which}.jsonl"
    atomic_write(out, "".join(json.dumps(dict(r, model=det.id, model_revision=det.revision, provenance="ai_candidate")) + "\n" for r in recs))
    del det
    if device == "cuda":
        torch.cuda.empty_cache()
    return {"model": which, "images": len(recs), "ms_per_image": round(1000 * t_inf / max(len(recs), 1), 1), "peak_gpu_mb": round(peak / 2**20),
            "device": device, "threshold": threshold}


def score(lay: Layout, which: list[str], classes: list[str], bootstrap: int = 200) -> dict:
    refs = {r["sample_id"]: r for r in read_jsonl(lay.path("normalized") / "openimages_v7.jsonl")}
    res = {}
    for w in which:
        preds = {r["sample_id"]: r for r in read_jsonl(lay.path("candidates") / "benchmark" / f"{w}.jsonl")}
        per_class = {}
        for c in classes:
            data = {}
            for sid, p in preds.items():
                ref = refs.get(sid)
                if not ref or ref["coverage"].get(c) not in ("exhaustive", "absent"):
                    continue                     # coverage unknown: the image cannot score this class
                data[sid] = {"dets": [(o["score"], o["bbox"]) for o in p["objects"] if o["class"] == c],
                             "refs": [(o["bbox"], bool(o["iscrowd"])) for o in ref["objects"] if o["class"] == c]}
            if not data:
                per_class[c] = {"scorable_images": 0}
                continue
            s = M.detection_summary({c: data})["per_class"][c]
            s["scorable_images"] = len(data)
            if s["n_refs"] and bootstrap:
                s["AP50_ci95"] = M.bootstrap_ci(data, lambda d: M.average_precision(d, 0.5)["ap"], n=bootstrap)
            op = M.prf_at_threshold(data, 0.5)
            s["at_score_0.5"] = {k: op[k] for k in ("precision", "recall", "precision_ci95", "recall_ci95", "iou75_fraction", "tp", "fp", "fn")}
            per_class[c] = s
        res[w] = per_class
    return {"per_model": res, "reference": "Open Images V7 human boxes (validation = development split), exhaustive/absent coverage only",
            "caveat": "agreement with source labels on a public photo dataset; not independent accuracy; not CCTV", "at": now()}
