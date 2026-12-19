"""Leakage-safe grouped splitting. The unit of assignment is the duplicate group (exact + perceptual), so near-
duplicates never straddle splits. val2017 halves are pinned: the calibration half (used to tune class thresholds)
goes to 'val', the evaluation half (never used for tuning) to 'test'. Everything else is assigned by a seeded hash
of the group id to approximate the configured ratios. Real and synthetic samples are split independently."""
from __future__ import annotations
import hashlib
from collections import Counter, defaultdict

from .verify import half


def _bucket(group: str, seed: int, ratios: dict) -> str:
    u = int.from_bytes(hashlib.sha256(f"{seed}|{group}".encode()).digest()[:8], "big") / 2 ** 64
    acc = 0.0
    for name in ("train", "val", "test"):
        acc += ratios[name]
        if u < acc:
            return name
    return "test"


def assign(samples: list[dict], groups: dict[str, str], seed: int, ratios: dict, pins: dict[str, str] | None = None,
           prior: set[str] | None = None, conflicts: list | None = None) -> dict[str, str]:
    """pins: sample_id -> split that must hold (prior-release assignments, official source splits such as Open Images
    validation/test). prior: sample ids whose pins come from an earlier release; they always keep their split. A group with
    more than one pinned split keeps only its prior-release members (new members are excluded and recorded in conflicts);
    a conflict among prior members themselves is a hard error (it would mean an earlier release leaked)."""
    pins, prior = pins or {}, prior or set()
    members = defaultdict(list)
    for s in samples:
        members[groups.get(s["sample_id"], s["sample_id"])].append(s)
    out = {}
    for g, ms in sorted(members.items()):
        pinned = set()
        for s in ms:
            sid = s["sample_id"]
            if sid in pins:
                pinned.add(pins[sid])
            elif ":val2017:" in sid:
                pinned.add("test" if half(groups.get(sid, sid)) == "evaluation" else "val")
        if len(pinned) > 1:
            old = {pins[s["sample_id"]] for s in ms if s["sample_id"] in prior}
            if len(old) > 1:
                raise RuntimeError(f"prior-release members of group {g} sit in different splits: {sorted(old)}")
            if not old:
                for s in ms:
                    if conflicts is not None:
                        conflicts.append({"sample_id": s["sample_id"], "group": g, "pinned": sorted(pinned), "reason": "conflicting split pins"})
                continue
            keep = old.pop()
            for s in ms:
                if s["sample_id"] in prior:
                    out[s["sample_id"]] = keep
                elif conflicts is not None:
                    conflicts.append({"sample_id": s["sample_id"], "group": g, "pinned": sorted(pinned), "kept_split": keep,
                                      "reason": "new member conflicts with the prior-release split of its duplicate group"})
            continue
        split = pinned.pop() if pinned else _bucket(g, seed, ratios)
        for s in ms:
            out[s["sample_id"]] = split
    return out


def leakage(split_of: dict[str, str], groups: dict[str, str], near_pairs: list[dict], samples: list[dict]) -> dict:
    """Independent re-check after assignment: groups, near-duplicate pairs and identical bytes must not cross splits."""
    by_group = defaultdict(set)
    for sid, sp in split_of.items():
        by_group[groups.get(sid, sid)].add(sp)
    crossing_groups = [g for g, sps in by_group.items() if len(sps) > 1]
    crossing_pairs = [p for p in near_pairs if p["a"] in split_of and p["b"] in split_of and split_of[p["a"]] != split_of[p["b"]]]
    by_sha = defaultdict(set)
    for s in samples:
        if s.get("sha256") and s["sample_id"] in split_of:
            by_sha[s["sha256"]].add(split_of[s["sample_id"]])
    crossing_bytes = [h for h, sps in by_sha.items() if len(sps) > 1]
    return {"groups_crossing_splits": len(crossing_groups), "near_duplicate_pairs_crossing": len(crossing_pairs),
            "identical_bytes_crossing": len(crossing_bytes), "ok": not (crossing_groups or crossing_pairs or crossing_bytes)}


def summary(split_of: dict[str, str], samples: list[dict]) -> dict:
    c = Counter()
    for s in samples:
        c[(s.get("origin", "real"), s.get("source"), split_of[s["sample_id"]])] += 1
    return {f"{o}/{src}/{sp}": n for (o, src, sp), n in sorted(c.items())}
