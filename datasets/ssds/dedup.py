"""Exact and perceptual near-duplicate grouping across all sources. Duplicate groups are kept together at split time;
only exact duplicates (identical bytes) are excluded from counts, and every exclusion is recorded with its reason."""
from __future__ import annotations
from collections import defaultdict

from .media import hamming


class UnionFind:
    def __init__(self):
        self.parent: dict[str, str] = {}

    def find(self, x: str) -> str:
        self.parent.setdefault(x, x)
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: str, b: str) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.parent[max(ra, rb)] = min(ra, rb)   # deterministic representative


def group(samples: list[dict], *, phash_threshold: int = 6, dhash_threshold: int = 8, semantic_pairs: list[dict] | None = None,
          semantic_merge: float = 0.985) -> dict:
    """Return {'groups': {sample_id: group_id}, 'exact_duplicates': [...], 'near_pairs': [...]}.
    A near-duplicate pair needs BOTH hashes within threshold (reduces false merges of similar-but-distinct scenes).
    Up to 6000 hashed samples every pair is compared (exact). Above that, candidates come from 4x16-bit pHash band
    buckets, which is guaranteed complete only for pHash distance <= 3 (pigeonhole) and approximate above."""
    uf = UnionFind()
    by_sha: dict[str, list[str]] = defaultdict(list)
    for s in samples:
        uf.find(s["sample_id"])
        if s.get("sha256"):
            by_sha[s["sha256"]].append(s["sample_id"])
    exact = []
    for sha, ids in by_sha.items():
        ids = sorted(ids)
        for other in ids[1:]:
            uf.union(ids[0], other)
            exact.append({"kept": ids[0], "excluded": other, "reason": "exact_duplicate_sha256", "sha256": sha})
    hashed = [(s["sample_id"], int(s["image"]["phash"], 16), int(s["image"]["dhash"], 16)) for s in samples
              if s.get("image", {}).get("phash")]
    if len(hashed) <= 6000:
        candidates = ((i, j) for i in range(len(hashed)) for j in range(i + 1, len(hashed)))
    else:
        bands = defaultdict(list)
        for idx, (_, ph, _) in enumerate(hashed):
            for b in range(4):
                bands[(b, (ph >> (16 * b)) & 0xFFFF)].append(idx)
        candidates = {(i, j) for members in bands.values() for k, i in enumerate(members) for j in members[k + 1:]}
    near = []
    for i, j in candidates:
        a, b = hashed[i], hashed[j]
        dp, dd = hamming(a[1], b[1]), hamming(a[2], b[2])
        if dp <= phash_threshold and dd <= dhash_threshold:
            uf.union(a[0], b[0])
            near.append({"a": a[0], "b": b[0], "phash_distance": dp, "dhash_distance": dd})
    known = {s["sample_id"] for s in samples}
    semantic = [p for p in (semantic_pairs or []) if p["a"] in known and p["b"] in known]
    for p in semantic:
        if p["cosine"] >= semantic_merge:
            uf.union(p["a"], p["b"])
            near.append({"a": p["a"], "b": p["b"], "semantic_cosine": p["cosine"]})
    groups = {s["sample_id"]: uf.find(s["sample_id"]) for s in samples}
    return {"groups": groups, "exact_duplicates": exact, "near_pairs": sorted(near, key=lambda r: (r["a"], r["b"])),
            "semantic_pairs_reported": len(semantic), "semantic_merged": sum(1 for p in semantic if p["cosine"] >= semantic_merge)}
