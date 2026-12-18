"""Human review infrastructure: prioritised queue, a local static HTML review tool (no server, no upload), decision
import with reviewer identity and append-only history, and a CVAT-importable COCO export of the queue.
Nothing in this module creates a decision: decisions only enter through import_decisions() from a reviewer file."""
from __future__ import annotations
import hashlib
import html
import json
import random
from collections import Counter, defaultdict
from pathlib import Path

from .config import Layout
from .manifest import append_jsonl, now, read_jsonl, sha256_file, write_json
from .verify import half, match

DECISIONS = {"accept", "reject", "uncertain", "correct"}
RARE = {"bench", "sofa", "glass", "kitchen_equipment", "bowl", "bottle"}


def _iid(*parts) -> str:
    return hashlib.sha256("|".join(map(str, parts)).encode()).hexdigest()[:16]


def build_queue(lay: Layout, thresholds: dict[str, float], audit_fraction: float = 0.05, seed: int = 8) -> dict:
    refs = {}
    for f in sorted(lay.path("normalized").glob("coco2017_*.jsonl")):
        refs.update({r["sample_id"]: r for r in read_jsonl(f)})
    cands = {r["sample_id"]: r for r in read_jsonl(lay.path("candidates") / "rtdetr.jsonl")}
    rel = {r["sample_id"]: r for r in read_jsonl(lay.path("candidates") / "relations.jsonl")}
    dis = json.loads((lay.path("reports") / "disagreements.json").read_text()) if (lay.path("reports") / "disagreements.json").exists() else {}
    groups = {}
    gp = lay.path("manifests") / "duplicate_groups.json"
    if gp.exists():
        groups = json.loads(gp.read_text())["groups"]
    rng = random.Random(seed)
    items = []

    def add(sid, kind, priority, reason, payload):
        items.append({"item_id": _iid(sid, kind, json.dumps(payload, sort_keys=True)), "sample_id": sid, "kind": kind,
                      "priority": priority, "reason": reason, "payload": payload, "status": "pending", "created_at": now()})

    for sid in sorted(cands):
        ref, cand = refs.get(sid), cands[sid]
        if ref is None:
            continue
        is_eval = ":val2017:" in sid and half(groups.get(sid, sid)) == "evaluation"
        if is_eval:
            add(sid, "evaluation_sample", 100, "val2017 evaluation half: candidate independent evaluation sample (full review)", {})
        for c in sorted({o["class"] for o in cand["objects"]}):
            t = thresholds.get(c, 0.5)
            cs = [o for o in cand["objects"] if o["class"] == c and o["score"] >= t]
            m, fps, fns = match(cs, [o for o in ref["objects"] if o["class"] == c])
            for o in fps:
                if o["score"] >= 0.8:
                    add(sid, "possible_missing_source_label", 80, f"high-confidence {c} candidate ({o['score']}) with no source label", {"candidate": o})
            for o, r, v in m:
                if rng.random() < audit_fraction:
                    add(sid, "random_audit", 40, "random audit of a candidate that agrees with the source label", {"candidate": o, "source": r["id"], "iou": round(v, 3)})
            for o in [x for x in cand["objects"] if x["class"] == c and abs(x["score"] - t) <= 0.1]:
                add(sid, "low_confidence", 50 + (20 if c in RARE else 0), f"{c} candidate near class threshold {t}", {"candidate": o})
        for d in dis.get(sid, []):
            add(sid, "model_disagreement", 70 + (10 if d["class"] in RARE else 0), f"{d['class']} reported only by {d['only_in']}", {"object": d})
        for occ in rel.get(sid, {}).get("from_candidates", {}).get("occupancy", []):
            add(sid, "table_occupancy", 90 if occ["observation"] in ("occupied", "empty") else 60,
                f"occupancy candidate '{occ['observation']}': {occ['rationale']}", {"occupancy": occ})
    uniq = {i["item_id"]: i for i in items}
    items = sorted(uniq.values(), key=lambda i: (-i["priority"], i["sample_id"], i["item_id"]))
    out = lay.path("review_pending") / "queue.jsonl"
    out.unlink(missing_ok=True)
    append_jsonl(out, items)
    return {"items": len(items), "by_kind": dict(Counter(i["kind"] for i in items)), "samples": len({i["sample_id"] for i in items})}


def _safe_url(u) -> str:
    """Only http(s) links from third-party source metadata reach the page (no javascript:/data: URLs)."""
    u = str(u or "")
    return u if u.lower().startswith(("https://", "http://")) else ""


def render_html(lay: Layout, per_page: int = 60, max_pages: int = 20) -> dict:
    """Static review pages under data/reports/review/. Images are referenced by relative path (never copied, never
    uploaded). Decisions are exported by the reviewer's browser as a JSON file for import_decisions()."""
    samples = {s["sample_id"]: s for s in read_jsonl(lay.path("processed") / "samples.jsonl")}
    refs = {}
    for f in sorted(lay.path("normalized").glob("coco2017_*.jsonl")):
        refs.update({r["sample_id"]: r for r in read_jsonl(f)})
    items = list(read_jsonl(lay.path("review_pending") / "queue.jsonl"))
    by_sample: dict[str, list] = {}
    for i in items:
        by_sample.setdefault(i["sample_id"], []).append(i)
    order = sorted(by_sample, key=lambda s: -max(i["priority"] for i in by_sample[s]))
    out = lay.path("reports") / "review"
    out.mkdir(parents=True, exist_ok=True)
    pages = []
    for p in range(min(max_pages, (len(order) + per_page - 1) // per_page)):
        chunk = order[p * per_page:(p + 1) * per_page]
        cards = []
        for sid in chunk:
            s, ref = samples[sid], refs.get(sid, {"objects": []})
            w, h = s["width"], s["height"]
            rel = Path("../..") / s["path"]
            svg = [f'<rect x="{o["bbox"][0]}" y="{o["bbox"][1]}" width="{o["bbox"][2]}" height="{o["bbox"][3]}" class="src"><title>source: {html.escape(o["class"])}</title></rect>' for o in ref["objects"]]
            rows = []
            for it in by_sample[sid]:
                o = it["payload"].get("candidate") or it["payload"].get("object")
                if o:
                    svg.append(f'<rect x="{o["bbox"][0]}" y="{o["bbox"][1]}" width="{o["bbox"][2]}" height="{o["bbox"][3]}" class="cand" data-item="{it["item_id"]}"><title>{html.escape(o["class"])} {o["score"]}</title></rect>')
                rows.append(f'<tr data-item="{it["item_id"]}"><td>{it["priority"]}</td><td>{html.escape(it["kind"])}</td><td>{html.escape(it["reason"])}</td>'
                            '<td><select class="d"><option value="">—</option><option>accept</option><option>reject</option><option>uncertain</option><option>correct</option></select>'
                            '<input class="cc" placeholder="corrected class" size="12"><input class="n" placeholder="note" size="18"></td></tr>')
            cards.append(f'<section><h2>{html.escape(sid)}</h2><div class="img"><img src="{html.escape(str(rel))}" alt="sample {html.escape(sid)}" width="{w}" height="{h}">'
                         f'<svg viewBox="0 0 {w} {h}" preserveAspectRatio="none">{"".join(svg)}</svg></div>'
                         f'<p class="lic">{html.escape(s.get("licence_name", ""))} · <a href="{html.escape(_safe_url(s.get("attribution", {}).get("flickr_url")))}" rel="noopener noreferrer">source</a></p>'
                         f'<table><thead><tr><th>prio</th><th>kind</th><th>reason</th><th>decision</th></tr></thead><tbody>{"".join(rows)}</tbody></table></section>')
        name = f"page{p + 1:03d}.html"
        (out / name).write_text(PAGE.replace("%TITLE%", f"Review page {p + 1}").replace("%BODY%", "".join(cards)).replace("%PAGE%", name), encoding="utf-8")
        pages.append(name)
    (out / "index.html").write_text(PAGE.replace("%TITLE%", "Review queue").replace("%PAGE%", "index").replace(
        "%BODY%", f"<p>{len(items)} queued items over {len(order)} samples. Local only: images include identifiable people; do not publish.</p><ul>"
        + "".join(f'<li><a href="{n}">{n}</a></li>' for n in pages) + "</ul>"), encoding="utf-8")
    return {"pages": len(pages), "samples_rendered": min(len(order), per_page * max_pages), "dir": str(out)}


PAGE = """<!doctype html><html lang="en"><meta charset="utf-8"><title>%TITLE%</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>body{font:14px system-ui;margin:1rem;max-width:1100px}section{border-top:1px solid #ccc;padding:.5rem 0}.img{position:relative;display:inline-block;max-width:100%}
.img img{max-width:100%;height:auto;display:block}.img svg{position:absolute;inset:0;width:100%;height:100%}rect{fill:none;stroke-width:2;vector-effect:non-scaling-stroke}
.src{stroke:#0a7}.cand{stroke:#d40;stroke-dasharray:4 3}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:2px 4px;text-align:left}
header{position:sticky;top:0;background:#fff;padding:.5rem 0;border-bottom:2px solid #333}.lic{color:#555}</style>
<header><strong>%TITLE%</strong> — green solid: source label · orange dashed: AI candidate.
<label>Reviewer id <input id="rev" required size="16"></label> <button id="exp">Export decisions JSON</button></header>
%BODY%
<script>
document.getElementById('exp')?.addEventListener('click',()=>{const r=document.getElementById('rev').value.trim();if(!r){alert('Enter reviewer id');return}
const d=[...document.querySelectorAll('tr[data-item]')].map(t=>({item_id:t.dataset.item,decision:t.querySelector('.d').value,corrected_class:t.querySelector('.cc').value||null,note:t.querySelector('.n').value||null})).filter(x=>x.decision);
const b=new Blob([JSON.stringify({reviewer:r,page:'%PAGE%',exported_at:new Date().toISOString(),decisions:d},null,1)],{type:'application/json'});
const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='decisions-%PAGE%-'+r+'.json';a.click()});
</script></html>"""


def import_decisions(lay: Layout, path: Path, ontology_classes: list[str]) -> dict:
    """Validate and append reviewer decisions. History is append-only (review_log.jsonl). Rejects files without a
    reviewer id, unknown items and invalid decisions (nothing partial). Consensus, H8A-REV-02 (see consensus()):
    a label becomes human_verified only when two distinct reviewers agree or a separate adjudicator decides."""
    doc = json.loads(path.read_text())
    reviewer = str(doc.get("reviewer", "")).strip()
    if not reviewer or len(reviewer) > 64:
        raise ValueError("reviewer id required (1-64 chars)")
    role = str(doc.get("role", "reviewer"))
    if role not in ("reviewer", "adjudicator"):
        raise ValueError(f"invalid role {role!r}")
    queue = {i["item_id"]: i for i in read_jsonl(lay.path("review_pending") / "queue.jsonl")}
    errors, ok = [], []
    for d in doc.get("decisions", []):
        if d.get("item_id") not in queue:
            errors.append(f"unknown item {d.get('item_id')}")
        elif d.get("decision") not in DECISIONS:
            errors.append(f"invalid decision {d.get('decision')!r}")
        elif d["decision"] == "correct" and d.get("corrected_class") not in ontology_classes:
            errors.append(f"corrected_class {d.get('corrected_class')!r} not in ontology")
        else:
            ok.append(d)
    log = lay.path("verified") / "review_log.jsonl"
    history = list(read_jsonl(log))
    if role == "adjudicator":
        reviewed_by = defaultdict(set)
        for r in history:
            if r.get("role", "reviewer") == "reviewer":
                reviewed_by[r["item_id"]].add(r["reviewer"])
        for d in ok:
            if reviewer in reviewed_by[d["item_id"]]:
                errors.append(f"adjudicator {reviewer!r} already reviewed {d['item_id']}")
    if errors:
        raise ValueError(f"{len(errors)} invalid decisions; nothing imported: {errors[:5]}")
    digest = sha256_file(path)
    if any(r.get("file_sha256") == digest for r in history):
        return {"imported": 0, "duplicate_file": True}
    append_jsonl(log, [{"item_id": d["item_id"], "sample_id": queue[d["item_id"]]["sample_id"], "kind": queue[d["item_id"]]["kind"],
                        "decision": d["decision"], "corrected_class": d.get("corrected_class"), "note": d.get("note"),
                        "reviewer": reviewer, "role": role, "review_type": "human", "file_sha256": digest, "imported_at": now()} for d in ok])
    states = consensus(list(read_jsonl(log)))
    labels = lay.path("verified") / "labels.jsonl"
    labels.unlink(missing_ok=True)
    append_jsonl(labels, [dict(queue[k], **v) for k, v in sorted(states.items()) if k in queue])
    return {"imported": len(ok), "reviewer": reviewer, "role": role, "items": len(states),
            "by_state": dict(Counter(v["provenance"] for v in states.values()))}


def consensus(log: list[dict]) -> dict:
    """Per item: each reviewer's latest decision counts once. An adjudicator (who did not review the item) decides;
    otherwise >=2 distinct reviewers agreeing (decision + corrected_class) -> human_verified; disagreement ->
    review_conflict (needs adjudication); a single reviewer -> single_reviewed (never ground truth)."""
    per = defaultdict(dict)
    adj = {}
    for r in log:
        if r.get("role", "reviewer") == "adjudicator":
            adj[r["item_id"]] = r
        else:
            per[r["item_id"]][r["reviewer"]] = r
    out = {}
    for item in set(per) | set(adj):
        revs = per.get(item, {})
        if item in adj:
            out[item] = {"provenance": "human_verified", "basis": "adjudicated", "review": adj[item], "reviewers": sorted(revs)}
            continue
        keys = {(r["decision"], r.get("corrected_class")) for r in revs.values()}
        if len(revs) >= 2 and len(keys) == 1:
            out[item] = {"provenance": "human_verified", "basis": "two_reviewer_agreement", "review": next(iter(revs.values())), "reviewers": sorted(revs)}
        elif len(revs) >= 2:
            out[item] = {"provenance": "review_conflict", "basis": "reviewers_disagree", "review": None, "reviewers": sorted(revs),
                         "decisions": {k: v["decision"] for k, v in revs.items()}}
        else:
            (rv, r), = revs.items()
            out[item] = {"provenance": "single_reviewed", "basis": "one_reviewer", "review": r, "reviewers": [rv]}
    return out


def export_cvat(lay: Layout, limit: int = 500) -> dict:
    """COCO 1.0 file for CVAT import: queued samples with AI candidates as annotations (attributes carry provenance)."""
    from . import ontology
    samples = {s["sample_id"]: s for s in read_jsonl(lay.path("processed") / "samples.jsonl")}
    cands = {r["sample_id"]: r for r in read_jsonl(lay.path("candidates") / "rtdetr.jsonl")}
    sids = []
    for i in read_jsonl(lay.path("review_pending") / "queue.jsonl"):
        if i["sample_id"] not in sids:
            sids.append(i["sample_id"])
    sids = sids[:limit]
    cats = [{"id": ontology.class_id(c), "name": c} for c in ontology.classes()]
    images, anns = [], []
    for n, sid in enumerate(sids, 1):
        s = samples[sid]
        images.append({"id": n, "file_name": Path(s["path"]).name, "width": s["width"], "height": s["height"]})
        for o in cands.get(sid, {}).get("objects", []):
            anns.append({"id": len(anns) + 1, "image_id": n, "category_id": ontology.class_id(o["class"]), "bbox": o["bbox"],
                         "area": o["bbox"][2] * o["bbox"][3], "iscrowd": 0, "segmentation": [],
                         "attributes": {"provenance": "ai_candidate", "score": o["score"], "sample_id": sid}})
    path = lay.path("review_pending") / "cvat_import_coco.json"
    write_json(path, {"info": {"description": "SecureStore review queue — AI candidates, NOT ground truth"}, "categories": cats, "images": images, "annotations": anns})
    return {"images": len(images), "annotations": len(anns), "path": str(path)}
