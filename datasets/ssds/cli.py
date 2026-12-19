"""ssds: SecureStore dataset engineering CLI. Every command prints one JSON result line; logs go to data/reports/runs.jsonl."""
from __future__ import annotations
import argparse
import json
import platform
import shutil
import sys
import time
from pathlib import Path

from . import config as C
from .manifest import append_jsonl, now
from .storage import Budget

COMMANDS: dict[str, callable] = {}


def command(name):
    def wrap(fn):
        COMMANDS[name] = fn
        return fn
    return wrap


def _budget(cfg, lay):
    b = cfg["budget"]
    return Budget(lay.root, b["max_total_bytes"], b["min_free_bytes"])


@command("inspect")
def cmd_inspect(cfg, lay, args):
    import subprocess
    out = {"os": platform.platform(), "python": sys.version.split()[0], "root": str(lay.root),
           "disk_free_bytes": shutil.disk_usage(lay.root).free, "data_used_bytes": _budget(cfg, lay).used,
           "ffmpeg_cli": shutil.which("ffmpeg"), "blender": shutil.which("blender")}
    try:
        import torch
        out["torch"] = torch.__version__
        out["cuda"] = torch.cuda.is_available()
        if out["cuda"]:
            p = torch.cuda.get_device_properties(0)
            out["gpu"] = {"name": p.name, "memory_bytes": p.total_memory, "capability": f"{p.major}.{p.minor}", "arch_list": torch.cuda.get_arch_list()}
    except Exception as e:  # torch optional for most commands
        out["torch_error"] = str(e)
    try:
        import cv2
        out["opencv"] = cv2.__version__
    except Exception:
        pass
    try:
        out["nvidia_smi"] = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader"],
                                           capture_output=True, text=True, timeout=10).stdout.strip()
    except Exception:
        out["nvidia_smi"] = None
    return out


@command("download")
def cmd_download(cfg, lay, args):
    from . import coco
    splits = args.splits or cfg["coco"]["splits"]
    budget = _budget(cfg, lay)
    if args.dry_run:
        return {"dry_run": True, "splits": splits, "budget_used": budget.used, "budget_max": budget.max_total}
    ann = coco.acquire_annotations(cfg, lay, budget, splits)
    out = {"annotations": {k: ann[k] for k in ("bytes", "sha256", "skipped")}}
    for s in splits:
        out[s] = {"selection": coco.select(lay, s, args.max_images or cfg["coco"]["max_images"], cfg["coco"]["seed"])}
        out[s]["images"] = coco.acquire_images(cfg, lay, budget, s)
    return out


@command("ingest")
def cmd_ingest(cfg, lay, args):
    from . import normalize
    return {s: normalize.ingest_coco(lay, s) for s in (args.splits or cfg["coco"]["splits"])}


@command("normalize")
def cmd_normalize(cfg, lay, args):
    from . import normalize
    return {s: normalize.normalize_coco(lay, s) for s in (args.splits or cfg["coco"]["splits"])}


@command("deduplicate")
def cmd_dedup(cfg, lay, args):
    from . import dedup
    from .manifest import read_jsonl, write_json
    samples = [s for s in read_jsonl(lay.path("processed") / "samples.jsonl") if s["status"] == "ok"]
    samples += [s for s in read_jsonl(lay.path("synthetic") / "images" / "samples.jsonl")]
    sem = None
    if (lay.path("candidates") / "siglip_scene.jsonl").exists():
        from . import semantic
        sp = semantic.similar_pairs(lay)
        sem = sp["pairs"]
        write_json(lay.path("reports") / "semantic_pairs.json", sp)
    r = dedup.group(samples, semantic_pairs=sem)
    write_json(lay.path("manifests") / "duplicate_groups.json", r)
    sizes = {}
    for g in r["groups"].values():
        sizes[g] = sizes.get(g, 0) + 1
    return {"samples": len(samples), "groups": len(sizes), "multi_member_groups": sum(1 for v in sizes.values() if v > 1),
            "exact_duplicates_excluded": len(r["exact_duplicates"]), "near_duplicate_pairs": len(r["near_pairs"]),
            "semantic_pairs_reported": r["semantic_pairs_reported"], "semantic_merged": r["semantic_merged"]}


@command("semantic")
def cmd_semantic(cfg, lay, args):
    from . import semantic
    a = cfg.get("annotate", {})
    return semantic.run(lay, model_id=a.get("scene_model", semantic.MODEL), revision=a.get("scene_revision", "main"))


@command("annotate")
def cmd_annotate(cfg, lay, args):
    from . import annotate
    which = args.splits or ["rtdetr", "fasterrcnn", "vitpose"]      # --splits reused as model selector
    out = {}
    for w in which:
        out[w] = annotate.run_pose(cfg, lay, args.limit) if w == "vitpose" else annotate.run_detector(cfg, lay, w, args.limit)
    return out


def _load_pairs(lay, model):
    from .manifest import read_jsonl
    cands = {r["sample_id"]: r for r in read_jsonl(lay.path("candidates") / f"{model}.jsonl")}
    refs = {}
    for f in sorted(lay.path("normalized").glob("coco2017_*.jsonl")):
        for r in read_jsonl(f):
            refs[r["sample_id"]] = r
    return {k: (refs[k], cands[k]) for k in sorted(refs) if k in cands}


@command("verify")
def cmd_verify(cfg, lay, args):
    """Per-class thresholds on val2017 calibration half; agreement reported on the val2017 evaluation half
    (and, labelled contaminated, on train2017). Writes reports/verification.json and review inputs."""
    import json as _j
    from . import verify as V
    from .manifest import read_jsonl, write_json
    groups = {}
    gpath = lay.path("manifests") / "duplicate_groups.json"
    if gpath.exists():
        groups = _j.loads(gpath.read_text())["groups"]
    classes = ["person", "dining_table", "chair", "cup", "glass", "bowl", "bottle", "cutlery", "food_item", "bench", "sofa", "kitchen_equipment"]
    report = {"reference": "COCO source annotations (source_provided), not SecureStore human review",
              "contamination": "RT-DETR, Faster R-CNN and ViTPose were trained on COCO train2017; val2017 was used by their authors for model selection",
              "partition": "sha256(duplicate group id)[0] % 2 -> calibration/evaluation, val2017 only", "models": {}}
    for model in ("rtdetr", "fasterrcnn"):
        pairs = _load_pairs(lay, model)
        part = {"calibration": [], "evaluation": [], "train2017_contaminated": []}
        for sid, pr in pairs.items():
            if ":val2017:" in sid:
                part[V.half(groups.get(sid, sid))].append(pr)
            else:
                part["train2017_contaminated"].append(pr)
        th = V.choose_thresholds(part["calibration"], classes)
        thr = {c: v["threshold"] for c, v in th.items() if v["threshold"] is not None}
        report["models"][model] = {"model": next(iter(pairs.values()))[1]["model"] if pairs else None,
            "revision": next(iter(pairs.values()))[1]["model_revision"] if pairs else None,
            "sizes": {k: len(v) for k, v in part.items()}, "thresholds": th,
            "evaluation_half": V.per_class_counts(part["evaluation"], classes, thr),
            "train2017_contaminated": V.per_class_counts(part["train2017_contaminated"], classes, thr),
            "calibration_ece_evaluation_half": V.calibration(part["evaluation"], classes)}
    pose = {r["sample_id"]: r for r in read_jsonl(lay.path("candidates") / "vitpose.jsonl")}
    refs = {sid: pr[0] for sid, pr in _load_pairs(lay, "rtdetr").items()}
    pp = [(refs[k], pose[k]) for k in sorted(pose) if k in refs and ":val2017:" in k]
    pt = [(refs[k], pose[k]) for k in sorted(pose) if k in refs and ":train2017:" in k]
    report["keypoints"] = {"val2017": V.keypoint_agreement(pp), "train2017_contaminated": V.keypoint_agreement(pt)}
    a, b = _load_pairs(lay, "rtdetr"), _load_pairs(lay, "fasterrcnn")
    thr_a = {c: v["threshold"] for c, v in report["models"]["rtdetr"]["thresholds"].items() if v["threshold"]}
    dis = {sid: V.disagreement(a[sid][1], b[sid][1], thr_a) for sid in a if sid in b}
    write_json(lay.path("reports") / "disagreements.json", dis)
    report["model_disagreement"] = {"samples": len(dis), "samples_with_disagreement": sum(1 for v in dis.values() if v),
                                    "objects": sum(len(v) for v in dis.values())}
    write_json(lay.path("reports") / "verification.json", report)
    ev = report["models"]["rtdetr"]["evaluation_half"]
    return {"sizes": report["models"]["rtdetr"]["sizes"],
            "rtdetr_eval": {c: [ev[c]["precision"], ev[c]["recall"], ev[c]["tp"] + ev[c]["fn"]] for c in classes},
            "keypoints_val": {k: report["keypoints"]["val2017"][k] for k in ("matched_persons", "oks_mean", "posture_rule_agreement_when_both_decided")},
            "disagreement": report["model_disagreement"]}


def _thresholds(lay, model="rtdetr"):
    import json as _j
    p = lay.path("reports") / "verification.json"
    if not p.exists():
        return {}
    th = _j.loads(p.read_text())["models"][model]["thresholds"]
    return {c: v["threshold"] for c, v in th.items() if v["threshold"] is not None}


@command("relations")
def cmd_relations(cfg, lay, args):
    """Person-table association, posture and table-occupancy candidates, derived twice: from source labels (+source
    keypoints) and from AI candidates (+ViTPose). Both are heuristic_candidate; their agreement is reported."""
    from collections import Counter
    from . import relations as R
    from .manifest import append_jsonl, read_jsonl
    thr = _thresholds(lay)
    pose = {r["sample_id"]: r for r in read_jsonl(lay.path("candidates") / "vitpose.jsonl")}
    pairs = _load_pairs(lay, "rtdetr")
    out = lay.path("candidates") / "relations.jsonl"
    out.unlink(missing_ok=True)
    stats, recs = Counter(), []
    for sid, (ref, cand) in pairs.items():
        w, h = ref["width"], ref["height"]
        sp = []
        for o in ref["objects"]:
            if o["class"] == "person" and not o["iscrowd"]:
                p = dict(id=o["id"], bbox=o["bbox"])
                if o.get("keypoints") and (o.get("num_keypoints") or 0) >= 5:
                    p["posture"], p["posture_rationale"] = R.posture(o["keypoints"])
                else:
                    p["posture"], p["posture_rationale"] = "unknown", "no/insufficient source keypoints"
                sp.append(p)
        st = [dict(id=o["id"], bbox=o["bbox"]) for o in ref["objects"] if o["class"] == "dining_table" and not o["iscrowd"]]
        srel = R.associate(sp, st)
        socc = R.occupancy(st, sp, srel, w, h, ref["coverage"]["person"])
        cp = []
        for i, o in enumerate(x for x in cand["objects"] if x["class"] == "person" and x["score"] >= thr.get("person", 0.5)):
            pid = f"{sid}#cand-person-{i}"
            best = max(pose.get(sid, {}).get("persons", []), key=lambda q: R.iou(q["bbox"], o["bbox"]), default=None)
            post = best["posture"] if best and R.iou(best["bbox"], o["bbox"]) > 0.9 else "unknown"
            cp.append({"id": pid, "bbox": o["bbox"], "score": o["score"], "posture": post})
        ct = [{"id": f"{sid}#cand-table-{i}", "bbox": o["bbox"], "score": o["score"]}
              for i, o in enumerate(x for x in cand["objects"] if x["class"] == "dining_table" and x["score"] >= thr.get("dining_table", 0.5))]
        crel = R.associate(cp, ct)
        cocc = R.occupancy(ct, cp, crel, w, h, "unknown")
        for o in socc:
            stats[f"source_derived:{o['observation']}"] += 1
        for o in cocc:
            stats[f"candidate_derived:{o['observation']}"] += 1
        stats["source_person_at_table"] += len(srel)
        stats["candidate_person_at_table"] += len(crel)
        for p in sp:
            stats[f"source_posture:{p['posture']}"] += 1
        # agreement: match candidate tables to source tables by IoU>=0.5 and compare observations
        for co in cocc:
            cb = next(t["bbox"] for t in ct if t["id"] == co["table"])
            best = max(st, key=lambda t: R.iou(t["bbox"], cb), default=None)
            if best is not None and R.iou(best["bbox"], cb) >= 0.5:
                so = next(o for o in socc if o["table"] == best["id"])
                stats["occupancy_pairs"] += 1
                stats["occupancy_agree"] += so["observation"] == co["observation"]
        recs.append({"sample_id": sid, "rule": R.RULE_VERSION, "thresholds": thr,
                     "from_source": {"persons": sp, "relations": srel, "occupancy": socc},
                     "from_candidates": {"persons": cp, "tables": ct, "relations": crel, "occupancy": cocc}})
    append_jsonl(out, recs)
    return {"samples": len(recs), **dict(sorted(stats.items()))}


@command("synthetic")
def cmd_synthetic(cfg, lay, args):
    """--splits images ops tracking (default all); --limit N = image/session count."""
    which = args.splits or ["images", "ops", "tracking", "tracking_v2"]
    out = {}
    if "images" in which:
        from . import synthetic_images
        out["images"] = synthetic_images.generate(lay.root, args.limit or cfg["synthetic"]["images"], cfg["synthetic"]["image_seed0"])
    if "ops" in which:
        from . import synthetic_ops
        out["ops"] = synthetic_ops.generate(lay.root, args.limit or cfg["synthetic"]["sessions"], args.seed or cfg["synthetic"]["ops_seed"])
    if "tracking" in which:
        from . import synthetic_video
        out["tracking"] = synthetic_video.generate(lay.root, cfg["synthetic"]["tracking_sequences"], cfg["synthetic"]["tracking_seed0"],
                                                   cfg["synthetic"]["tracking_frames"])
    if "ops_v2" in which:
        from . import synthetic_ops2
        out["ops_v2"] = synthetic_ops2.generate(lay.root, args.limit or cfg["synthetic"]["sessions_v2"], args.seed or cfg["synthetic"]["ops_v2_seed"])
    if "tracking_v2" in which:
        from . import synthetic_video2
        out["tracking_v2"] = synthetic_video2.generate(lay.root, cfg["synthetic"]["tracking_v2_sequences"], cfg["synthetic"]["tracking_v2_seed0"],
                                                       cfg["synthetic"]["tracking_v2_frames"])
    return out


@command("openimages")
def cmd_openimages(cfg, lay, args):
    """--splits images ingest normalize (default: ingest normalize). Each stage is checkpointed/idempotent; images resumes
    the download from the selection manifest. normalize also reports coverage sanity numbers."""
    from . import ontology, openimages as OI
    stages = args.splits or ["ingest", "normalize"]
    out = {}
    if "images" in stages:
        out["images"] = OI.acquire_images(cfg, lay, _budget(cfg, lay))
    obj_mids, missing = OI.mapping(lay, ontology.source_map(OI.SOURCE))
    if missing:
        raise KeyError(f"ontology names not in Open Images classes: {missing}")
    if "ingest" in stages:
        out["ingest"] = OI.ingest(lay)
    if "normalize" in stages:
        out["normalize"] = OI.normalize(lay, obj_mids, ontology.classes())
        out["coverage_sanity"] = OI.coverage_sanity(lay)
    return out


@command("scene2")
def cmd_scene2(cfg, lay, args):
    """Scene filtering v2 (SigLIP, checkpointed) then agreement with Open Images human scene labels."""
    import json as _j
    from . import licenses, scene2
    from .manifest import write_json
    model_id = cfg["annotate"]["scene_model"]
    reg = _j.loads((licenses.DOCS / "DATASET_LICENSE_REGISTRY.json").read_text())
    rev = next((m.get("revision") for m in reg["models"] if m["id"] == model_id), None)
    if not rev:
        raise PermissionError(f"scene2 refused: no pinned revision for {model_id} in the licence registry")
    out = {"run": scene2.run(lay, model_id=model_id, revision=rev), "evaluation": scene2.evaluate_against_openimages(lay)}
    write_json(lay.path("reports") / "scene_v2_evaluation.json", out["evaluation"])
    return out


@command("evalset")
def cmd_evalset(cfg, lay, args):
    """Build (once) or verify the locked Open Images test-split evaluation set."""
    from . import evalset
    return evalset.build_locked(lay)


@command("association")
def cmd_association(cfg, lay, args):
    """--splits image temporal (default temporal): spatial association studies on synthetic data (not field accuracy)."""
    from . import association
    from .manifest import write_json
    out = {}
    if "image" in (args.splits or []):
        out["image"] = association.image_study(lay.root, args.limit)
        write_json(lay.path("reports") / "association_image_study.json", out["image"])
    if "temporal" in (args.splits or ["temporal"]):
        out["temporal"] = association.temporal_study(lay.root)
        write_json(lay.path("reports") / "association_temporal_study.json", out["temporal"])
    return out


@command("benchmark")
def cmd_benchmark(cfg, lay, args):
    """--splits <model keys> (default all in [benchmark.models]); --limit N dev images. Then scores all run models."""
    import json as _j
    from . import benchmark, governance, licenses
    keys = args.splits or list(cfg["benchmark"]["models"])
    reg = _j.loads((licenses.DOCS / "DATASET_LICENSE_REGISTRY.json").read_text())
    probs = governance.model_licence_problems({cfg["benchmark"]["models"][k]["id"] for k in keys}, reg)
    if probs:
        raise PermissionError(f"benchmark refused (licence registry): {probs}")
    runs = {k: benchmark.run(cfg, lay, k, args.limit or cfg["benchmark"]["limit"], cfg["benchmark"]["threshold"]) for k in keys}
    classes = ["person", "dining_table", "chair", "bench", "sofa", "plate", "tray", "bowl", "cup", "glass", "bottle", "cutlery", "food_item"]
    sc = benchmark.score(lay, keys, classes)
    from .manifest import write_json
    write_json(lay.path("reports") / "annotation_benchmark.json", {"runs": runs, "scores": sc})
    return {"runs": runs}


@command("review-tiers")
def cmd_review_tiers(cfg, lay, args):
    """Annotate the review queue with P0-P3 tiers, review requirements and statistically sized audit samples."""
    from . import review2
    return review2.restructure(lay)


@command("review-app")
def cmd_review_app(cfg, lay, args):
    """Build the local review app bundle (data/reports/review_app/); --limit = max images."""
    from . import review2
    return review2.build_bundle(lay, max_samples=args.limit or 3000)


@command("review-serve")
def cmd_review_serve(cfg, lay, args):
    """Serve the review app on http://127.0.0.1:<--seed or 8765>/ (loopback only, read-only, Ctrl+C to stop)."""
    from . import review2
    port = args.seed or 8765
    srv = review2.serve(lay.root, port)
    print(f"review app: http://127.0.0.1:{port}/reports/review_app/  (local only; Ctrl+C to stop)", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    return {"served": True}


@command("discover")
def cmd_discover(cfg, lay, args):
    """Registry-driven discovery: lists every investigated source with its classification and acquisition status.
    New sources are added to docs/DATASET_SOURCE_REGISTRY.json after manual research; nothing is scraped."""
    from .licenses import source_registry
    reg = source_registry()
    return {"sources": len(reg), "by_classification": {c: sorted(k for k, v in reg.items() if v["classification"] == c)
            for c in sorted({v["classification"] for v in reg.values()})},
            "status": {k: v["acquisition_status"] for k, v in sorted(reg.items())}}


@command("verify-sources")
def cmd_verify_sources(cfg, lay, args):
    """Check every registry entry for required fields and that cited local licence evidence exists and matches."""
    import hashlib
    import re
    from .licenses import RELEASABLE_SOURCES, source_registry
    required = ["id", "url", "publisher", "media_license", "annotation_license", "commercial_training", "redistribution",
                "classification", "verification_evidence", "acquisition_status", "privacy"]
    problems, checked, warnings = [], {}, []
    for sid, src in source_registry().items():
        miss = [k for k in required if not src.get(k)]
        if miss:
            problems.append(f"{sid}: missing {miss}")
        for m in re.finditer(r"([\w./-]+\.htm[l]?) sha256 ([0-9a-f]{64})", src.get("verification_evidence", "")):
            # verbatim third-party pages are not redistributed in the public repository; they live in the checkout (internal
            # history) or in data/license-evidence (outside git). Re-fetch them from the cited URL to verify a public clone.
            name = Path(m.group(1)).name
            found = [p for p in (C.REPO / "registry" / "license-evidence" / name, lay.root / "license-evidence" / name) if p.exists()]
            if not found:
                checked[sid] = "not_in_checkout"
                warnings.append(f"{sid}: evidence {name} not present (re-fetch from the registry URL; expected sha256 {m.group(2)[:12]}…)")
                continue
            ok = hashlib.sha256(found[0].read_bytes()).hexdigest() == m.group(2)
            checked[sid] = ok
            if not ok:
                problems.append(f"{sid}: evidence {name} checksum mismatch")
        if src["classification"] in RELEASABLE_SOURCES and src["id"].startswith(("coco", "openimages")) and sid not in checked and sid != "openimages_v7":
            problems.append(f"{sid}: releasable source without local evidence file")
    if problems:
        raise RuntimeError(f"source verification failed: {problems}")
    return {"sources": len(source_registry()), "evidence_verified": checked, "problems": problems, "warnings": warnings}


@command("process")
def cmd_process(cfg, lay, args):
    """Media-quality summary of ingested images (decode, orientation, blur/exposure tags) — tags never discard samples."""
    from collections import Counter
    from .manifest import read_jsonl
    c = Counter()
    for s in read_jsonl(lay.path("processed") / "samples.jsonl"):
        c[f"status:{s['status']}"] += 1
        c.update(f"difficulty:{t}" for t in s.get("difficulty", []))
        c[f"format:{s.get('image', {}).get('format')}"] += 1
        c[f"exif_orientation:{s.get('image', {}).get('exif_orientation')}"] += 1
    return dict(sorted(c.items()))


@command("review")
def cmd_review(cfg, lay, args):
    from . import ontology, review
    if args.out:                                  # --out decisions.json: import a reviewer's file
        return review.import_decisions(lay, args.out, ontology.classes())
    q = review.build_queue(lay, _thresholds(lay))
    return {"queue": q, "html": review.render_html(lay), "cvat": review.export_cvat(lay)}


@command("balance")
def cmd_balance(cfg, lay, args):
    from . import coverage
    return coverage.report(lay)


def _split_inputs(lay):
    import json as _j
    from .manifest import read_jsonl
    real = [s for s in read_jsonl(lay.path("processed") / "samples.jsonl") if s["status"] == "ok"]
    syn = [dict(s, source=s.get("source", "synthetic_floor_v1")) for s in read_jsonl(lay.path("synthetic") / "images" / "samples.jsonl")]
    d = _j.loads((lay.path("manifests") / "duplicate_groups.json").read_text())
    excluded = {e["excluded"] for e in d["exact_duplicates"]}
    return real, syn, d, excluded


@command("split")
def cmd_split(cfg, lay, args):
    from . import split as S
    from .manifest import read_jsonl, write_json
    real, syn, d, excluded = _split_inputs(lay)
    sc = cfg["split"]
    ratios = {"train": sc["train"], "val": sc["val"], "test": sc["test"]}
    # pins: the latest release's assignments never move; Open Images official validation -> val (development), test -> test (locked pool)
    pins, prior, prior_release = {}, set(), None
    rels = sorted(p for p in lay.path("releases").glob("ssds-*") if (p / "split_manifest.jsonl").exists())
    if rels:
        prior_release = rels[-1].name
        for r in read_jsonl(rels[-1] / "split_manifest.jsonl"):
            pins[r["sample_id"]] = r["split"]
            prior.add(r["sample_id"])
    for s in real:
        if s.get("source") == "openimages_v7" and s["split_source"] in ("validation", "test") and s["sample_id"] not in pins:
            pins[s["sample_id"]] = "val" if s["split_source"] == "validation" else "test"
    conflicts: list = []
    split_of = S.assign([s for s in real if s["sample_id"] not in excluded], d["groups"], sc["seed"], ratios, pins, prior, conflicts)
    split_of.update(S.assign([s for s in syn if s["sample_id"] not in excluded], d["groups"], sc["seed"], ratios, pins, prior, conflicts))
    moved = sorted(sid for sid in prior if sid in split_of and split_of[sid] != pins[sid])
    missing_prior = sorted(sid for sid in prior if sid not in split_of)
    if moved or missing_prior:
        raise RuntimeError(f"prior-release split changed: moved={moved[:5]} missing={missing_prior[:5]}")
    leak = S.leakage(split_of, d["groups"], d["near_pairs"], real + syn)
    if not leak["ok"]:
        raise RuntimeError(f"leakage gate failed: {leak}")
    write_json(lay.path("manifests") / "split.json", {"split_of": split_of, "ratios": ratios, "seed": sc["seed"], "leakage": leak,
                                                       "pinned_to_release": prior_release, "pin_conflicts_excluded": conflicts})
    return {"summary": S.summary(split_of, [s for s in real + syn if s["sample_id"] in split_of]), "leakage": leak,
            "exact_duplicates_excluded": len(excluded), "pinned_to_release": prior_release, "prior_samples_kept": len(prior),
            "pin_conflicts_excluded": len(conflicts)}


@command("export")
def cmd_export(cfg, lay, args):
    import json as _j
    from . import export
    sp = _j.loads((lay.path("manifests") / "split.json").read_text())
    groups = _j.loads((lay.path("manifests") / "duplicate_groups.json").read_text())["groups"]
    ver = _j.loads((lay.path("reports") / "verification.json").read_text())
    version = (args.out.name if args.out else None) or cfg.get("release", {}).get("version", "ssds-0.1.0")
    if args.relationship:
        cfg.setdefault("release", {})["relationship"] = args.relationship
    return export.build(cfg, lay, version, sp["split_of"], groups, ver)


@command("audit")
def cmd_audit(cfg, lay, args):
    from . import audit
    version = (args.out.name if args.out else None) or cfg.get("release", {}).get("version", "ssds-0.1.0")
    r = audit.audit_release(lay.path("releases") / version)
    if not r["structurally_valid"]:
        raise RuntimeError(f"audit failed: {r['errors'][:10]}")
    return r


@command("release")
def cmd_release(cfg, lay, args):
    out = {"split": cmd_split(cfg, lay, args), "export": cmd_export(cfg, lay, args), "audit": cmd_audit(cfg, lay, args)}
    return out


@command("report")
def cmd_report(cfg, lay, args):
    from . import report
    return {"summary": report.build(cfg, lay), "previews": report.previews(lay)}


@command("run-all")
def cmd_run_all(cfg, lay, args):
    """Full resumable pipeline. Gates (sources, licence, leakage, audit) raise and stop the run; finished units are
    skipped on re-run via checkpoints. --dry-run lists the plan."""
    plan = ["verify-sources", "download", "ingest", "normalize", "synthetic", "semantic", "deduplicate", "annotate", "verify", "relations",
            "review", "balance", "release", "report"]
    if args.dry_run:
        return {"plan": plan}
    done = {}
    for step in plan:
        if step == "release" and (lay.path("releases") / cfg.get("release", {}).get("version", "ssds-0.1.0")).exists():
            done[step] = "skipped: release exists (immutable)"
            continue
        r = COMMANDS[step](cfg, lay, args)
        done[step] = "ok"
        append_jsonl(lay.path("reports") / "runs.jsonl", [{"command": f"run-all:{step}", "status": "ok", "at": now(), "result": r}])
    return done


def main(argv=None) -> int:
    """Model-cache environment is set before any command can import transformers (see annotate.cache_guard)."""
    p = argparse.ArgumentParser(prog="ssds", description=__doc__)
    p.add_argument("--config", type=Path)
    sub = p.add_subparsers(dest="cmd", required=True)
    for name in COMMANDS:
        sp = sub.add_parser(name)
        sp.add_argument("--dry-run", action="store_true")
        sp.add_argument("--splits", nargs="*")
        sp.add_argument("--max-images", type=int)
        sp.add_argument("--limit", type=int)
        sp.add_argument("--seed", type=int)
        sp.add_argument("--out", type=Path)
        sp.add_argument("--force", action="store_true")
        sp.add_argument("--relationship", help="release lineage note recorded in release_info.json (required when earlier releases exist)")
    args = p.parse_args(argv)
    cfg = C.load(args.config)
    lay = C.layout(cfg)
    from .annotate import _env
    _env(lay)
    lay.ensure()
    t0 = time.time()
    status = "ok"
    try:
        result = COMMANDS[args.cmd](cfg, lay, args)
    except Exception as e:
        status, result = "error", {"error": f"{type(e).__name__}: {e}"}
    rec = {"command": args.cmd, "status": status, "seconds": round(time.time() - t0, 2), "at": now(), "result": result}
    append_jsonl(lay.path("reports") / "runs.jsonl", [rec])
    print(json.dumps(rec, default=str))
    return 0 if status == "ok" else 1


if __name__ == "__main__":
    raise SystemExit(main())
