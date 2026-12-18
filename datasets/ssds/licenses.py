"""Licence and source gate. Decisions are made from evidence in the downloaded files and the versioned registries,
never from configuration alone. Anything not positively allowed is excluded."""
from __future__ import annotations
import json
from pathlib import Path

from .config import REPO

DOCS = REPO.parent / "docs"

# Pools are keyed by the exact licence NAME COCO writes into instances_*.json ("licenses" table).
COCO_POOLS = {
    "Attribution License": "commercial_candidate",
    "No known copyright restrictions": "commercial_candidate",
    "United States Government Work": "commercial_candidate",
    "Attribution-ShareAlike License": "sharealike_restricted",   # share-alike: own pool until an owner decision
    "Attribution-NonCommercial-ShareAlike License": "excluded_noncommercial",
    "Attribution-NonCommercial License": "excluded_noncommercial",
    "Attribution-NonCommercial-NoDerivs License": "excluded_noncommercial",
    "Attribution-NoDerivs License": "excluded_noderivs",
}
EXPECTED_COCO_IDS = {1: "Attribution-NonCommercial-ShareAlike License", 2: "Attribution-NonCommercial License",
                     3: "Attribution-NonCommercial-NoDerivs License", 4: "Attribution License",
                     5: "Attribution-ShareAlike License", 6: "Attribution-NoDerivs License",
                     7: "No known copyright restrictions", 8: "United States Government Work"}
RELEASABLE_SOURCES = {"approved", "approved_with_restrictions"}
RELEASABLE_POOLS = {"commercial_candidate", "synthetic"}


class LicenceTableMismatch(RuntimeError):
    pass


def coco_pool_map(licenses: list[dict]) -> dict[int, str]:
    """Map COCO licence id -> pool, refusing to proceed if the table differs from the verified one."""
    got = {int(l["id"]): l["name"] for l in licenses}
    if got != EXPECTED_COCO_IDS:
        raise LicenceTableMismatch(f"COCO licence table differs from the verified table: {got}")
    out = {}
    for i, name in got.items():
        if name not in COCO_POOLS:
            raise LicenceTableMismatch(f"unknown licence name {name!r}")
        out[i] = COCO_POOLS[name]
    return out


def source_registry() -> dict[str, dict]:
    reg = json.loads((DOCS / "DATASET_SOURCE_REGISTRY.json").read_text())
    return {s["id"]: s for s in reg["sources"]}


def source_allowed(source_id: str, registry: dict | None = None) -> bool:
    s = (registry or source_registry()).get(source_id)
    return bool(s) and s["classification"] in RELEASABLE_SOURCES


def gate(sample: dict, registry: dict | None = None) -> tuple[bool, str]:
    """Release gate for one sample: source classification AND per-sample media pool must both allow it."""
    if not source_allowed(sample.get("source", ""), registry):
        return False, f"source {sample.get('source')!r} not approved for release"
    pool = sample.get("licence_pool")
    if pool not in RELEASABLE_POOLS:
        return False, f"licence pool {pool!r} not releasable"
    if not sample.get("attribution") and pool != "synthetic":
        return False, "missing attribution"
    return True, "ok"


def guard_acquisition(source_id: str, registry: dict | None = None) -> None:
    """Acquisition gate: never download from a source that is rejected, restricted or unclear."""
    if not source_allowed(source_id, registry):
        raise PermissionError(f"acquisition refused: source {source_id!r} is not approved")
