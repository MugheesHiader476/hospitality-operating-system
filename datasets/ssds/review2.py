"""Review restructuring (P8A.2 §15) and the local review application (§16).

Tiers (stored on every queue item; meaning of review statuses is unchanged, see review.consensus):
  P0  locked evaluation samples and high-risk decisions (table occupancy / guest association, privacy flags):
      two independent reviews; disagreement -> adjudication by a third person. Only then human_verified.
  P1  likely source-label errors on core classes (possible missing source label; model disagreement on person,
      dining_table, chair): two independent reviews.
  P2  low-confidence candidates and disagreements on other classes: one review permitted for ordinary training
      data; the result is single_reviewed (never human_verified, never evaluation ground truth).
  P3  random audit of candidates that agree with source labels: one review; sized statistically (audit_sample_size).
Nothing here creates a decision. The app exports reviewer files that review.import_decisions() validates."""
from __future__ import annotations
import hashlib
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

from .config import Layout
from .manifest import atomic_write, now, read_jsonl

CORE = {"person", "dining_table", "chair"}
TIER_RULES = {"P0": {"required_reviews": 2, "adjudication": True, "may_train_single": False},
              "P1": {"required_reviews": 2, "adjudication": True, "may_train_single": False},
              "P2": {"required_reviews": 1, "adjudication": False, "may_train_single": True},
              "P3": {"required_reviews": 1, "adjudication": False, "may_train_single": True}}


def tier_of(item: dict) -> str:
    k = item["kind"]
    cls = (item["payload"].get("candidate") or item["payload"].get("object") or {}).get("class")
    if k in ("evaluation_sample", "table_occupancy", "privacy_review", "eval_locked"):
        return "P0"
    if k == "possible_missing_source_label" or (k == "model_disagreement" and cls in CORE) or k == "coverage_unknown_restaurant":
        return "P1"
    if k in ("low_confidence", "model_disagreement", "coverage_unknown"):
        return "P2"
    return "P3"


def audit_sample_size(population: int, max_error: float = 0.02, confidence: float = 0.95, margin: float | None = None) -> dict:
    """Two statistically justified sizes for a random audit of a population of agreeing labels:
    - zero-failure acceptance: smallest n such that observing 0 errors in n gives `confidence` that the error rate is
      below `max_error` (n = ln(1-c)/ln(1-p), with finite-population correction);
    - estimation: n to estimate an error rate near `max_error` within +-margin (normal approximation + FPC)."""
    z = {0.9: 1.645, 0.95: 1.96, 0.99: 2.576}[confidence]
    n0 = math.log(1 - confidence) / math.log(1 - max_error)
    fpc = lambda n: n / (1 + (n - 1) / population) if population else n
    margin = margin or max_error / 2
    ne = z * z * max_error * (1 - max_error) / (margin * margin)
    return {"population": population, "zero_failure_n": math.ceil(fpc(n0)), "estimation_n": math.ceil(fpc(ne)),
            "assumptions": f"simple random sample; confidence {confidence}; max tolerable error {max_error}; margin {margin}"}


def restructure(lay: Layout) -> dict:
    """Annotate every queue item with tier and review requirements (rewrites the derived queue atomically)."""
    qp = lay.path("review_pending") / "queue.jsonl"
    items = list(read_jsonl(qp))
    for i in items:
        t = tier_of(i)
        i["tier"] = t
        i.update(TIER_RULES[t])
    items.sort(key=lambda i: (i["tier"], -i["priority"], i["sample_id"], i["item_id"]))
    atomic_write(qp, "".join(json.dumps(i, sort_keys=True, ensure_ascii=False) + "\n" for i in items))
    by = Counter(i["tier"] for i in items)
    agree = sum(1 for i in items if i["kind"] == "random_audit")
    samples_by_tier = {t: len({i["sample_id"] for i in items if i["tier"] == t}) for t in TIER_RULES}
    # reviewer workload estimate (decisions, not time): P0/P1 twice
    decisions = sum(TIER_RULES[i["tier"]]["required_reviews"] for i in items)
    return {"items": len(items), "by_tier": dict(by), "samples_by_tier": samples_by_tier, "decisions_required": decisions,
            "audit_population_agreeing_matches": agree, "audit_size": audit_sample_size(max(agree, 1))}


def _shard(sample_id: str, n: int) -> int:
    return int(hashlib.sha256(sample_id.encode()).hexdigest()[:8], 16) % n


def build_bundle(lay: Layout, out_dir: Path | None = None, max_samples: int = 3000) -> dict:
    """JSON bundle for the review app: one record per image with all of its queue items (grouped by image),
    source labels and scene/licence context. Image paths are data-root relative; nothing is copied."""
    samples = {s["sample_id"]: s for s in read_jsonl(lay.path("processed") / "samples.jsonl")}
    refs = {}
    for f in sorted(lay.path("normalized").glob("*.jsonl")):
        if f.name.startswith("overlay_"):
            continue
        refs.update({r["sample_id"]: r for r in read_jsonl(f)})
    scene = {}
    for fn in ("siglip_scene.jsonl", "scene_v2.jsonl"):          # v2 (hierarchical) overrides v1 when present
        for r in read_jsonl(lay.path("candidates") / fn):
            scene[r["sample_id"]] = {"top": r.get("scene") or r.get("environment"),
                                     "score": r.get("scene_score") or max((r.get("environment_scores") or {0: None}).values(), default=None)}
    by_sample = defaultdict(list)
    for i in read_jsonl(lay.path("review_pending") / "queue.jsonl"):
        by_sample[i["sample_id"]].append(i)
    order = sorted(by_sample, key=lambda s: (min(i.get("tier", "P3") for i in by_sample[s]), -max(i["priority"] for i in by_sample[s]), s))[:max_samples]
    recs = []
    for sid in order:
        s = samples.get(sid)
        if not s:
            continue
        its = []
        for i in by_sample[sid]:
            o = i["payload"].get("candidate") or i["payload"].get("object") or {}
            occ = i["payload"].get("occupancy")
            its.append({"id": i["item_id"], "kind": i["kind"], "tier": i.get("tier", tier_of(i)), "priority": i["priority"], "reason": i["reason"],
                        "class": o.get("class") or (occ and "table_occupancy"), "score": o.get("score"), "bbox": o.get("bbox"),
                        "source": o.get("only_in") or ("rtdetr" if o else None), "required_reviews": i.get("required_reviews", TIER_RULES[tier_of(i)]["required_reviews"]),
                        "occupancy": occ and {"observation": occ.get("observation"), "table": occ.get("table"), "rationale": occ.get("rationale")}})
        sc = scene.get(sid, {})
        recs.append({"sample_id": sid, "path": s["path"], "w": s["width"], "h": s["height"], "source": s["source"],
                     "licence": s.get("licence_name"), "attribution_url": (s.get("attribution") or {}).get("flickr_url") or (s.get("attribution") or {}).get("landing_url"),
                     "scene": sc.get("top"), "scene_score": sc.get("score"),
                     "labels": [{"class": o["class"], "bbox": o["bbox"], "crowd": o.get("iscrowd", 0)} for o in refs.get(sid, {}).get("objects", [])],
                     "items": sorted(its, key=lambda x: (x["tier"], -x["priority"]))})
    out_dir = out_dir or (lay.path("reports") / "review_app")
    out_dir.mkdir(parents=True, exist_ok=True)
    atomic_write(out_dir / "bundle.json", json.dumps({"generated_at": now(), "samples": recs, "tier_rules": TIER_RULES,
                                                      "note": "AI candidates are NOT ground truth. Local use only: images may show identifiable people."}))
    atomic_write(out_dir / "index.html", APP_HTML)
    return {"samples": len(recs), "items": sum(len(r["items"]) for r in recs), "dir": str(out_dir)}


def serve(root: Path, port: int = 8765, allowed=("reports/review_app/", "raw/", "synthetic/")):
    """Local, read-only, loopback-only server for the review app. Serves GET for whitelisted data-root prefixes only;
    no directory listings, no uploads, no writes. Decisions leave the browser only as a downloaded file."""
    import http.server
    import mimetypes
    import urllib.parse
    root = Path(root).resolve()

    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            rel = urllib.parse.unquote(urllib.parse.urlparse(self.path).path).lstrip("/") or "reports/review_app/index.html"
            if rel.endswith("/"):
                rel += "index.html"
            p = (root / rel).resolve()
            try:
                canon = p.relative_to(root).as_posix()           # whitelist the RESOLVED path, never the raw request
            except ValueError:
                canon = None
            if canon is None or not any(canon.startswith(a) for a in allowed) or not p.is_file():
                self.send_error(404)
                return
            data = p.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", mimetypes.guess_type(p.name)[0] or "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            self.send_error(405)

        def log_message(self, *a):
            pass

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", port), H)
    return srv


APP_HTML = r"""<!doctype html><html lang="en"><head><meta charset="utf-8"><title>SecureStore dataset review</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{--b:#d0d4da;--fg:#1d232a;--mut:#5b6672;--src:#0a7a4a;--cand:#d0461a;--sel:#1f5fd1}
*{box-sizing:border-box}body{margin:0;font:14px/1.4 system-ui,sans-serif;color:var(--fg);display:grid;grid-template-columns:280px 1fr 360px;height:100vh}
aside,section{overflow:auto;padding:12px;border-right:1px solid var(--b)}h1{font-size:15px;margin:0 0 8px}h2{font-size:13px;margin:12px 0 4px;color:var(--mut);text-transform:uppercase;letter-spacing:.04em}
label{display:block;margin:4px 0}input,select,button{font:inherit}button{padding:4px 8px;border:1px solid var(--b);background:#f6f7f9;border-radius:4px;cursor:pointer}
button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid var(--sel);outline-offset:1px}
#stage{position:relative;display:inline-block;max-width:100%}#stage img{display:block;max-width:100%;height:auto}#stage svg{position:absolute;inset:0;width:100%;height:100%}
rect{fill:none;vector-effect:non-scaling-stroke;stroke-width:2}.src{stroke:var(--src)}.cand{stroke:var(--cand);stroke-dasharray:5 3}.cur{stroke:var(--sel);stroke-width:4}
.item{border:1px solid var(--b);border-radius:6px;padding:6px;margin:6px 0}.item.cur{border-color:var(--sel);box-shadow:0 0 0 2px #1f5fd133}
.tag{display:inline-block;padding:0 6px;border-radius:10px;background:#eef0f3;margin-right:4px;font-size:12px}.P0{background:#fde2e1}.P1{background:#fff0d6}
.dec{font-weight:600}.mut{color:var(--mut)}kbd{border:1px solid var(--b);border-radius:3px;padding:0 3px;font-size:12px}
#bar{height:6px;background:#eef0f3;border-radius:3px}#bar>div{height:100%;background:var(--sel);border-radius:3px;width:0}
.warn{background:#fff6db;border:1px solid #e8d48a;padding:6px;border-radius:4px}
</style></head><body>
<aside aria-label="Filters and session">
<h1>Dataset review</h1>
<p class="warn">AI candidates are suggestions, not ground truth. Local only; do not publish images.</p>
<label>Reviewer id <input id="rev" autocomplete="off" required></label>
<label>Role <select id="role"><option value="reviewer">reviewer</option><option value="adjudicator">adjudicator</option></select></label>
<label>Assignment: shard <input id="shard" type="number" min="0" value="0" style="width:4em"> of <input id="nshards" type="number" min="1" value="1" style="width:4em"></label>
<h2>Filters</h2>
<label>Tier <select id="ftier"><option value="">all</option><option>P0</option><option>P1</option><option>P2</option><option>P3</option></select></label>
<label>Kind <select id="fkind"><option value="">all</option></select></label>
<label>Class <select id="fclass"><option value="">all</option></select></label>
<label>Source <select id="fsrc"><option value="">all</option></select></label>
<label>Scene <select id="fscene"><option value="">all</option></select></label>
<label>Min confidence <input id="fconf" type="number" step="0.05" min="0" max="1" value="0" style="width:5em"></label>
<label><input id="fdis" type="checkbox"> disagreements only</label>
<label><input id="fopen" type="checkbox" checked> undecided only</label>
<h2>Overlays</h2>
<label><input id="osrc" type="checkbox" checked> source labels <kbd>L</kbd></label>
<label><input id="ocand" type="checkbox" checked> candidates <kbd>O</kbd></label>
<h2>Progress</h2><div id="bar"><div></div></div><p id="prog" class="mut"></p>
<h2>Export / adjudication</h2>
<button id="export">Export decisions</button>
<label>Load reviewer files for adjudication <input id="adjfiles" type="file" accept="application/json" multiple></label>
<p id="adjinfo" class="mut"></p>
<h2>Keys</h2><p class="mut"><kbd>A</kbd> accept <kbd>R</kbd> reject <kbd>C</kbd> correct <kbd>U</kbd> unknown <kbd>S</kbd> skip <kbd>Z</kbd> undo
<kbd>J</kbd>/<kbd>K</kbd> next/prev item <kbd>N</kbd>/<kbd>P</kbd> next/prev image</p>
</aside>
<section aria-label="Image"><p id="title" class="mut"></p><div id="stage"><img id="img" alt=""><svg id="svg" aria-hidden="true"></svg></div><p id="lic" class="mut"></p></section>
<section aria-label="Items" style="border-right:0"><div id="items"></div><h2>History (this browser)</h2><ol id="hist" class="mut" reversed></ol></section>
<script>
'use strict'
const $=id=>document.getElementById(id), KEY='ssds-review-v2'
let B=null, view=[], si=0, ii=0
const st=JSON.parse(localStorage.getItem(KEY)||'{"decisions":{},"log":[]}')
let adj={}               // item_id -> {reviewer: decision}
const save=()=>localStorage.setItem(KEY,JSON.stringify(st))
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const h32=s=>{let h=0x811c9dc5;for(const c of s){h^=c.charCodeAt(0);h=Math.imul(h,16777619)>>>0}return h}
async function load(){B=await (await fetch('bundle.json',{cache:'no-store'})).json()
 const opts=(id,vals)=>{const s=$(id);[...new Set(vals.filter(Boolean))].sort().forEach(v=>{const o=document.createElement('option');o.textContent=v;s.append(o)})}
 const all=B.samples.flatMap(s=>s.items)
 opts('fkind',all.map(i=>i.kind));opts('fclass',all.map(i=>i.class));opts('fsrc',all.map(i=>i.source));opts('fscene',B.samples.map(s=>s.scene))
 for(const id of ['ftier','fkind','fclass','fsrc','fscene','fconf','fdis','fopen','shard','nshards'])$(id).addEventListener('change',refilter)
 for(const id of ['osrc','ocand'])$(id).addEventListener('change',draw)
 refilter()}
function itemOk(i){const f=v=>$(v).value
 return (!f('ftier')||i.tier===f('ftier'))&&(!f('fkind')||i.kind===f('fkind'))&&(!f('fclass')||i.class===f('fclass'))&&(!f('fsrc')||i.source===f('fsrc'))
  &&((i.score??1)>=+f('fconf'))&&(!$('fdis').checked||(Object.keys(adj).length?!!adj[i.id]:i.kind==='model_disagreement'))&&(!$('fopen').checked||!st.decisions[i.id])}
function refilter(){const n=Math.max(1,+$('nshards').value||1),k=+$('shard').value||0
 view=B.samples.filter(s=>{const sh=h32(s.sample_id)%n
   // P0/P1 need two independent reviews: each such image is assigned to two shards
   const two=s.items.some(i=>i.required_reviews>1); return (sh===k||(two&&n>1&&(sh+1)%n===k))&&(!$('fscene').value||s.scene===$('fscene').value)})
  .map(s=>({...s,vis:s.items.filter(itemOk)})).filter(s=>s.vis.length)
 si=0;ii=0;draw()}
function cur(){return view[si]}
function draw(){const s=cur(), total=B.samples.reduce((a,x)=>a+x.items.length,0), done=Object.keys(st.decisions).length
 $('bar').firstElementChild.style.width=(100*done/Math.max(total,1))+'%';$('prog').textContent=`${done} of ${total} items decided here · ${view.length} images in view`
 if(!s){$('title').textContent='No items match the filters.';$('img').removeAttribute('src');$('svg').innerHTML='';$('items').innerHTML='';hist();return}
 $('title').textContent=`${si+1}/${view.length} · ${s.sample_id} · scene: ${s.scene||'unknown (not verified)'}`
 $('img').src='/'+s.path;$('img').alt='sample '+s.sample_id;$('svg').setAttribute('viewBox',`0 0 ${s.w} ${s.h}`);$('svg').setAttribute('preserveAspectRatio','none')
 $('lic').innerHTML=`${esc(s.source)} · ${esc(s.licence)}`+(/^https?:\/\//.test(s.attribution_url||'')?` · <a href="${esc(s.attribution_url)}" rel="noopener noreferrer" target="_blank">attribution</a>`:'')
 let g=''
 if($('osrc').checked)for(const l of s.labels)g+=`<rect class="src" x="${l.bbox[0]}" y="${l.bbox[1]}" width="${l.bbox[2]}" height="${l.bbox[3]}"><title>source: ${esc(l.class)}</title></rect>`
 if($('ocand').checked)s.vis.forEach((i,k)=>{if(i.bbox)g+=`<rect class="cand${k===ii?' cur':''}" x="${i.bbox[0]}" y="${i.bbox[1]}" width="${i.bbox[2]}" height="${i.bbox[3]}"><title>${esc(i.class)} ${i.score??''}</title></rect>`})
 $('svg').innerHTML=g
 $('items').innerHTML=s.vis.map((i,k)=>{const d=st.decisions[i.id], a=adj[i.id]
  return `<div class="item${k===ii?' cur':''}" data-k="${k}"><span class="tag ${i.tier}">${i.tier}</span><span class="tag">${esc(i.kind)}</span>${i.required_reviews>1?'<span class="tag">2 reviews</span>':''}
  <div><b>${esc(i.class)}</b> ${i.score!=null?'score '+i.score:''} ${i.source?'· '+esc(i.source):''}</div><div class="mut">${esc(i.reason)}</div>
  ${a?'<div>reviewers: '+Object.entries(a).map(([r,v])=>esc(r)+'='+esc(v.decision)+(v.corrected_class?'→'+esc(v.corrected_class):'')).join(', ')+'</div>':''}
  <div class="dec">${d?esc(d.decision)+(d.corrected_class?' → '+esc(d.corrected_class):''):''}</div></div>`}).join('')
 document.querySelectorAll('.item').forEach(e=>e.addEventListener('click',()=>{ii=+e.dataset.k;draw()}))
 hist()}
function hist(){$('hist').innerHTML=st.log.slice(-15).reverse().map(l=>`<li>${esc(l.at.slice(11,19))} ${esc(l.decision)} ${esc(l.item_id.slice(0,8))}</li>`).join('')}
function decide(dec){const s=cur();if(!s)return;const i=s.vis[ii];if(!i)return
 if(!$('rev').value.trim()){alert('Enter a reviewer id first.');$('rev').focus();return}
 let cc=null;if(dec==='correct'){cc=prompt('Corrected class (ontology name):',i.class||'');if(!cc)return}
 const prev=st.decisions[i.id]||null
 if(dec==='skip'){move(1);return}
 st.decisions[i.id]={decision:dec,corrected_class:cc,at:new Date().toISOString()}
 st.log.push({item_id:i.id,decision:dec,prev,at:new Date().toISOString()});save();move(1)}
function undo(){const l=st.log.pop();if(!l)return;if(l.prev)st.decisions[l.item_id]=l.prev;else delete st.decisions[l.item_id];save();draw()}
function move(d){const s=cur();if(!s)return;ii+=d;if(ii>=s.vis.length){ii=0;si=Math.min(si+1,view.length-1)}else if(ii<0){si=Math.max(0,si-1);ii=0};draw()}
function img(d){si=Math.max(0,Math.min(view.length-1,si+d));ii=0;draw()}
document.addEventListener('keydown',e=>{if(e.target.matches('input,select,textarea'))return
 const k=e.key.toLowerCase(),m={a:'accept',r:'reject',c:'correct',u:'uncertain',s:'skip'}
 if(m[k]){e.preventDefault();decide(m[k])}else if(k==='z'){undo()}else if(k==='j'){move(1)}else if(k==='k'){move(-1)}else if(k==='n'){img(1)}else if(k==='p'){img(-1)}
 else if(k==='l'){$('osrc').checked=!$('osrc').checked;draw()}else if(k==='o'){$('ocand').checked=!$('ocand').checked;draw()}})
$('export').addEventListener('click',()=>{const r=$('rev').value.trim();if(!r){alert('Enter a reviewer id');return}
 const role=$('role').value
 if(role==='adjudicator'){const conflict=Object.keys(st.decisions).filter(id=>adj[id]&&Object.keys(adj[id]).includes(r));if(conflict.length){alert('An adjudicator cannot adjudicate items they reviewed ('+conflict.length+').');return}}
 const decisions=Object.entries(st.decisions).filter(([,d])=>d.decision!=='skip').map(([item_id,d])=>({item_id,decision:d.decision,corrected_class:d.corrected_class,note:null}))
 const blob=new Blob([JSON.stringify({reviewer:r,role,exported_at:new Date().toISOString(),tool:'ssds review app v2',decisions},null,1)],{type:'application/json'})
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`decisions-${role}-${r.replace(/[^\w.-]/g,'_')}.json`;a.click()})
$('adjfiles').addEventListener('change',async e=>{adj={};let n=0
 for(const f of e.target.files){const d=JSON.parse(await f.text());if(d.role==='adjudicator')continue
  for(const x of d.decisions||[]){(adj[x.item_id]??={})[d.reviewer]=x;n++}}
 const conf=Object.values(adj).filter(v=>new Set(Object.values(v).map(x=>x.decision+'|'+(x.corrected_class||''))).size>1).length
 for(const id of Object.keys(adj)){const v=Object.values(adj[id]);if(new Set(v.map(x=>x.decision+'|'+(x.corrected_class||''))).size<2)delete adj[id]}
 $('adjinfo').textContent=`${n} decisions loaded; ${conf} items in conflict (shown with "disagreements only").`;$('fdis').checked=true;$('role').value='adjudicator';refilter()})
load()
</script></body></html>"""
