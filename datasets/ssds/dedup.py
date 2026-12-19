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


def _near_pairs_exact(ph: list[int], dh: list[int], tp: int, td: int, block: int = 1024):
    """All (i<j) pairs with pHash distance <= tp AND dHash distance <= td, exact, O(n^2) popcounts in numpy blocks."""
    import numpy as np
    if len(ph) < 2:
        return []
    P = np.array(ph, dtype=np.uint64)
    D = np.array(dh, dtype=np.uint64)
    out = []
    for s0 in range(0, len(P), block):
        a = P[s0:s0 + block, None] ^ P[None, :]
        dp = np.bitwise_count(a)
        b = D[s0:s0 + block, None] ^ D[None, :]
        dd = np.bitwise_count(b)
        ii, jj = np.nonzero((dp <= tp) & (dd <= td))
        for i, j in zip(ii.tolist(), jj.tolist()):
            gi = s0 + i
            if j > gi:
                out.append((gi, j, int(dp[i, j]), int(dd[i, j])))
    return out


def group(samples: list[dict], *, phash_threshold: int = 6, dhash_threshold: int = 8, semantic_pairs: list[dict] | None = None,
          semantic_merge: float = 0.985) -> dict:
    """Return {'groups': {sample_id: group_id}, 'exact_duplicates': [...], 'near_pairs': [...]}.
    A near-duplicate pair needs BOTH hashes within threshold (reduces false merges of similar-but-distinct scenes).
    Every pair is compared exactly at any size (vectorised popcount). Before 19 Dec 2026, above 6000 samples candidates came
    from 4x16-bit pHash bands, complete only for pHash distance <= 3, so growing the pool could silently drop pairs."""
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
    near = []
    for i, j, dp, dd in _near_pairs_exact([h[1] for h in hashed], [h[2] for h in hashed], phash_threshold, dhash_threshold):
        a, b = hashed[i], hashed[j]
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
