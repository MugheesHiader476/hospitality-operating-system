"""Dataset-loader compatibility smoke test (NOT training, NOT accuracy).
1. torch DataLoader over the release's COCO detection export (real + synthetic train), full pass, throughput.
2. YOLO-format parse of every label file.
3. Parquet operational tables via pyarrow.
4. A bounded 10-step forward/backward of an UNTRAINED torchvision detector (weights=None) purely to show the tensors are
   shaped correctly for a detection framework. Losses are reported only as 'finite'; no weights are saved.
Usage: python -I tools/loader_smoke.py <release_dir> [--steps 10]"""
from __future__ import annotations
import json
import math
import sys
import time
from pathlib import Path

import torch
from PIL import Image
from torch.utils.data import DataLoader, Dataset


class CocoDet(Dataset):
    def __init__(self, rel: Path, coco_json: Path):
        doc = json.loads(coco_json.read_text())
        self.rel, self.images = rel, doc["images"]
        self.by_img = {}
        for a in doc["annotations"]:
            if not a.get("iscrowd"):
                self.by_img.setdefault(a["image_id"], []).append(a)
        self.nc = len(doc["categories"])

    def __len__(self):
        return len(self.images)

    def __getitem__(self, i):
        im = self.images[i]
        img = torch.from_numpy(__import__("numpy").asarray(Image.open(self.rel / im["file_name"]).convert("RGB"))).permute(2, 0, 1).float() / 255
        anns = self.by_img.get(im["id"], [])
        boxes = torch.tensor([[a["bbox"][0], a["bbox"][1], a["bbox"][0] + a["bbox"][2], a["bbox"][1] + a["bbox"][3]] for a in anns], dtype=torch.float32).reshape(-1, 4)
        labels = torch.tensor([a["category_id"] for a in anns], dtype=torch.int64)
        assert img.shape[1:] == (im["height"], im["width"]), f"size mismatch {im['file_name']}"
        return img, {"boxes": boxes, "labels": labels}


def collate(b):
    return tuple(zip(*b))


def main():
    rel = Path(sys.argv[1]).resolve()
    steps = int(sys.argv[sys.argv.index("--steps") + 1]) if "--steps" in sys.argv else 10
    out = {"release": rel.name}
    for origin in ("real", "synthetic"):
        ds = CocoDet(rel, rel / "detection" / origin / "coco_train.json")
        t0 = time.time()
        n_img = n_box = 0
        for imgs, tg in DataLoader(ds, batch_size=8, num_workers=2, collate_fn=collate):
            n_img += len(imgs)
            n_box += sum(len(t["boxes"]) for t in tg)
        dt = time.time() - t0
        out[f"loader_{origin}_train"] = {"images": n_img, "boxes": n_box, "seconds": round(dt, 1), "images_per_s": round(n_img / dt, 1)}
    yolo = {}
    for y in (rel / "detection").glob("*/yolo/labels"):
        files = list(y.rglob("*.txt"))
        lines = sum(len(f.read_text().splitlines()) for f in files)
        yolo[y.parent.parent.name] = {"label_files": len(files), "boxes": lines}
    out["yolo_parse"] = yolo
    import pyarrow.parquet as pq
    out["parquet"] = {p.name: pq.read_metadata(p).num_rows for p in sorted(rel.rglob("*.parquet"))}
    import torchvision
    device = "cuda" if torch.cuda.is_available() else "cpu"
    ds = CocoDet(rel, rel / "detection" / "real" / "coco_train.json")
    model = torchvision.models.detection.fasterrcnn_mobilenet_v3_large_320_fpn(weights=None, weights_backbone=None, num_classes=ds.nc + 1).to(device).train()
    opt = torch.optim.SGD(model.parameters(), lr=1e-3)
    losses = []
    if device == "cuda":
        torch.cuda.reset_peak_memory_stats()
    t0 = time.time()
    for k, (imgs, tg) in enumerate(DataLoader(ds, batch_size=2, shuffle=False, collate_fn=collate)):
        if k >= steps:
            break
        loss = sum(model([i.to(device) for i in imgs], [{kk: v.to(device) for kk, v in t.items()} for t in tg]).values())
        opt.zero_grad(); loss.backward(); opt.step()
        losses.append(float(loss))
    out["framework_smoke"] = {"model": "torchvision fasterrcnn_mobilenet_v3_large_320_fpn, weights=None (untrained)", "steps": len(losses),
                              "all_losses_finite": all(math.isfinite(v) for v in losses), "seconds": round(time.time() - t0, 1), "device": device,
                              "peak_gpu_bytes": torch.cuda.max_memory_allocated() if device == "cuda" else 0,
                              "note": "compatibility only; says nothing about accuracy; no weights saved"}
    print(json.dumps(out))


if __name__ == "__main__":
    main()
