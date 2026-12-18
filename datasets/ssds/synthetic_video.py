"""Synthetic tracking / temporal-event sequences. A fixed layout and camera; scripted actors with anonymous, clip-scoped
track ids: a staff member walks to a table, dwells, places a plate and leaves; an arriving party walks to free seats and
sits; optionally a seated guest stands and leaves. Ground truth (MOT boxes, visibility, temporal events with table
references) is exact from the simulation. Synthetic: not evidence of field tracking/action-recognition accuracy.
Simplifications: straight-line walking (people may pass through furniture), no arm motion, stylised bodies."""
from __future__ import annotations
import json
import math
import random
from pathlib import Path

from PIL import Image

from .manifest import atomic_write

from .synthetic_images import H, W, Prim, generate_layout, pick_camera, populate, rasterize

GENERATOR = "synthetic_track_v1"
FPS = 2.0


def _save_jpg(arr, path: Path) -> None:
    """Atomic JPEG write (see manifest.atomic_write): never truncates a file a release may hardlink."""
    import io
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="JPEG", quality=90)
    atomic_write(path, buf.getvalue())


def person_prims(oid, x, y, posture, role, color):
    if posture == "seated":
        return [Prim(oid, "person", x, y, 40, 30, 45, 125, 0, True, color, {"posture": "seated", "role": role}),
                Prim(oid, "person", x, y, 20, 20, 125, 148, 0, True, (90, 70, 60), {"part": "head"})]
    return [Prim(oid, "person", x, y, 42, 30, 0, 160, 0, True, color, {"posture": posture, "role": role}),
            Prim(oid, "person", x, y, 20, 20, 160, 182, 0, True, (90, 70, 60), {"part": "head"})]


def _path_pos(path, t):
    """path: [(t, x, y)] waypoints; linear interpolation, clamped."""
    if t <= path[0][0]:
        return path[0][1:], False
    for (t0, x0, y0), (t1, x1, y1) in zip(path, path[1:]):
        if t0 <= t <= t1:
            f = (t - t0) / (t1 - t0) if t1 > t0 else 1
            return (x0 + (x1 - x0) * f, y0 + (y1 - y0) * f), (x1, y1) != (x0, y0)
    return path[-1][1:], False


def _walk(t0, a, b, speed=110.0):
    d = math.hypot(b[0] - a[0], b[1] - a[1])
    return t0 + d / speed


def sequence(seed: int, out_root: Path, n_frames: int = 40) -> dict:
    rng = random.Random(seed)
    layout, static, state = generate_layout(rng)
    populate(rng, static, state, (layout["width"], layout["height"]))
    cam, view = pick_camera(rng, layout)
    light = rng.uniform(0.5, 1.1)
    floor = rng.choice([(180, 170, 160), (120, 100, 85), (200, 200, 205), (90, 90, 95)])
    noise = rng.uniform(1, 5)
    oid = max(p.oid for p in static) + 1
    tables = state["tables"]
    entrance = (layout["width"] * rng.choice([0.05, 0.95]), layout["height"] * rng.uniform(0.3, 0.7))
    duration = n_frames / FPS
    actors, events = [], []
    seated_now = {p.oid: p for p in static if p.cls == "person" and p.meta.get("posture") == "seated"}
    occupied_tables = {p.meta.get("table_id") for p in seated_now.values()}
    free = [tid for tid in tables if tid not in occupied_tables and tables[tid]["seats"]]
    # 1. staff visit (+ plate delivery) to an occupied table if any, else any table
    target = rng.choice(sorted(occupied_tables - {None})) if occupied_tables - {None} else rng.choice(sorted(tables))
    tp = tables[target]["prim"]
    stop = (tp.cx + tp.w / 2 + 35, tp.cy)
    t_start = rng.uniform(0, 3)
    t_arrive = _walk(t_start, entrance, stop)
    t_leave = t_arrive + rng.uniform(3, 6)
    t_back = _walk(t_leave, stop, entrance)
    staff_id = oid; oid += 1
    actors.append({"track": staff_id, "role": "staff", "color": (20, 20, 20), "path": [(t_start, *entrance), (t_arrive, *stop), (t_leave, *stop), (t_back, *entrance)],
                   "visible_from": t_start, "visible_to": t_back, "seated_from": None})
    plate_oid = oid; oid += 1
    t_drop = (t_arrive + t_leave) / 2
    plate = Prim(plate_oid, "plate", tp.cx + rng.uniform(-10, 10), tp.cy + rng.uniform(-10, 10), 26, 26, 75, 77, 0, True, (240, 240, 235), {"table_id": target})
    events += [{"event": "staff_approach", "start_s": round(t_start, 2), "end_s": round(t_arrive, 2), "tracks": [staff_id], "table_id": target},
               {"event": "staff_table_interaction", "start_s": round(t_arrive, 2), "end_s": round(t_leave, 2), "tracks": [staff_id], "table_id": target},
               {"event": "food_delivery", "start_s": round(t_drop, 2), "end_s": round(t_drop, 2), "tracks": [staff_id], "table_id": target}]
    # 2. arriving party to a free table
    if free:
        ft = rng.choice(sorted(free))
        seats = tables[ft]["seats"][:rng.randint(1, min(3, len(tables[ft]["seats"])))]
        t_enter = rng.uniform(1, 6)
        members = []
        for k, (sx, sy, _, _) in enumerate(seats):
            tid = oid; oid += 1
            te = t_enter + k * 0.8
            ta = _walk(te, entrance, (sx, sy))
            actors.append({"track": tid, "role": "customer", "color": rng.choice([(200, 60, 60), (60, 110, 200), (70, 160, 90), (220, 180, 60)]),
                           "path": [(te, *entrance), (ta, sx, sy)], "visible_from": te, "visible_to": duration + 1, "seated_from": ta + 1.0})
            members.append((tid, te, ta))
        events.append({"event": "arrival", "start_s": round(min(m[1] for m in members), 2), "end_s": round(max(m[2] for m in members), 2),
                       "tracks": [m[0] for m in members], "table_id": ft})
        events.append({"event": "seating", "start_s": round(min(m[2] for m in members), 2), "end_s": round(max(m[2] for m in members) + 1.0, 2),
                       "tracks": [m[0] for m in members], "table_id": ft})
    # 3. optional departure of one seated guest
    if seated_now and rng.random() < 0.6:
        g = rng.choice(sorted(seated_now))
        p = seated_now[g]
        t_stand = rng.uniform(4, duration / 2)
        t_exit = _walk(t_stand + 1, (p.cx, p.cy), entrance)
        static = [q for q in static if q.oid != g]
        actors.append({"track": g, "role": "customer", "color": p.color, "path": [(0, p.cx, p.cy), (t_stand + 1, p.cx, p.cy), (t_exit, *entrance)],
                       "visible_from": 0, "visible_to": t_exit, "seated_until": t_stand, "seated_from": None})
        events.append({"event": "customer_departure", "start_s": round(t_stand, 2), "end_s": round(min(t_exit, duration), 2), "tracks": [g],
                       "table_id": p.meta["table_id"], "censored_end": t_exit > duration})
    seq = f"seq_{seed:06d}"
    d = out_root / seq
    (d / "img1").mkdir(parents=True, exist_ok=True)
    gt, frames = [], []
    for f in range(n_frames):
        t = f / FPS
        prims = list(static)
        if t >= t_drop:
            prims.append(plate)
        for a in actors:
            if not (a["visible_from"] <= t <= a["visible_to"]):
                continue
            (x, y), moving = _path_pos(a["path"], t)
            if a.get("seated_from") is not None and t >= a["seated_from"]:
                post = "seated"
            elif a.get("seated_until") is not None and t < a["seated_until"]:
                post = "seated"
            else:
                post = "walking" if moving else "standing"
            prims += person_prims(a["track"], x, y, post, a["role"], a["color"])
        arr, _, objects, _ = rasterize(prims, cam, light, floor, seed * 1000 + f, noise, 0.0)
        _save_jpg(arr, d / "img1" / f"{f + 1:06d}.jpg")
        for o in objects:
            if o["class"] == "person":
                x, y, w, h = o["bbox"]
                gt.append(f"{f + 1},{o['oid']},{x},{y},{w},{h},1,1,{o['visible_fraction']}")
        frames.append({"frame": f + 1, "t_s": t, "persons": [{"track": o["oid"], "posture": o["posture"], "role": o["role"], "bbox": o["bbox"],
                                                              "visible_fraction": o["visible_fraction"]} for o in objects if o["class"] == "person"],
                       "plate_on_target_table": t >= t_drop})
    seen_at: dict[int, list[float]] = {}
    for fr in frames:
        for pr in fr["persons"]:
            seen_at.setdefault(pr["track"], []).append(fr["t_s"])
    kept = []
    for e in events:
        if e["start_s"] >= duration:
            continue                                   # starts after the clip: not part of this sequence
        if e["end_s"] > duration:
            e["end_s"], e["censored_end"] = duration, True
        e.setdefault("censored_end", False)
        e["observable_tracks"] = [t for t in e["tracks"] if any(e["start_s"] - 0.5 <= x <= e["end_s"] + 0.5 for x in seen_at.get(t, []))]
        e["observable"] = bool(e["observable_tracks"])
        e["uncertainty_s"] = round(0.5 / FPS, 3)       # exact in simulation; half a frame interval at the sampled rate
        kept.append(e)
    events = kept
    (d / "gt").mkdir(exist_ok=True)
    atomic_write(d / "gt" / "gt.txt", "\n".join(gt) + "\n")
    atomic_write(d / "seqinfo.ini", f"[Sequence]\nname={seq}\nimDir=img1\nframeRate={int(FPS)}\nseqLength={n_frames}\nimWidth={W}\nimHeight={H}\nimExt=.jpg\n")
    meta = {"sequence": seq, "generator": GENERATOR, "seed": seed, "origin": "synthetic", "fps": FPS, "frames": n_frames, "duration_s": duration,
            "viewpoint": view, "camera": cam.params, "layout": layout, "events": events, "per_frame": frames,
            "mot_format": "frame,track_id,x,y,w,h,conf,class(1=person),visibility", "track_ids": "anonymous, scoped to this sequence"}
    atomic_write(d / "annotations.json", json.dumps(meta))
    return {"sequence": seq, "frames": n_frames, "tracks": len({l.split(',')[1] for l in gt}), "boxes": len(gt), "events": len(events)}


def check_sequence(meta: dict, gt_lines: list[str]) -> list[str]:
    """Structural/temporal validity: monotonic frames, boxes in image, events ordered and referencing visible tracks."""
    errs = []
    tracks = set()
    for line in gt_lines:
        f, tid, x, y, w, h, conf, cls, vis = line.split(",")
        tracks.add(int(tid))
        if not (1 <= int(f) <= meta["frames"]):
            errs.append(f"frame out of range {line}")
        if int(x) < 0 or int(y) < 0 or int(x) + int(w) > W or int(y) + int(h) > H or int(w) <= 0 or int(h) <= 0:
            errs.append(f"box out of image {line}")
        if not (0 < float(vis) <= 1):
            errs.append(f"visibility {line}")
    for e in meta["events"]:
        if e["end_s"] < e["start_s"]:
            errs.append(f"event ends before start {e}")
        if e["end_s"] > meta["duration_s"] or e["start_s"] < 0:
            errs.append(f"event outside clip {e}")
        if not set(e["observable_tracks"]) <= tracks:
            errs.append(f"observable track not in ground truth ({e['event']})")
        if e["observable"] != bool(e["observable_tracks"]):
            errs.append(f"observable flag inconsistent ({e['event']})")
    return errs


def generate(root: Path, n: int, seed0: int = 300000, frames: int = 40) -> dict:
    from .manifest import Checkpoint, append_jsonl
    out = root / "synthetic" / "tracking"
    ck = Checkpoint(root / "checkpoints" / "synthetic_tracking.jsonl")
    made, problems = [], []
    for i in range(n):
        seed = seed0 + i
        if f"{GENERATOR}:{seed}" in ck:
            continue
        r = sequence(seed, out, frames)
        d = out / r["sequence"]
        errs = check_sequence(json.loads((d / "annotations.json").read_text()), (d / "gt" / "gt.txt").read_text().splitlines())
        r["errors"] = errs
        problems += errs
        append_jsonl(out / "sequences.jsonl", [r])
        ck.mark(f"{GENERATOR}:{seed}")
        made.append(r)
    return {"generated": len(made), "frames": sum(m["frames"] for m in made), "boxes": sum(m["boxes"] for m in made),
            "events": sum(m["events"] for m in made), "validation_errors": len(problems), "error_sample": problems[:5]}
