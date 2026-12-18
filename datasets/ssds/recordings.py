"""Import tooling for FUTURE authorised recordings (Phase 9 camera authorisation is required to create any).
A recording is imported only with a complete authorisation and retention record; files must match their checksums and
decode; sampled frames go to quarantine/review-pending, never straight into a release. Audio is never accepted."""
from __future__ import annotations
import json
import re
from datetime import date, datetime
from pathlib import Path

from .config import REPO, Layout
from .manifest import append_jsonl, now, sha256_file, write_json
from .media import inspect_video, sample_frames

SCHEMA = REPO / "schemas" / "recording_session.schema.json"


class RecordingRejected(ValueError):
    pass


def _check(obj, schema, path="$"):
    """Minimal validator for the subset of JSON Schema used by recording_session.schema.json (no extra dependency)."""
    errs = []
    t = schema.get("type")
    if "const" in schema and obj != schema["const"]:
        errs.append(f"{path}: must equal {schema['const']!r}")
    if "enum" in schema and obj not in schema["enum"]:
        errs.append(f"{path}: not in {schema['enum']}")
    if t == "object":
        if not isinstance(obj, dict):
            return [f"{path}: expected object"]
        for k in schema.get("required", []):
            if k not in obj:
                errs.append(f"{path}.{k}: required")
        props = schema.get("properties", {})
        if schema.get("additionalProperties") is False:
            errs += [f"{path}.{k}: not allowed" for k in obj if k not in props]
        for k, v in obj.items():
            if k in props:
                errs += _check(v, props[k], f"{path}.{k}")
    elif t == "array":
        if not isinstance(obj, list):
            return [f"{path}: expected array"]
        if len(obj) < schema.get("minItems", 0) or len(obj) > schema.get("maxItems", 1 << 30):
            errs.append(f"{path}: item count")
        errs += [e for i, v in enumerate(obj) for e in _check(v, schema["items"], f"{path}[{i}]")]
    elif t == "string":
        if not isinstance(obj, str):
            return [f"{path}: expected string"]
        if len(obj) < schema.get("minLength", 0) or len(obj) > schema.get("maxLength", 1 << 30):
            errs.append(f"{path}: length")
        if "pattern" in schema and not re.fullmatch(schema["pattern"], obj):
            errs.append(f"{path}: pattern")
        fmt = schema.get("format")
        try:
            if fmt == "date-time":
                datetime.fromisoformat(obj.replace("Z", "+00:00"))
            elif fmt == "date":
                date.fromisoformat(obj)
        except ValueError:
            errs.append(f"{path}: invalid {fmt}")
    elif t == "integer":
        if not isinstance(obj, int) or isinstance(obj, bool) or obj < schema.get("minimum", -(1 << 62)):
            errs.append(f"{path}: expected integer >= {schema.get('minimum')}")
    return errs


def validate_manifest(manifest: dict) -> list[str]:
    errs = _check(manifest, json.loads(SCHEMA.read_text()))
    if not errs and date.fromisoformat(manifest["retention"]["delete_after"]) <= date.today():
        errs.append("$.retention.delete_after: already passed; do not import expired recordings")
    return errs


def import_session(lay: Layout, manifest_path: Path) -> dict:
    manifest = json.loads(manifest_path.read_text())
    errs = validate_manifest(manifest)
    if errs:
        raise RecordingRejected(f"manifest rejected: {errs[:10]}")
    base = manifest_path.parent
    sid = f"rec:{manifest['tenant_id']}:{manifest['branch_id']}:{manifest['camera_id']}:{manifest['session_id']}"
    out = lay.path("quarantine") / "recordings" / sid.replace(":", "_")
    results = []
    for f in manifest["files"]:
        p = base / f["name"]
        if not p.exists():
            raise RecordingRejected(f"missing file {f['name']}")
        if sha256_file(p) != f["sha256"]:
            raise RecordingRejected(f"checksum mismatch {f['name']}")
        info = inspect_video(p)
        if not info.ok:
            raise RecordingRejected(f"undecodable video {f['name']}: {info.error}")
        frames = sample_frames(p, out / Path(f["name"]).stem)
        results.append({"file": f["name"], "frames_decoded": info.frames, "fps": info.fps, "duration_s": round(info.duration_s, 2),
                        "width": info.width, "height": info.height, "frames_sampled": len(frames), "decode_note": info.error})
    rec = {"recording_id": sid, "manifest": manifest, "imported_at": now(), "status": "review_pending", "files": results, "origin": "real_authorised"}
    write_json(out / "import.json", rec)
    append_jsonl(lay.path("manifests") / "recordings.jsonl", [{k: rec[k] for k in ("recording_id", "imported_at", "status")}])
    return {"recording_id": sid, "files": len(results), "frames_sampled": sum(r["frames_sampled"] for r in results)}
