"""Actual distributions and coverage gaps against the Phase 8A targets (targets are aspirations, not results)."""
from __future__ import annotations
import json
from collections import Counter

from .config import Layout
from .manifest import read_jsonl, write_json

TARGETS_INITIAL = {"general_detection_images": 20000, "restaurant_specific_images": 10000, "posture_samples": 5000,
                   "table_occupancy_samples": 5000, "service_action_clips": 2000, "tracking_sequences": 100,
                   "spatial_relationship_annotations": 10000, "hard_negatives": 2000, "difficult_scene_samples": 2000,
                   "synthetic_restaurant_images": 3000, "synthetic_operational_sessions": 10000, "synthetic_tracking_sequences": 40, "authorized_real_video_hours": 10}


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
    scen: dict[str, list[str]] = {k: [] for k in ("real_tables_no_person_source_labels", "real_tables_with_tableware_no_person_source_labels",
                                                  "real_standing_person_near_table_rule", "real_crowded_10plus_persons_or_crowd_region",
                                                  "real_low_light_tag", "real_backlit_tag", "real_blur_tag", "real_booth_or_sofa_seating",
                                                  "real_outdoor_dining_siglip_candidate", "synthetic_empty_table_with_tableware",
                                                  "synthetic_obstructed_table", "synthetic_heavily_occluded_person", "synthetic_low_light",
                                                  "synthetic_overhead_view", "synthetic_combined_or_booth_tables")}
    tableware = {"cup", "glass", "bowl", "bottle", "cutlery", "food_item"}
    for s in real:
        sid = s["sample_id"]
        objs = refs.get(sid, {"objects": []})["objects"]
        cls = {o["class"] for o in objs}
        persons = [o for o in objs if o["class"] == "person"]
        if "dining_table" in cls and not persons:
            scen["real_tables_no_person_source_labels"].append(sid)
            if cls & tableware:
                scen["real_tables_with_tableware_no_person_source_labels"].append(sid)
        if len(persons) >= 10 or any(o["iscrowd"] for o in objs):
            scen["real_crowded_10plus_persons_or_crowd_region"].append(sid)
        if "sofa" in cls or "bench" in cls:
            scen["real_booth_or_sofa_seating"].append(sid)
        for t, k in (("low_light", "real_low_light_tag"), ("overexposed_or_backlit", "real_backlit_tag"), ("possibly_blurred", "real_blur_tag")):
            if t in s.get("difficulty", []):
                scen[k].append(sid)
        if env.get(sid) == "outdoor_dining":
            scen["real_outdoor_dining_siglip_candidate"].append(sid)
        r = rel.get(sid)
        if r:
            linked = {x["subject"] for x in r["from_source"]["relations"]}
            if any(p["posture"] == "standing" and p["id"] in linked for p in r["from_source"]["persons"]):
                scen["real_standing_person_near_table_rule"].append(sid)
    for s in syn:
        sid = s["sample_id"]
        if any(o["observation"] == "empty" and o["items_on_table"] for o in s["table_observations"]):
            scen["synthetic_empty_table_with_tableware"].append(sid)
        if any(o["observation"] == "obstructed" for o in s["table_observations"]):
            scen["synthetic_obstructed_table"].append(sid)
        if any(o["class"] == "person" and o["visible_fraction"] < 0.4 for o in s["objects"]):
            scen["synthetic_heavily_occluded_person"].append(sid)
        if s["lighting"] == "low":
            scen["synthetic_low_light"].append(sid)
        if s["viewpoint"] == "overhead":
            scen["synthetic_overhead_view"].append(sid)
        if any(o["kind"] == "booth" for o in s["table_observations"]):
            scen["synthetic_combined_or_booth_tables"].append(sid)
    write_json(lay.path("reports") / "scenarios.json", {k: sorted(v) for k, v in scen.items()})
    not_covered = ["mirrors/reflections", "posters containing people", "mannequins", "children seated with adults (no age labels by policy; not countable)",
                   "camera obstruction (real)", "staff cleaning occupied areas", "combined tables (real)"]
    actual = {"general_detection_images": len(real), "restaurant_specific_images": 0,
              "posture_samples": c["posture_real_rule"]["seated"] + c["posture_real_rule"]["standing"],
              "table_occupancy_samples": sum(c["occupancy_real_rule"].values()), "service_action_clips": 0, "tracking_sequences": 0,
              "spatial_relationship_annotations": sum(len(r["from_source"]["relations"]) for r in rel.values()),
              "hard_negatives": len(scen["real_tables_with_tableware_no_person_source_labels"]) + len(scen["synthetic_empty_table_with_tableware"]),
              "difficult_scene_samples": sum(1 for s in real if s.get("difficulty")) + len(scen["real_crowded_10plus_persons_or_crowd_region"]),
              "synthetic_restaurant_images": len(syn), "synthetic_operational_sessions": ops.get("sessions", 0),
              "synthetic_tracking_sequences": sum(1 for _ in read_jsonl(lay.path("synthetic") / "tracking" / "sequences.jsonl")) if (lay.path("synthetic") / "tracking" / "sequences.jsonl").exists() else 0,
              "authorized_real_video_hours": 0}
    notes = {"general_detection_images": "dining-context COCO images (licence-filtered); source human labels",
             "restaurant_specific_images": "0: no verified restaurant-environment source was acquirable (Roboflow: no credentials; recordings: not authorised). COCO dining-context images are NOT counted as restaurant-specific.",
             "posture_samples": "persons whose source keypoints yield seated/standing via posture-rule-1: heuristic_candidate, unreviewed",
             "table_occupancy_samples": "real dining tables with a rule-derived observation from source labels: heuristic_candidate, unreviewed",
             "spatial_relationship_annotations": "person_at_table relations derived by rule from source boxes: heuristic_candidate",
             "hard_negatives": "images: real COCO tables-with-tableware and zero person labels (source-labelled negatives, not verified: COCO labels every person instance by protocol, but misses happen) + synthetic empty tables with tableware (exact). Mirrors/posters/mannequins: none",
             "difficult_scene_samples": "real images tagged low-light/blur/backlit by image statistics (heuristic, unreviewed) + crowded (>=10 persons or crowd region); may overlap",
             "tracking_sequences": "0 real: no video acquired (synthetic sequences counted separately; integration only)",
             "synthetic_tracking_sequences": "procedural, exact MOT + temporal events; not evidence of field tracking accuracy", "service_action_clips": "0: no video acquired",
             "authorized_real_video_hours": "0: camera access not authorised (Phase 9)"}
    gaps = {k: {"target": v, "actual": actual[k], "fraction": round(actual[k] / v, 3), "note": notes.get(k, "")} for k, v in TARGETS_INITIAL.items()}
    under = sorted(((k, n) for k, n in c["class_real"].items()), key=lambda z: z[1])[:5]
    missing_real = [k for k in ("plate", "tray", "booth", "counter", "food_container", "cleaning_equipment") if c["class_real"][k] == 0]
    queues = {"acquisition": [f"real labels for {k} (no COCO source class; Open Images V7 candidate after per-image licence check)" for k in missing_real]
              + ["restaurant overhead/oblique CCTV-style imagery (authorised recordings, Phase 9)", "video for tracking and service actions"],
              "annotation": [f"underrepresented real class {k} ({n} labels)" for k, n in under]
              + ["role labels (staff/customer) require operational context: none in public data"]}
    out = {"distributions": {k: dict(v.most_common()) for k, v in c.items()}, "targets_initial": gaps, "queues": queues,
           "scenarios": {k: len(v) for k, v in scen.items()}, "scenarios_not_covered": not_covered,
           "scenario_note": "real_tables_no_person_* are source-labelled negatives, not verified (COCO protocol labels every person; misses happen); *_rule, *_tag and *_siglip_candidate are unreviewed candidates"}
    write_json(lay.path("reports") / "coverage.json", out)
    return {"targets": {k: f"{v['actual']}/{v['target']}" for k, v in gaps.items()}, "missing_real_classes": missing_real,
            "scenarios": out["scenarios"]}
