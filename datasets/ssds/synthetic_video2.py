"""Synthetic tracking / temporal-event sequences, generator v2 (P8A.2 §13). Same renderer and conventions as v1 (fixed
layout + camera, stylised bodies, anonymous clip-scoped track ids), plus:
  * per-frame truth per person: posture, activity, and table_id (only while seated at that table, else null)
  * event types: staff_approach, staff_table_interaction, food_delivery, dish_collection, arrival, seating,
    standing_temporarily, walking_past, customer_departure, table_vacated, cleaning, camera_obstruction
  * partial or full camera obstruction intervals; person boxes are recomputed from the occluded instance mask and
    persons with no visible pixels are omitted for that frame (visibility 0 is not written to MOT)
Every scenario is scripted, so event times are exact in simulation. Simplifications (documented, not hidden): straight
walking paths (people may pass through furniture), no arm motion, no real appearance. Synthetic: never evidence of
field tracking/action/occupancy accuracy."""
from __future__ import annotations
import json
import math
import random
from pathlib import Path

import numpy as np
from PIL import Image

from .manifest import atomic_write

from .synthetic_images import H, W, Prim, generate_layout, pick_camera, populate, rasterize
from .synthetic_video import FPS, _path_pos, _save_jpg, _walk, person_prims, check_sequence

GENERATOR = "synthetic_track_v2"


class Actor:
    def __init__(self, track, role, color, path, visible_from, visible_to, schedule=None):
        self.track, self.role, self.color, self.path = track, role, color, path
        self.visible_from, self.visible_to = visible_from, visible_to
        self.schedule = schedule or []          # [(t0, t1, posture, activity, table_id)] overrides; else walking/standing

    def state(self, t):
        (x, y), moving = _path_pos(self.path, t)
        for t0, t1, post, act, tid in self.schedule:
            if t0 <= t < t1:
                return x, y, post, act, tid
        return x, y, ("walking" if moving else "standing"), ("walking" if moving else "standing"), None


def sequence(seed: int, out_root: Path, n_frames: int = 48) -> dict:
    rng = random.Random(seed)
    layout, static, state = generate_layout(rng)
    populate(rng, static, state, (layout["width"], layout["height"]))
    cam, view = pick_camera(rng, layout)
    light = rng.uniform(0.45, 1.15)
    floor = rng.choice([(180, 170, 160), (120, 100, 85), (200, 200, 205), (90, 90, 95)])
    noise = rng.uniform(1, 6)
    oid = max(p.oid for p in static) + 1
    tables = state["tables"]
    rw, rh = layout["width"], layout["height"]
    entrance = (rw * rng.choice([0.05, 0.95]), rh * rng.uniform(0.3, 0.7))
    duration = n_frames / FPS
    actors: list[Actor] = []
    events: list[dict] = []
    extra_prims: list[tuple[float, float, Prim]] = []        # (t_from, t_to, prim)
    seated_static = {p.oid: p for p in static if p.cls == "person" and p.meta.get("posture") == "seated"}
    by_table = {}
    for p in seated_static.values():
        by_table.setdefault(p.meta["table_id"], []).append(p)
    occupied = sorted(by_table)
    free = sorted(t for t in tables if t not in by_table and tables[t]["seats"])

    def new_oid():
        nonlocal oid
        oid += 1
        return oid - 1

    def side_stop(tid, off=35):
        tp = tables[tid]["prim"]
        return (tp.cx + tp.w / 2 + off, tp.cy)

    def to_actor(p, t_until_seated_end=None):
        """Convert a static seated guest into an actor (removed from static prims)."""
        nonlocal static
        static = [q for q in static if q.oid != p.oid]
        return p

    scenarios = rng.sample(["delivery", "arrival", "walking_past", "standing_temporarily", "departure_cleaning", "dish_collection"],
                           k=rng.randint(3, 5))
    # --- delivery (+ optional later dish collection by a second visit)
    if "delivery" in scenarios or "dish_collection" in scenarios:
        target = rng.choice(occupied) if occupied else rng.choice(sorted(tables))
        tp = tables[target]["prim"]
        stop = side_stop(target)
        t0 = rng.uniform(0, 4)
        ta = _walk(t0, entrance, stop)
        tl = ta + rng.uniform(3, 6)
        tb = _walk(tl, stop, entrance)
        sid = new_oid()
        actors.append(Actor(sid, "staff", (20, 20, 20), [(t0, *entrance), (ta, *stop), (tl, *stop), (tb, *entrance)], t0, tb,
                            [(ta, tl, "standing", "staff_table_interaction", None)]))
        t_drop = (ta + tl) / 2
        plate = Prim(new_oid(), "plate", tp.cx + rng.uniform(-10, 10), tp.cy + rng.uniform(-10, 10), 26, 26, 75, 77, 0, True, (240, 240, 235), {"table_id": target})
        t_pick = math.inf
        if "dish_collection" in scenarios:
            c0 = tb + rng.uniform(1, 4)
            ca = _walk(c0, entrance, stop)
            cl = ca + rng.uniform(2, 4)
            cb = _walk(cl, stop, entrance)
            cid = new_oid()
            actors.append(Actor(cid, "staff", (25, 25, 30), [(c0, *entrance), (ca, *stop), (cl, *stop), (cb, *entrance)], c0, cb,
                                [(ca, cl, "standing", "staff_table_interaction", None)]))
            t_pick = (ca + cl) / 2
            events += [{"event": "staff_approach", "start_s": c0, "end_s": ca, "tracks": [cid], "table_id": target},
                       {"event": "staff_table_interaction", "start_s": ca, "end_s": cl, "tracks": [cid], "table_id": target},
                       {"event": "dish_collection", "start_s": t_pick, "end_s": t_pick, "tracks": [cid], "table_id": target}]
        extra_prims.append((t_drop, t_pick, plate))
        events += [{"event": "staff_approach", "start_s": t0, "end_s": ta, "tracks": [sid], "table_id": target},
                   {"event": "staff_table_interaction", "start_s": ta, "end_s": tl, "tracks": [sid], "table_id": target},
                   {"event": "food_delivery", "start_s": t_drop, "end_s": t_drop, "tracks": [sid], "table_id": target}]
    # --- arrival of a party at a free table
    if "arrival" in scenarios and free:
        ft = rng.choice(free)
        free.remove(ft)
        seats = tables[ft]["seats"][:rng.randint(1, min(4, len(tables[ft]["seats"])))]
        te0 = rng.uniform(1, 8)
        members = []
        for k, (sx, sy, _, _) in enumerate(seats):
            tid = new_oid()
            te = te0 + k * 0.8
            ta = _walk(te, entrance, (sx, sy))
            ts = ta + 1.0
            actors.append(Actor(tid, "customer", rng.choice([(200, 60, 60), (60, 110, 200), (70, 160, 90), (220, 180, 60)]),
                                [(te, *entrance), (ta, sx, sy)], te, duration + 1,
                                [(ta, ts, "standing", "seating", None), (ts, duration + 1, "seated", "seated", ft)]))
            members.append((tid, te, ta, ts))
        events += [{"event": "arrival", "start_s": min(m[1] for m in members), "end_s": max(m[2] for m in members), "tracks": [m[0] for m in members], "table_id": ft},
                   {"event": "seating", "start_s": min(m[2] for m in members), "end_s": max(m[3] for m in members), "tracks": [m[0] for m in members], "table_id": ft}]
    # --- walking past a table (hard negative for occupancy)
    if "walking_past" in scenarios:
        tid_near = rng.choice(sorted(tables))
        tp = tables[tid_near]["prim"]
        y_line = tp.cy + rng.choice([-1, 1]) * (tp.d / 2 + rng.uniform(30, 60))
        a, b = (20.0, y_line), (rw - 20.0, y_line)
        if rng.random() < 0.5:
            a, b = b, a
        t0 = rng.uniform(0, duration / 2)
        t1 = _walk(t0, a, b, speed=rng.uniform(90, 140))
        wid = new_oid()
        role = rng.choice(["customer", "staff", "unknown"])
        actors.append(Actor(wid, role, (20, 20, 20) if role == "staff" else (120, 80, 160), [(t0, *a), (t1, *b)], t0, t1,
                            [(t0, t1, "walking", "walking_past", None)]))
        # the 'near' interval: while within 80 cm of the table footprint edge (x-extent of the table +- 80)
        xa, xb = tp.cx - tp.w / 2 - 80, tp.cx + tp.w / 2 + 80
        speed = abs(b[0] - a[0]) / (t1 - t0)
        tin = t0 + (min(abs(xa - a[0]), abs(xb - a[0]))) / speed
        tout = t0 + (max(abs(xa - a[0]), abs(xb - a[0]))) / speed
        events.append({"event": "walking_past", "start_s": max(t0, tin), "end_s": min(t1, tout), "tracks": [wid], "table_id": tid_near})
    # --- a seated guest stands temporarily and sits again
    if "standing_temporarily" in scenarios and by_table:
        cand = [p for ps in by_table.values() for p in ps]
        g = rng.choice(sorted(cand, key=lambda p: p.oid))
        static = [q for q in static if q.oid != g.oid]
        tid = g.meta["table_id"]
        ts = rng.uniform(2, duration / 2)
        te = ts + rng.uniform(3, 7)
        actors.append(Actor(g.oid, "customer", g.color, [(0, g.cx, g.cy)], 0, duration + 1,
                            [(0, ts, "seated", "seated", tid), (ts, te, "standing", "standing_temporarily", None), (te, duration + 1, "seated", "seated", tid)]))
        events.append({"event": "standing_temporarily", "start_s": ts, "end_s": te, "tracks": [g.oid], "table_id": tid})
        by_table[tid] = [p for p in by_table[tid] if p.oid != g.oid]
        if not by_table[tid]:
            del by_table[tid]
    # --- whole-party departure, then cleaning by staff
    if "departure_cleaning" in scenarios and by_table:
        tid = rng.choice(sorted(by_table))
        party = by_table.pop(tid)
        t_stand = rng.uniform(2, duration / 3)
        last_exit = t_stand
        for k, g in enumerate(party):
            static = [q for q in static if q.oid != g.oid]
            ts = t_stand + 0.5 * k
            tx = _walk(ts + 1, (g.cx, g.cy), entrance)
            last_exit = max(last_exit, tx)
            actors.append(Actor(g.oid, "customer", g.color, [(0, g.cx, g.cy), (ts + 1, g.cx, g.cy), (tx, *entrance)], 0, tx,
                                [(0, ts, "seated", "seated", tid), (ts, ts + 1, "standing", "departing", None)]))
            events.append({"event": "customer_departure", "start_s": ts, "end_s": min(tx, duration), "tracks": [g.oid], "table_id": tid,
                           "censored_end": tx > duration})
        t_vacant = t_stand + 0.5 * (len(party) - 1) + 1
        events.append({"event": "table_vacated", "start_s": t_vacant, "end_s": t_vacant, "tracks": [g.oid for g in party], "table_id": tid})
        stop = side_stop(tid)
        c0 = t_vacant + rng.uniform(1, 4)
        ca = _walk(c0, entrance, stop)
        cl = ca + rng.uniform(4, 8)
        cb = _walk(cl, stop, entrance)
        cid = new_oid()
        actors.append(Actor(cid, "staff", (30, 30, 30), [(c0, *entrance), (ca, *stop), (cl, *stop), (cb, *entrance)], c0, cb,
                            [(ca, cl, "standing", "cleaning", None)]))
        events.append({"event": "cleaning", "start_s": ca, "end_s": cl, "tracks": [cid], "table_id": tid})
    # --- camera obstruction (30% of sequences): partial (corner occluder) or full (lens covered)
    obstruction = None
    if rng.random() < 0.3:
        o0 = rng.uniform(2, duration - 4)
        o1 = o0 + rng.uniform(1.5, 4)
        kind = rng.choice(["partial", "partial", "full"])
        rect = (0, 0, W, H) if kind == "full" else (rng.choice([0, W // 2]), rng.choice([0, H // 3]), W // 2, int(H * rng.uniform(0.4, 0.66)))
        obstruction = {"start_s": o0, "end_s": o1, "kind": kind, "rect_xywh": list(rect)}
        events.append({"event": "camera_obstruction", "start_s": o0, "end_s": o1, "tracks": [], "table_id": None, "kind": kind})

    seq = f"seq2_{seed:06d}"
    d = out_root / seq
    (d / "img1").mkdir(parents=True, exist_ok=True)
    gt, frames = [], []
    static_seated_table = {p.oid: p.meta["table_id"] for p in static if p.cls == "person" and p.meta.get("posture") == "seated"}
    static_roles = {p.oid: (p.meta.get("posture"), p.meta.get("role")) for p in static if p.cls == "person" and "posture" in p.meta}
    for f in range(n_frames):
        t = f / FPS
        prims = list(static) + [p for a0, a1, p in extra_prims if a0 <= t < a1]
        live = {}
        for a in actors:
            if not (a.visible_from <= t <= a.visible_to):
                continue
            x, y, post, act, tid = a.state(t)
            prims += person_prims(a.track, x, y, "seated" if post == "seated" else "standing", a.role, a.color)
            live[a.track] = (post, act, tid, a.role)
        arr, m, objects, _ = rasterize(prims, cam, light, floor, seed * 1000 + f, noise, 0.0)
        obstructed = None
        if obstruction and obstruction["start_s"] <= t < obstruction["end_s"]:
            x0, y0, ww, hh = obstruction["rect_xywh"]
            arr = arr.copy()
            blk = np.random.default_rng(seed * 7919 + f).normal(8, 2, arr[y0:y0 + hh, x0:x0 + ww].shape)
            arr[y0:y0 + hh, x0:x0 + ww] = np.clip(blk, 0, 255).astype(np.uint8)        # opaque occluder: consistent with mask = 0
            m = m.copy()
            m[y0:y0 + hh, x0:x0 + ww] = 0
            obstructed = obstruction["kind"]
            recomputed = []
            for o in objects:
                ys, xs = np.nonzero(m == o["oid"])
                if len(xs) == 0:
                    continue
                full = o["visible_pixels"] / max(o["visible_fraction"], 1e-6)
                o = dict(o, bbox=[int(xs.min()), int(ys.min()), int(xs.max() - xs.min() + 1), int(ys.max() - ys.min() + 1)],
                         visible_pixels=len(xs), visible_fraction=round(min(1.0, len(xs) / full), 3))
                recomputed.append(o)
            objects = recomputed
        _save_jpg(arr, d / "img1" / f"{f + 1:06d}.jpg")
        persons = []
        for o in objects:
            if not person_annotatable(o):
                continue
            x, y, w, h = o["bbox"]
            gt.append(f"{f + 1},{o['oid']},{x},{y},{w},{h},1,1,{o['visible_fraction']}")
            if o["oid"] in live:
                post, act, tid, role = live[o["oid"]]
            else:
                post, role = static_roles.get(o["oid"], ("standing", "unknown"))
                act = "seated" if post == "seated" else "standing"
                tid = static_seated_table.get(o["oid"])
            persons.append({"track": o["oid"], "posture": "walking" if post == "walking" else post, "activity": act, "role": role,
                            "table_id": tid if post == "seated" else None, "bbox": o["bbox"], "visible_fraction": o["visible_fraction"]})
        frames.append({"frame": f + 1, "t_s": t, "persons": persons, "obstructed": obstructed})
    seen_at: dict[int, list[float]] = {}
    for fr in frames:
        for pr in fr["persons"]:
            seen_at.setdefault(pr["track"], []).append(fr["t_s"])
    kept = []
    for e in events:
        e["start_s"], e["end_s"] = round(e["start_s"], 2), round(e["end_s"], 2)
        if e["start_s"] >= duration:
            continue
        if e["end_s"] > duration:
            e["end_s"], e["censored_end"] = duration, True
        e.setdefault("censored_end", False)
        e["observable_tracks"] = [t for t in e["tracks"] if any(e["start_s"] - 0.5 <= x <= e["end_s"] + 0.5 for x in seen_at.get(t, []))]
        e["observable"] = bool(e["observable_tracks"]) or e["event"] == "camera_obstruction"
        e["uncertainty_s"] = round(0.5 / FPS, 3)
        kept.append(e)
    (d / "gt").mkdir(exist_ok=True)
    atomic_write(d / "gt" / "gt.txt", "\n".join(gt) + "\n")
    atomic_write(d / "seqinfo.ini", f"[Sequence]\nname={seq}\nimDir=img1\nframeRate={int(FPS)}\nseqLength={n_frames}\nimWidth={W}\nimHeight={H}\nimExt=.jpg\n")
    meta = {"sequence": seq, "generator": GENERATOR, "seed": seed, "origin": "synthetic", "fps": FPS, "frames": n_frames, "duration_s": duration,
            "viewpoint": view, "lighting": "low" if light < 0.65 else "normal", "camera": cam.params, "layout": layout, "scenarios": sorted(scenarios),
            "obstruction": obstruction, "events": kept, "per_frame": frames,
            "mot_format": "frame,track_id,x,y,w,h,conf,class(1=person),visibility", "track_ids": "anonymous, scoped to this sequence",
            "simplifications": "straight-line paths through furniture possible; no arm motion; stylised bodies; exact scripted event times"}
    atomic_write(d / "annotations.json", json.dumps(meta))
    return {"sequence": seq, "frames": n_frames, "tracks": len({l.split(',')[1] for l in gt}), "boxes": len(gt), "events": len(kept),
            "event_types": sorted({e["event"] for e in kept})}


def person_annotatable(o: dict) -> bool:
    """A person enters MOT ground truth only when its stored (3-decimal) visible fraction is > 0. A few-pixel sliver whose
    fraction rounds to 0.0 is omitted from gt and per_frame alike, as the module docstring promises (erratum: before
    this check, 3 of 220 sequences carried 1x1/1x2 boxes with visibility 0.0)."""
    return o["class"] == "person" and o["visible_fraction"] > 0


def check_v2(meta: dict, gt_lines: list[str]) -> list[str]:
    track_events = [e for e in meta["events"] if e["event"] != "camera_obstruction"]
    errs = check_sequence(dict(meta, events=track_events), gt_lines)
    for e in meta["events"]:
        if e["event"] == "camera_obstruction":
            inside = [fr for fr in meta["per_frame"] if e["start_s"] <= fr["t_s"] < e["end_s"]]
            if not inside or any(not fr["obstructed"] for fr in inside):
                errs.append(f"obstruction interval not flagged on its frames {e['start_s']}-{e['end_s']}")
            if any(fr["obstructed"] for fr in meta["per_frame"] if not (e["start_s"] <= fr["t_s"] < e["end_s"] + 1e-9)):
                errs.append("frame flagged obstructed outside the interval")
    for fr in meta["per_frame"]:
        for p in fr["persons"]:
            if p["posture"] == "seated" and not p["table_id"]:
                errs.append(f"seated without table f{fr['frame']} t{p['track']}")
            if p["posture"] != "seated" and p["table_id"]:
                errs.append(f"table_id while not seated f{fr['frame']} t{p['track']}")
    return errs


def generate(root: Path, n: int, seed0: int = 400000, frames: int = 48) -> dict:
    from .manifest import Checkpoint, append_jsonl
    out = root / "synthetic" / "tracking"
    ck = Checkpoint(root / "checkpoints" / "synthetic_tracking_v2.jsonl")
    made, problems = [], []
    for i in range(n):
        seed = seed0 + i
        if f"{GENERATOR}:{seed}" in ck:
            continue
        r = sequence(seed, out, frames)
        dd = out / r["sequence"]
        errs = check_v2(json.loads((dd / "annotations.json").read_text()), (dd / "gt" / "gt.txt").read_text().splitlines())
        r["errors"] = errs
        problems += errs
        append_jsonl(out / "sequences_v2.jsonl", [r])
        ck.mark(f"{GENERATOR}:{seed}")
        made.append(r)
    return {"generated": len(made), "frames": sum(m["frames"] for m in made), "boxes": sum(m["boxes"] for m in made),
            "events": sum(m["events"] for m in made), "validation_errors": len(problems), "error_sample": problems[:5]}
