from __future__ import annotations
import hashlib
import json
import os
import time
from pathlib import Path
from typing import Iterable, Iterator


def sha256_file(path: Path, chunk: int = 1 << 20) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while b := f.read(chunk):
            h.update(b)
    return h.hexdigest()


def now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def append_jsonl(path: Path, records: Iterable[dict]) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    n = 0
    with open(path, "a", encoding="utf-8") as f:
        for r in records:
            f.write(json.dumps(r, sort_keys=True, ensure_ascii=False) + "\n")
            n += 1
        f.flush()
        os.fsync(f.fileno())
    return n


def read_jsonl(path: Path) -> Iterator[dict]:
    if not path.exists():
        return
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                yield json.loads(line)


def write_json(path: Path, obj) -> None:
    """Atomic JSON write (temp file + rename), so an interrupted job never leaves a half-written manifest."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, indent=2, sort_keys=True, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, path)


class Checkpoint:
    """Per-job completion markers so a failed or interrupted job resumes without redoing finished units."""

    def __init__(self, path: Path):
        self.path = path
        self.done = {r["key"] for r in read_jsonl(path)}

    def __contains__(self, key: str) -> bool:
        return key in self.done

    def mark(self, key: str, **extra) -> None:
        append_jsonl(self.path, [{"key": key, "at": now(), **extra}])
        self.done.add(key)
