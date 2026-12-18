from __future__ import annotations
import os
import shutil
import threading
from pathlib import Path


class BudgetExceeded(RuntimeError):
    pass


def used_bytes(root: Path) -> int:
    total = 0
    for dirpath, _, files in os.walk(root):
        for f in files:
            try:
                total += os.lstat(os.path.join(dirpath, f)).st_size
            except FileNotFoundError:
                pass
    return total


class Budget:
    """Explicit storage budget: total cap under root plus a minimum free-space reserve on the disk."""

    def __init__(self, root: Path, max_total: int, min_free: int):
        self.root, self.max_total, self.min_free = root, max_total, min_free
        self._used = used_bytes(root) if root.exists() else 0
        self._lock = threading.Lock()

    def reserve(self, nbytes: int) -> None:
        with self._lock:
            self._reserve(nbytes)

    def _reserve(self, nbytes: int) -> None:
        free = shutil.disk_usage(self.root if self.root.exists() else self.root.parent).free
        if self._used + nbytes > self.max_total:
            raise BudgetExceeded(f"total budget: {self._used + nbytes} > {self.max_total}")
        if free - nbytes < self.min_free:
            raise BudgetExceeded(f"free-space reserve: {free - nbytes} < {self.min_free}")
        self._used += nbytes

    @property
    def used(self) -> int:
        return self._used
