"""Actual distributions and coverage gaps against the Phase 8A targets (targets are aspirations, not results)."""
from __future__ import annotations
import json
from collections import Counter

from .config import Layout
from .manifest import read_jsonl, write_json

TARGETS_INITIAL = {"general_detection_images": 20000, "restaurant_specific_images": 10000, "posture_samples": 5000,
                   "table_occupancy_samples": 5000, "service_action_clips": 2000, "tracking_sequences": 100,
                   "spatial_relationship_annotations": 10000, "hard_negatives": 2000, "difficult_scene_samples": 2000,
                   "synthetic_restaurant_images": 3000, "synthetic_operational_sessions": 10000, "authorized_real_video_hours": 10}


def size_bucket(b) -> str:
    a = b[2] * b[3]
    return "small(<32^2)" if a < 32 ** 2 else "medium" if a < 96 ** 2 else "large(>=96^2)"


def report(lay: Layout) -> dict:
    real = [s for s in read_jsonl(lay.path("processed") / "samples.jsonl") if s["status"] == "ok"]
    syn = list(read_jsonl(lay.path("synthetic") / "images" / "samples.jsonl"))
    refs = {}
    for f in sorted(lay.path("normalized").glob("coco2017_*.jsonl")):
        refs.update({r["sample_id"]: r for r in read_jsonl(f)})
    rel = {r["sample_id"]: r for r in read_jsonl(lay.path("candidates") / "relations.jsonl")}
    env = {r["sample_id"]: r["environment"] for r in read_jsonl(lay.path("candidates") / "siglip_scene.jsonl")}
    ops = json.loads((lay.path("synthetic") / "ops" / "manifest.json").read_text()) if (lay.path("synthetic") / "ops" / "manifest.json").exists() else {}
    c = {k: Counter() for k in ("class_real", "class_synthetic", "size_real", "size_synthetic", "source", "selection", "difficulty",
                                "viewpoint", "lighting", "occlusion_synthetic", "posture_real_rule", "posture_synthetic", "role_synthetic",
                                "occupancy_real_rule", "occupancy_synthetic", "guest_count_real_rule", "guest_count_synthetic", "provenance", "table_kind_synthetic",
                                "environment_real_siglip_candidate")}
    for s in real:
        c["source"][s["source"]] += 1
        c["selection"][s["selection"]] += 1
        c["environment_real_siglip_candidate"][env.get(s["sample_id"], "not_scored")] += 1
        c["difficulty"].update(s.get("difficulty", []) or ["none_detected"])
        c["viewpoint"]["unknown (COCO: not annotated)"] += 1
        c["lighting"]["low" if "low_light" in s.get("difficulty", []) else "not_low (heuristic)"] += 1
        for o in refs.get(s["sample_id"], {"objects": []})["objects"]:
            c["class_real"][o["class"]] += 1
            c["size_real"][size_bucket(o["bbox"])] += 1
            c["provenance"][o["provenance"]] += 1
        r = rel.get(s["sample_id"])
        if r:
            for p in r["from_source"]["persons"]:
                c["posture_real_rule"][p["posture"]] += 1
            for o in r["from_source"]["occupancy"]:
                c["occupancy_real_rule"][o["observation"]] += 1
                c["guest_count_real_rule"][str(o["guest_count_candidate"])] += 1
    for s in syn:
        c["source"]["synthetic_floor_v1"] += 1
        c["viewpoint"][s["viewpoint"]] += 1
        c["lighting"][s["lighting"]] += 1
        for o in s["objects"]:
            c["class_synthetic"][o["class"]] += 1
            c["size_synthetic"][size_bucket(o["bbox"])] += 1
            c["provenance"]["synthetic"] += 1
            vf = o["visible_fraction"]
            c["occlusion_synthetic"]["none(>=0.9)" if vf >= .9 else "partial(0.4-0.9)" if vf >= .4 else "heavy(<0.4)"] += 1
            if o["class"] == "person":
                c["posture_synthetic"][o["posture"]] += 1
                c["role_synthetic"][o["role"]] += 1
        for o in s["table_observations"]:
            c["occupancy_synthetic"][o["observation"]] += 1
            c["guest_count_synthetic"][str(o["guests_visible"])] += 1
            c["table_kind_synthetic"][o["kind"]] += 1
    hard_neg_syn = sum(1 for s in syn for o in s["table_observations"] if o["observation"] == "empty" and o["items_on_table"])
    actual = {"general_detection_images": len(real), "restaurant_specific_images": 0,
              "posture_samples": c["posture_real_rule"]["seated"] + c["posture_real_rule"]["standing"],
              "table_occupancy_samples": sum(c["occupancy_real_rule"].values()), "service_action_clips": 0, "tracking_sequences": 0,
              "spatial_relationship_annotations": sum(len(r["from_source"]["relations"]) for r in rel.values()),
              "hard_negatives": hard_neg_syn, "difficult_scene_samples": sum(1 for s in real if s.get("difficulty")),
              "synthetic_restaurant_images": len(syn), "synthetic_operational_sessions": ops.get("sessions", 0), "authorized_real_video_hours": 0}
    notes = {"general_detection_images": "dining-context COCO images (licence-filtered); source human labels",
             "restaurant_specific_images": "0: no verified restaurant-environment source was acquirable (Roboflow: no credentials; recordings: not authorised). COCO dining-context images are NOT counted as restaurant-specific.",
             "posture_samples": "persons whose source keypoints yield seated/standing via posture-rule-1: heuristic_candidate, unreviewed",
             "table_occupancy_samples": "real dining tables with a rule-derived observation from source labels: heuristic_candidate, unreviewed",
             "spatial_relationship_annotations": "person_at_table relations derived by rule from source boxes: heuristic_candidate",
             "hard_negatives": "synthetic only: empty tables with tableware and no guests (exact); no reviewed real hard negatives",
             "difficult_scene_samples": "real images tagged low-light/blur/backlit by image statistics (heuristic tags, not reviewed)",
             "tracking_sequences": "0: no video acquired", "service_action_clips": "0: no video acquired",
             "authorized_real_video_hours": "0: camera access not authorised (Phase 9)"}
    gaps = {k: {"target": v, "actual": actual[k], "fraction": round(actual[k] / v, 3), "note": notes.get(k, "")} for k, v in TARGETS_INITIAL.items()}
    under = sorted(((k, n) for k, n in c["class_real"].items()), key=lambda z: z[1])[:5]
    missing_real = [k for k in ("plate", "tray", "booth", "counter", "food_container", "cleaning_equipment") if c["class_real"][k] == 0]
    queues = {"acquisition": [f"real labels for {k} (no COCO source class; Open Images V7 candidate after per-image licence check)" for k in missing_real]
              + ["restaurant overhead/oblique CCTV-style imagery (authorised recordings, Phase 9)", "video for tracking and service actions"],
              "annotation": [f"underrepresented real class {k} ({n} labels)" for k, n in under]
              + ["role labels (staff/customer) require operational context: none in public data"]}
    out = {"distributions": {k: dict(v.most_common()) for k, v in c.items()}, "targets_initial": gaps, "queues": queues}
    write_json(lay.path("reports") / "coverage.json", out)
    return {"targets": {k: f"{v['actual']}/{v['target']}" for k, v in gaps.items()}, "missing_real_classes": missing_real}
