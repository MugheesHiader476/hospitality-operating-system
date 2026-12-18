"""Release governance checks (added P8A.2 after the ssds-0.1.0 errata): every model used has a weight-licence record
with a pinned revision and is not rejected; the licence registry's COCO pools equal the code's pools; the dependency
lock pins every declared dependency at the declared version. Used by export (gate) and audit (re-check)."""
from __future__ import annotations
import json
import re
from pathlib import Path

from .licenses import COCO_POOLS, EXPECTED_COCO_IDS

REJECTED_MARKERS = ("REJECTED", "none declared")


def model_licence_problems(used_models: set[str], registry: dict) -> list[str]:
    entries = {m["id"]: m for m in registry.get("models", [])}
    out = []
    for mid in sorted(used_models):
        e = entries.get(mid)
        if e is None:
            out.append(f"model {mid!r} used but has no licence-registry entry")
            continue
        if str(e.get("status", "")).upper() == "REJECTED" or any(k in (e.get("use", "") + " " + e.get("license", "")) for k in REJECTED_MARKERS):
            out.append(f"model {mid!r} is rejected/unlicensed in the registry but was used")
        if not e.get("revision"):
            out.append(f"model {mid!r} has no pinned revision in the registry")
        if not e.get("license"):
            out.append(f"model {mid!r} has no licence")
    return out


def coco_pool_problems(registry: dict) -> list[str]:
    out = []
    table = registry.get("coco_image_licences", {})
    for i, name in EXPECTED_COCO_IDS.items():
        e = table.get(str(i))
        if e is None:
            out.append(f"COCO licence id {i} missing from registry")
        elif e.get("pool") != COCO_POOLS[name]:
            out.append(f"COCO licence id {i} ({name}): registry pool {e.get('pool')!r} != code pool {COCO_POOLS[name]!r}")
    return out


def _norm(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def declared_pins(pyproject_text: str) -> dict[str, str]:
    import tomllib
    d = tomllib.loads(pyproject_text)
    deps = list(d["project"].get("dependencies", []))
    for extra in d["project"].get("optional-dependencies", {}).values():
        deps += extra
    pins = {}
    for dep in deps:
        m = re.match(r"^\s*([A-Za-z0-9_.\-]+)\s*==\s*([^;\s]+)", dep)
        if m:
            pins[_norm(m.group(1))] = m.group(2)
        else:
            pins[_norm(re.split(r"[<>=!~;\[ ]", dep.strip())[0])] = "*unpinned*"
    return pins


def lock_problems(pyproject_text: str, lock_text: str) -> list[str]:
    locked = {}
    for line in lock_text.splitlines():
        m = re.match(r"^([A-Za-z0-9_.\-]+)==([^\s\\;]+)", line)
        if m:
            locked[_norm(m.group(1))] = m.group(2)
    out = []
    for name, ver in declared_pins(pyproject_text).items():
        if ver == "*unpinned*":
            out.append(f"dependency {name} is not pinned in pyproject")
        elif name not in locked:
            out.append(f"dependency {name}=={ver} missing from lock")
        elif locked[name] != ver and locked[name].split("+", 1)[0] != ver:   # PEP 440: ==X matches X+local
            out.append(f"dependency {name}: pyproject {ver} != lock {locked[name]}")
    if "--hash=sha256:" not in lock_text:
        out.append("lock has no hashes")
    return out


def used_models_in_release(rel: Path) -> set[str]:
    used = set()
    for p in sorted((rel / "candidates").glob("*.json")) if (rel / "candidates").exists() else []:
        d = json.loads(p.read_text())
        for c in d.get("candidates", []):
            used.add(c["model"])
        used.update(d.get("models", []))
    prov = rel / "provenance.json"
    if prov.exists():
        p = json.loads(prov.read_text())
        used.update(p.get("models_used", []))
        used.update(m["model"] for m in p.get("verification", {}).get("models", {}).values() if m.get("model"))
    return used


def release_problems(rel: Path) -> dict:
    reg = json.loads((rel / "license_registry.json").read_text())
    out = {"model_licences": model_licence_problems(used_models_in_release(rel), reg), "coco_pools": coco_pool_problems(reg)}
    lock, pyproj = rel / "requirements.lock", rel / "pyproject.toml"
    out["lock"] = lock_problems(pyproj.read_text(), lock.read_text()) if lock.exists() and pyproj.exists() else \
        ["requirements.lock / pyproject.toml not embedded in release"]
    return out
