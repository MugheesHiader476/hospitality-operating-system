"""Procedural synthetic restaurant renders (no third-party assets). A floor layout in centimetres (same fields as the
POS layoutDocument contract) is populated with tables, chairs, booths, benches, tableware and stylised people, then
projected through a pinhole camera. An instance-id mask is rendered in the same painter's order, so visible boxes,
occlusion fractions, occupancy and relations are exact from geometry. Synthetic: never evidence of field accuracy."""
from __future__ import annotations
import json
import math
import random
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

GENERATOR = "synthetic_floor_v1"
W, H = 960, 540


@dataclass
class Prim:
    oid: int
    cls: str
    cx: float
    cy: float
    w: float
    d: float
    z0: float
    z1: float
    rot: float = 0.0
    round: bool = False
    color: tuple = (128, 128, 128)
    meta: dict = field(default_factory=dict)


def _corners(p: Prim):
    if p.round:
        n = 14
        base = [(p.w / 2 * math.cos(2 * math.pi * i / n), p.d / 2 * math.sin(2 * math.pi * i / n)) for i in range(n)]
    else:
        base = [(-p.w / 2, -p.d / 2), (p.w / 2, -p.d / 2), (p.w / 2, p.d / 2), (-p.w / 2, p.d / 2)]
    r = math.radians(p.rot)
    pts = [(p.cx + x * math.cos(r) - y * math.sin(r), p.cy + x * math.sin(r) + y * math.cos(r)) for x, y in base]
    return pts


class Camera:
    def __init__(self, pos, target, fov_deg):
        self.pos = np.array(pos, float)
        f = np.array(target, float) - self.pos
        self.fwd = f / np.linalg.norm(f)
        up = np.array([0, 0, 1.0])
        right = np.cross(self.fwd, up)
        if np.linalg.norm(right) < 1e-6:                  # looking straight down
            right = np.array([1.0, 0, 0])
        self.right = right / np.linalg.norm(right)
        self.up = np.cross(self.right, self.fwd)
        self.f = (W / 2) / math.tan(math.radians(fov_deg) / 2)
        self.params = {"position_cm": [round(v, 1) for v in pos], "target_cm": [round(v, 1) for v in target], "fov_deg": fov_deg,
                       "image": [W, H], "model": "pinhole, world x right / y down (floor plan) / z up, cm"}

    def project(self, x, y, z):
        v = np.array([x, y, z]) - self.pos
        zc = v @ self.fwd
        if zc <= 10:
            return None
        return (W / 2 + self.f * (v @ self.right) / zc, H / 2 - self.f * (v @ self.up) / zc, zc)


def _faces(p: Prim, cam: Camera):
    """Projected faces (polygon, depth). Returns None if any vertex is behind the camera."""
    base = _corners(p)
    bot = [cam.project(x, y, p.z0) for x, y in base]
    top = [cam.project(x, y, p.z1) for x, y in base]
    if any(v is None for v in bot + top):
        return None
    faces = []
    n = len(base)
    for i in range(n):
        j = (i + 1) % n
        quad = [bot[i], bot[j], top[j], top[i]]
        faces.append(([(q[0], q[1]) for q in quad], sum(q[2] for q in quad) / 4, 0.82))
    faces.append(([(q[0], q[1]) for q in top], sum(q[2] for q in top) / n, 1.0))
    return faces


def _shade(c, k, light):
    return tuple(max(0, min(255, int(v * k * light))) for v in c)


def generate_layout(rng: random.Random) -> tuple[dict, list[Prim], dict]:
    room_w, room_h = rng.choice([800, 1000, 1200, 1400]), rng.choice([600, 800, 1000])
    prims: list[Prim] = []
    elements = []
    tables = {}
    oid = 1
    palette_wood = [(150, 104, 70), (190, 150, 110), (90, 70, 55), (210, 200, 190), (60, 60, 64)]
    wood = rng.choice(palette_wood)
    chair_c = rng.choice([(120, 30, 30), (40, 40, 45), (170, 140, 100), (30, 80, 90)])
    cols, rows = max(1, room_w // 280), max(1, room_h // 260)
    t_index = 0
    for r in range(rows):
        for c in range(cols):
            if rng.random() < 0.15:
                continue
            cx = (c + 0.5) * room_w / cols + rng.uniform(-30, 30)
            cy = (r + 0.5) * room_h / rows + rng.uniform(-25, 25)
            kind = rng.choices(["square", "rectangle", "round", "booth"], [3, 3, 2, 1.5])[0]
            t_index += 1
            tid = f"T{t_index}"
            rot = rng.choice([0, 0, 90]) if kind != "round" else 0
            if kind == "square":
                tw, td, cap = 80, 80, rng.choice([2, 4])
            elif kind == "rectangle":
                tw, td, cap = rng.choice([140, 160]), 80, rng.choice([4, 6])
            elif kind == "round":
                tw = td = rng.choice([90, 110]); cap = rng.choice([2, 3, 4, 5])
            else:
                tw, td, cap = 120, 75, 4
            tp = Prim(oid, "dining_table", cx, cy, tw, td, 69, 75, rot, kind == "round", wood, {"table_id": tid, "kind": kind, "capacity": cap})
            prims.append(tp)
            prims.append(Prim(oid, "dining_table", cx, cy, 14, 14, 0, 69, 0, True, _shade(wood, 0.7, 1), {"part": "pedestal"}))
            oid += 1
            elements.append({"id": tid, "type": "table", "tableId": tid, "x": round(cx, 2), "y": round(cy, 2), "w": tw, "h": td, "rotation": rot,
                             "shape": "round" if kind == "round" else "rect", "source": "manual", "label": tid})
            seats = []
            r_ = math.radians(rot)
            if kind == "booth":
                for side in (-1, 1):
                    bx, by = cx + (-math.sin(r_)) * side * (td / 2 + 35), cy + math.cos(r_) * side * (td / 2 + 35)
                    bcol = rng.choice([(110, 20, 30), (40, 60, 90), (70, 50, 40)])
                    bp = Prim(oid, "booth", bx, by, tw + 20, 55, 0, 45, rot, False, bcol, {"table_id": tid})
                    ox, oy = (-math.sin(r_)) * side * 22, math.cos(r_) * side * 22
                    prims.append(bp)
                    prims.append(Prim(oid, "booth", bx + ox, by + oy, tw + 20, 12, 45, 110, rot, False, _shade(bcol, 0.85, 1), {"part": "back"}))
                    oid += 1
                    for k in (-0.25, 0.25):
                        seats.append((bx + math.cos(r_) * k * tw, by + math.sin(r_) * k * tw, bp.oid, 0))
            else:
                for k in range(cap):
                    if kind == "round":
                        a = 2 * math.pi * k / cap
                        sx, sy = cx + math.cos(a) * (tw / 2 + 28), cy + math.sin(a) * (td / 2 + 28)
                        face = math.degrees(a)
                    else:
                        per = max(1, cap // 2)
                        side = -1 if k < per else 1
                        pos = ((k % per) + 0.5) / per - 0.5
                        lx, ly = pos * tw, side * (td / 2 + 28)
                        sx, sy = cx + lx * math.cos(r_) - ly * math.sin(r_), cy + lx * math.sin(r_) + ly * math.cos(r_)
                        face = rot
                    ch = Prim(oid, "chair", sx, sy, 42, 42, 42, 47, face, False, chair_c, {"table_id": tid})
                    prims.append(ch)
                    prims.append(Prim(oid, "chair", sx, sy, 8, 8, 0, 42, 0, True, _shade(chair_c, 0.6, 1), {"part": "leg"}))
                    if rng.random() < 0.8:                       # 20% stools: no back
                        ux, uy = sx - cx, sy - cy
                        nrm = math.hypot(ux, uy) or 1.0
                        bx_, by_ = sx + ux / nrm * 18, sy + uy / nrm * 18
                        prims.append(Prim(oid, "chair", bx_, by_, 42, 5, 47, 92, math.degrees(math.atan2(uy, ux)) + 90, False, chair_c, {"part": "back"}))
                    oid += 1
                    elements.append({"id": f"{tid}-C{k + 1}", "type": "chair", "tableId": tid, "x": round(sx, 2), "y": round(sy, 2), "w": 42, "h": 42,
                                     "rotation": round(face % 360, 2), "shape": "rect", "source": "manual"})
                    seats.append((sx, sy, ch.oid, 0))
            tables[tid] = {"prim": tp, "seats": seats, "kind": kind, "capacity": cap}
    if rng.random() < 0.3:
        bx, by = rng.uniform(100, room_w - 100), room_h - 40
        prims.append(Prim(oid, "bench", bx, by, 180, 45, 0, 45, 0, False, wood, {})); oid += 1
    layout = {"width": room_w, "height": room_h, "unit": "cm", "grid": 10, "scale": {"source": "manual", "note": "synthetic"}, "elements": elements}
    return layout, prims, {"tables": tables, "next_oid": oid}


def populate(rng: random.Random, prims, state, room) -> dict:
    """Seat guests, add standing people and tableware. Returns ground-truth occupancy by table id."""
    oid = state["next_oid"]
    truth = {}
    skin_free_palette = [(200, 60, 60), (60, 110, 200), (70, 160, 90), (220, 180, 60), (120, 80, 160), (40, 40, 40), (230, 230, 230)]
    for tid, t in state["tables"].items():
        occupied = rng.random() < 0.55
        guests = rng.randint(1, len(t["seats"])) if occupied and t["seats"] else 0
        chosen = rng.sample(t["seats"], guests) if guests else []
        seated_ids = []
        for sx, sy, seat_oid, _ in chosen:
            body = Prim(oid, "person", sx, sy, 40, 30, 45, 125, 0, True, rng.choice(skin_free_palette),
                        {"posture": "seated", "table_id": tid, "seat_oid": seat_oid, "role": "customer"})
            prims.append(body); seated_ids.append(oid); oid += 1
            prims.append(Prim(body.oid, "person", sx, sy, 20, 20, 125, 148, 0, True, (90, 70, 60), {"part": "head"}))
        has_items = rng.random() < (0.85 if guests else 0.25)          # tables with objects but no customers: hard negatives
        if has_items:
            tp = t["prim"]
            for _ in range(rng.randint(1, 4)):
                cls = rng.choice(["plate", "cup", "glass", "bowl"])
                size = {"plate": 26, "cup": 9, "glass": 7, "bowl": 15}[cls]
                hgt = {"plate": 2, "cup": 9, "glass": 14, "bowl": 7}[cls]
                px, py = tp.cx + rng.uniform(-tp.w / 3, tp.w / 3), tp.cy + rng.uniform(-tp.d / 3, tp.d / 3)
                prims.append(Prim(oid, cls, px, py, size, size, 75, 75 + hgt, 0, True, (240, 240, 235) if cls in ("plate", "bowl") else (200, 220, 235), {"table_id": tid})); oid += 1
        truth[tid] = {"guests": guests, "person_oids": seated_ids, "items_on_table": has_items}
    for _ in range(rng.choices([0, 1, 2, 3], [3, 4, 2, 1])[0]):
        sx, sy = rng.uniform(50, room[0] - 50), rng.uniform(50, room[1] - 50)
        role = rng.choice(["staff", "unknown"])
        body = Prim(oid, "person", sx, sy, 42, 30, 0, 160, 0, True, (20, 20, 20) if role == "staff" else rng.choice(skin_free_palette),
                    {"posture": "standing", "role": role})
        prims.append(body); oid += 1
        prims.append(Prim(body.oid, "person", sx, sy, 20, 20, 160, 182, 0, True, (90, 70, 60), {"part": "head"}))
    return truth


def pick_camera(rng: random.Random, layout: dict) -> tuple[Camera, str]:
    view = rng.choices(["overhead", "oblique"], [1, 2])[0]
    cxr, cyr = layout["width"] / 2, layout["height"] / 2
    if view == "overhead":
        cam = Camera((cxr + rng.uniform(-50, 50), cyr + rng.uniform(-50, 50), rng.uniform(800, 1100)), (cxr, cyr + 1, 0), rng.uniform(60, 75))
    else:
        side = rng.choice([-1, 1])
        corner_x = rng.choice([0.0, layout["width"]]) if rng.random() < 0.5 else cxr + rng.uniform(-200, 200)
        cam = Camera((corner_x, cyr + side * layout["height"] / 2, rng.uniform(270, 340)),     # wall/corner mount, CCTV-like
                     (cxr, cyr - side * rng.uniform(0, 100), 0), rng.uniform(70, 95))
    return cam, view


def rasterize(prims: list[Prim], cam: Camera, light: float, floor: tuple, noise_seed: int, noise_sigma: float, blur: float):
    """Painter's-order rendering of RGB + instance mask; returns (rgb uint8, mask int32, objects with exact visible
    and amodal boxes and visible fraction, parts-by-oid)."""
    img = Image.new("RGB", (W, H), _shade(floor, 1.0, light))
    mask = Image.new("I", (W, H), 0)
    di, dm = ImageDraw.Draw(img), ImageDraw.Draw(mask)
    drawable = []
    for p in prims:
        fs = _faces(p, cam)
        if fs is None:
            continue
        for poly, depth, k in fs:
            drawable.append((depth, p, poly, k))
    for depth, p, poly, k in sorted(drawable, key=lambda z: -z[0]):
        di.polygon(poly, fill=_shade(p.color, k, light))
        dm.polygon(poly, fill=p.oid)
    parts: dict[int, list[Prim]] = {}
    for p in prims:
        parts.setdefault(p.oid, []).append(p)
    full_area, amodal = {}, {}
    for o, ps in parts.items():
        sil = Image.new("1", (W, H), 0)
        ds = ImageDraw.Draw(sil)
        for q in ps:
            for poly, _, _ in (_faces(q, cam) or []):
                ds.polygon(poly, fill=1)
        a = np.asarray(sil)
        full_area[o] = int(a.sum())
        if full_area[o]:
            ys_, xs_ = np.nonzero(a)
            amodal[o] = [int(xs_.min()), int(ys_.min()), int(xs_.max() - xs_.min() + 1), int(ys_.max() - ys_.min() + 1)]
    if blur:
        img = img.filter(ImageFilter.GaussianBlur(blur))
    arr = np.asarray(img).astype(np.int16)
    arr = np.clip(arr + np.random.default_rng(noise_seed).normal(0, noise_sigma, arr.shape), 0, 255).astype(np.uint8)
    m = np.asarray(mask)
    objects = []
    for o, ps in parts.items():
        p = ps[0]
        ys, xs = np.nonzero(m == o)
        vis, full = len(xs), full_area.get(o, 0)
        if vis == 0 or full == 0:
            continue
        ob = {"oid": o, "class": p.cls, "bbox": [int(xs.min()), int(ys.min()), int(xs.max() - xs.min() + 1), int(ys.max() - ys.min() + 1)],
              "bbox_amodal": amodal[o], "visible_pixels": vis, "visible_fraction": round(min(1.0, vis / full), 3), "provenance": "synthetic"}
        if p.cls == "person":
            ob["posture"], ob["role"] = p.meta["posture"], p.meta["role"]
        if "table_id" in p.meta:
            ob["table_id"] = p.meta["table_id"]
        objects.append(ob)
    return arr, m, objects, parts


def render(seed: int, out_dir: Path) -> dict:
    rng = random.Random(seed)
    layout, prims, state = generate_layout(rng)
    truth = populate(rng, prims, state, (layout["width"], layout["height"]))
    cam, view = pick_camera(rng, layout)
    light = rng.uniform(0.45, 1.15)
    lighting = "low" if light < 0.65 else "normal"
    floor = rng.choice([(180, 170, 160), (120, 100, 85), (200, 200, 205), (90, 90, 95)])
    blur = rng.uniform(0.6, 1.8) if rng.random() < 0.3 else 0.0
    arr, m, objects, parts = rasterize(prims, cam, light, floor, seed, rng.uniform(1, 7), blur)
    for o in objects:
        o["id"] = f"syn{seed}#{o['oid']}"
    by_oid = {o: ps[0] for o, ps in parts.items()}
    vis_oids = {o["oid"]: o for o in objects}
    relations, observations = [], []
    for p in by_oid.values():
        if p.cls == "person" and p.meta.get("posture") == "seated" and p.oid in vis_oids:
            t = state["tables"][p.meta["table_id"]]["prim"]
            if t.oid in vis_oids:
                relations.append({"relation": "person_at_table", "subject": vis_oids[p.oid]["id"], "object": vis_oids[t.oid]["id"], "provenance": "synthetic"})
            if p.meta["seat_oid"] in vis_oids:
                rel = "person_on_chair" if by_oid[p.meta["seat_oid"]].cls == "chair" else "person_on_booth"
                relations.append({"relation": rel, "subject": vis_oids[p.oid]["id"], "object": vis_oids[p.meta["seat_oid"]]["id"], "provenance": "synthetic"})
        if p.cls in ("plate", "cup", "glass", "bowl") and p.oid in vis_oids:
            t = state["tables"][p.meta["table_id"]]["prim"]
            if t.oid in vis_oids:
                relations.append({"relation": "object_on_table", "subject": vis_oids[p.oid]["id"], "object": vis_oids[t.oid]["id"], "provenance": "synthetic"})
    for tid, t in state["tables"].items():
        tp = t["prim"]
        if tp.oid not in vis_oids:
            continue
        tv = vis_oids[tp.oid]
        tr = truth[tid]
        seen = [o for o in tr["person_oids"] if o in vis_oids and vis_oids[o]["visible_fraction"] > 0.05]
        if seen:
            obs = "occupied"
        elif tr["guests"]:
            obs = "obstructed"            # guests exist but are not visible: an honest visual label
        elif tv["visible_fraction"] < 0.25 or tv["bbox"][0] <= 0 or tv["bbox"][1] <= 0 or tv["bbox"][0] + tv["bbox"][2] >= W or tv["bbox"][1] + tv["bbox"][3] >= H:
            obs = "partially_observed"
        else:
            obs = "empty"
        observations.append({"table": tv["id"], "table_id": tid, "kind": t["kind"], "capacity": t["capacity"], "observation": obs,
                             "guests_true": tr["guests"], "guests_visible": len(seen), "items_on_table": tr["items_on_table"], "provenance": "synthetic"})
    sid = f"{GENERATOR}:{seed}"
    out_dir.mkdir(parents=True, exist_ok=True)
    name = f"syn_{seed:06d}"
    import io
    from .manifest import atomic_write              # atomic: never truncate a file that a release hardlinks
    for img_, fn, kw in ((Image.fromarray(arr), f"{name}.png", {"optimize": True}),
                         (Image.fromarray(np.clip(m, 0, 65535).astype(np.uint16)), f"{name}_mask.png", {})):
        buf = io.BytesIO()
        img_.save(buf, format="PNG", **kw)
        atomic_write(out_dir / fn, buf.getvalue())
    rec = {"sample_id": sid, "source": GENERATOR, "origin": "synthetic", "seed": seed, "generator_version": 2, "width": W, "height": H,
           "path": f"synthetic/images/{name}.png", "mask_path": f"synthetic/images/{name}_mask.png", "camera": cam.params, "viewpoint": view,
           "lighting": lighting, "light_factor": round(light, 3), "layout": layout, "objects": [{k: v for k, v in o.items() if k != "oid"} for o in objects],
           "relations": relations, "table_observations": observations, "licence_pool": "synthetic", "coverage": "exhaustive", "status": "ok"}
    return rec


def generate(lay_root: Path, n: int, seed0: int = 100000) -> dict:
    from .manifest import Checkpoint, append_jsonl, sha256_file
    from .media import inspect_image
    out = lay_root / "synthetic" / "images"
    ck = Checkpoint(lay_root / "checkpoints" / "synthetic_images.jsonl")
    made, batch = 0, []
    for i in range(n):
        seed = seed0 + i
        if f"{GENERATOR}:{seed}" in ck:
            continue
        rec = render(seed, out)
        info = inspect_image(lay_root / rec["path"])
        rec.update(sha256=sha256_file(lay_root / rec["path"]), image=info.dict(), media="image")
        batch.append(rec)
        ck.mark(rec["sample_id"])
        made += 1
        if len(batch) >= 100:
            append_jsonl(out / "samples.jsonl", batch); batch = []
    append_jsonl(out / "samples.jsonl", batch)
    return {"generated": made, "requested": n}
