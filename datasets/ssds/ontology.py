from __future__ import annotations
import json
from functools import lru_cache

from .licenses import DOCS


@lru_cache(maxsize=1)
def load() -> dict:
    return json.loads((DOCS / "DATASET_ONTOLOGY.json").read_text())


def classes() -> list[str]:
    return [o["name"] for o in load()["physical_objects"]]


def class_id(name: str) -> int:
    for o in load()["physical_objects"]:
        if o["name"] == name:
            return o["id"]
    raise KeyError(name)


def source_map(source: str) -> dict[str, str]:
    return {k: v for k, v in load()["source_mappings"][source].items() if not k.startswith("_")}


def coverage(source: str) -> dict[str, str]:
    """Per canonical class: 'exhaustive' when the source annotates every instance, else 'unknown' (never negative)."""
    mapped = set(source_map(source).values()) if source in load()["source_mappings"] else set()
    if source.startswith("synthetic"):
        return {c: "exhaustive" for c in classes()}
    return {c: ("exhaustive" if c in mapped else "unknown") for c in classes()}
