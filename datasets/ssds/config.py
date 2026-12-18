from __future__ import annotations
import tomllib
from dataclasses import dataclass
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]          # POS-System-/datasets
WORKSPACE = REPO.parents[1]                          # hoteldataset


@dataclass(frozen=True)
class Layout:
    root: Path

    @property
    def dirs(self) -> dict[str, Path]:
        r = self.root
        return {
            "raw": r / "raw", "staging": r / "staging", "processed": r / "processed",
            "normalized": r / "annotations" / "normalized", "candidates": r / "annotations" / "candidates",
            "review_pending": r / "annotations" / "review_pending", "verified": r / "annotations" / "verified",
            "synthetic": r / "synthetic", "quarantine": r / "quarantine", "evaluation": r / "evaluation",
            "releases": r / "releases", "reports": r / "reports", "manifests": r / "manifests",
            "models": r / "models", "checkpoints": r / "checkpoints",
        }

    def path(self, key: str) -> Path:
        return self.dirs[key]

    def ensure(self) -> None:
        for p in self.dirs.values():
            p.mkdir(parents=True, exist_ok=True)


def load(path: Path | None = None) -> dict:
    cfg = tomllib.loads((path or REPO / "config" / "default.toml").read_text())
    root = Path(cfg["paths"]["root"])
    cfg["paths"]["root"] = root if root.is_absolute() else (REPO / root).resolve()
    return cfg


def layout(cfg: dict) -> Layout:
    return Layout(Path(cfg["paths"]["root"]))
