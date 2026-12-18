"""Candidate annotation with pretrained models. Output is provenance 'ai_candidate' with model id, pinned revision,
configuration and per-object confidence. Nothing here is ground truth."""
from __future__ import annotations
import os
import time
from pathlib import Path

from . import ontology
from .config import Layout
from .manifest import Checkpoint, append_jsonl, now, read_jsonl

COCO_TV_NAME_FIX = {"couch": "couch", "sofa": "couch", "diningtable": "dining table", "motorbike": "motorcycle",
                    "aeroplane": "airplane", "tvmonitor": "tv", "pottedplant": "potted plant"}


def _env(lay: Layout):
    """Model caches live under data/models (budgeted). Must run before huggingface_hub/transformers are imported;
    cache_guard() verifies the resolved location afterwards."""
    os.environ.setdefault("HF_HOME", str(lay.path("models") / "hf"))
    os.environ.setdefault("TORCH_HOME", str(lay.path("models") / "torch"))
    os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")


def cache_guard(lay: Layout) -> None:
    from pathlib import Path
    from huggingface_hub import constants
    root = (lay.path("models")).resolve()
    if not Path(constants.HF_HUB_CACHE).resolve().is_relative_to(root):
        raise RuntimeError(f"model cache {constants.HF_HUB_CACHE} is outside {root}; set HF_HOME before importing transformers")


def _canon(name: str, smap: dict) -> str | None:
    return smap.get(COCO_TV_NAME_FIX.get(name, name))


def _resolve_revision(model_id: str, revision: str) -> str:
    from huggingface_hub import HfApi
    return HfApi().model_info(model_id, revision=revision).sha


def _samples(lay: Layout, limit: int | None):
    s = [r for r in read_jsonl(lay.path("processed") / "samples.jsonl") if r["status"] == "ok" and r["media"] == "image"]
    s.sort(key=lambda r: r["sample_id"])
    return s[:limit] if limit else s


class RTDetr:
    family = "rt-detr (transformer, one-stage)"

    def __init__(self, model_id: str, revision: str, device: str):
        from transformers import RTDetrForObjectDetection, RTDetrImageProcessor
        self.revision = _resolve_revision(model_id, revision)
        self.id = model_id
        self.proc = RTDetrImageProcessor.from_pretrained(model_id, revision=self.revision)
        self.model = RTDetrForObjectDetection.from_pretrained(model_id, revision=self.revision).to(device).eval()
        self.device = device
        self.labels = self.model.config.id2label

    def __call__(self, images, threshold):
        import torch
        inputs = self.proc(images=images, return_tensors="pt").to(self.device)
        with torch.no_grad():
            out = self.model(**inputs)
        sizes = torch.tensor([(im.height, im.width) for im in images])
        res = self.proc.post_process_object_detection(out, target_sizes=sizes, threshold=threshold)
        return [[(self.labels[int(l)], float(s), [float(v) for v in b]) for s, l, b in zip(r["scores"], r["labels"], r["boxes"])] for r in res]


class FasterRCNN:
    family = "faster r-cnn v2 (cnn, two-stage)"

    def __init__(self, device: str):
        import torchvision
        from torchvision.models.detection import FasterRCNN_ResNet50_FPN_V2_Weights, fasterrcnn_resnet50_fpn_v2
        w = FasterRCNN_ResNet50_FPN_V2_Weights.COCO_V1
        self.id = "torchvision/fasterrcnn_resnet50_fpn_v2"
        self.revision = f"COCO_V1 ({w.url.rsplit('/', 1)[-1]}) torchvision {torchvision.__version__}"
        self.model = fasterrcnn_resnet50_fpn_v2(weights=w, box_score_thresh=0.05).to(device).eval()
        self.labels = w.meta["categories"]
        self.tf = w.transforms()
        self.device = device

    def __call__(self, images, threshold):
        import torch
        with torch.no_grad():
            out = self.model([self.tf(im).to(self.device) for im in images])
        res = []
        for r in out:
            res.append([(self.labels[int(l)], float(s), [float(v) for v in b]) for s, l, b in zip(r["scores"], r["labels"], r["boxes"]) if float(s) >= threshold])
        return res


def run_detector(cfg: dict, lay: Layout, which: str, limit: int | None = None) -> dict:
    _env(lay)
    import torch
    from PIL import Image
    cache_guard(lay)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    a = cfg["annotate"]
    det = RTDetr(a["model"], a["model_revision"], device) if which == "rtdetr" else FasterRCNN(device)
    det_id, det_rev = det.id, det.revision
    smap = ontology.source_map("coco2017")
    out_path = lay.path("candidates") / f"{which}.jsonl"
    ck = Checkpoint(lay.path("checkpoints") / f"annotate_{which}.jsonl")
    todo = [s for s in _samples(lay, limit) if s["sample_id"] not in ck]
    bs, thr = (a["batch_size"] if which == "rtdetr" else a.get("fasterrcnn_batch_size", 1)), a["min_score"]
    config = {"threshold": thr, "batch_size": bs, "precision": "fp32", "device": device,
              "gpu": torch.cuda.get_device_name(0) if device == "cuda" else None}
    t0, n_obj, n_img = time.time(), 0, 0
    if device == "cuda":
        torch.cuda.reset_peak_memory_stats()
    for i in range(0, len(todo), bs):
        chunk = todo[i:i + bs]
        images = [Image.open(lay.root / s["path"]).convert("RGB") for s in chunk]
        t1 = time.time()
        dets = det(images, thr)
        ms = (time.time() - t1) * 1000 / len(chunk)
        recs = []
        for s, d in zip(chunk, dets):
            objs = []
            for name, score, (x1, y1, x2, y2) in d:
                c = _canon(name, smap)
                if c is None:
                    continue
                objs.append({"class": c, "source_class": name, "bbox": [round(x1, 2), round(y1, 2), round(x2 - x1, 2), round(y2 - y1, 2)],
                             "score": round(score, 4)})
            recs.append({"sample_id": s["sample_id"], "model": det.id, "model_family": det.family, "model_revision": det.revision,
                         "config": config, "objects": objs, "inference_ms": round(ms, 1), "provenance": "ai_candidate", "at": now()})
            n_obj += len(objs)
        append_jsonl(out_path, recs)
        for s in chunk:
            ck.mark(s["sample_id"])
        n_img += len(chunk)
    secs = time.time() - t0
    peak = torch.cuda.max_memory_allocated() if device == "cuda" else 0
    del det
    if device == "cuda":
        torch.cuda.empty_cache()
    return {"model": det_id, "batch_size": bs, "revision": det_rev, "images": n_img, "skipped_done": len(_samples(lay, limit)) - len(todo),
            "candidate_objects": n_obj, "seconds": round(secs, 1), "images_per_s": round(n_img / secs, 2) if secs and n_img else None,
            "peak_gpu_bytes": peak}


def run_pose(cfg: dict, lay: Layout, limit: int | None = None, min_person_score: float = 0.5) -> dict:
    """ViTPose keypoints on RT-DETR person candidates (fully automatic chain), then rule-based posture candidates."""
    import torch
    from PIL import Image
    from transformers import AutoProcessor, VitPoseForPoseEstimation
    from .relations import posture
    _env(lay)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    a = cfg.get("annotate", {})
    mid = a.get("pose_model", "usyd-community/vitpose-base-simple")
    rev = _resolve_revision(mid, a.get("pose_revision", "main"))
    proc = AutoProcessor.from_pretrained(mid, revision=rev)
    model = VitPoseForPoseEstimation.from_pretrained(mid, revision=rev).to(device).eval()
    dets = {r["sample_id"]: r for r in read_jsonl(lay.path("candidates") / "rtdetr.jsonl")}
    samples = {s["sample_id"]: s for s in _samples(lay, None)}
    out_path = lay.path("candidates") / "vitpose.jsonl"
    ck = Checkpoint(lay.path("checkpoints") / "annotate_vitpose.jsonl")
    ids = sorted(k for k in dets if k in samples and k not in ck)
    ids = ids[:limit] if limit else ids
    t0, n = time.time(), 0
    for sid in ids:
        persons = [o for o in dets[sid]["objects"] if o["class"] == "person" and o["score"] >= min_person_score]
        rec = {"sample_id": sid, "model": mid, "model_revision": rev, "detector": dets[sid]["model"], "provenance": "ai_candidate",
               "config": {"min_person_score": min_person_score, "precision": "fp32", "device": device}, "persons": [], "at": now()}
        if persons:
            im = Image.open(lay.root / samples[sid]["path"]).convert("RGB")
            boxes = [[o["bbox"] for o in persons]]
            inputs = proc(im, boxes=boxes, return_tensors="pt").to(device)
            with torch.no_grad():
                out = model(**inputs)
            res = proc.post_process_pose_estimation(out, boxes=boxes)[0]
            for o, r in zip(persons, res):
                xy, sc = r["keypoints"].cpu().tolist(), r["scores"].cpu().tolist()
                kp = [v for (x, y), s in zip(xy, sc) for v in (round(x, 1), round(y, 1), 2 if s >= 0.3 else 1)]
                p, why = posture(kp, sc)
                rec["persons"].append({"bbox": o["bbox"], "det_score": o["score"], "keypoints": kp,
                                       "keypoint_scores": [round(s, 3) for s in sc], "posture": p, "posture_rationale": why,
                                       "posture_provenance": "heuristic_candidate"})
            n += len(persons)
        append_jsonl(out_path, [rec])
        ck.mark(sid)
    secs = time.time() - t0
    return {"model": mid, "revision": rev, "images": len(ids), "persons": n, "seconds": round(secs, 1)}
