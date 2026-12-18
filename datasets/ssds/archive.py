from __future__ import annotations
import stat
import zipfile
from pathlib import Path, PurePosixPath


class UnsafeArchive(ValueError):
    pass


def _safe_member(name: str) -> PurePosixPath:
    p = PurePosixPath(name.replace("\\", "/"))
    if not p.parts or p.is_absolute() or ".." in p.parts or ":" in p.parts[0] or "\0" in name:
        raise UnsafeArchive(f"unsafe path: {name!r}")
    return p


def safe_extract_zip(archive: Path, dest: Path, *, members: list[str] | None = None,
                     max_total: int = 4_000_000_000, max_ratio: float = 200.0) -> list[Path]:
    """Extract with traversal, absolute-path, symlink, zip-bomb (size and ratio) and CRC protection.
    A corrupted archive raises before anything is written."""
    out: list[Path] = []
    with zipfile.ZipFile(archive) as z:
        bad = z.testzip()
        if bad is not None:
            raise UnsafeArchive(f"corrupted member: {bad}")
        infos = [i for i in z.infolist() if members is None or i.filename in members]
        total = 0
        for i in infos:
            _safe_member(i.filename)
            mode = i.external_attr >> 16
            if stat.S_ISLNK(mode):
                raise UnsafeArchive(f"symlink member refused: {i.filename}")
            total += i.file_size
            if i.compress_size and i.file_size / max(i.compress_size, 1) > max_ratio:
                raise UnsafeArchive(f"compression ratio too high: {i.filename}")
        if total > max_total:
            raise UnsafeArchive(f"uncompressed size {total} exceeds {max_total}")
        root = dest.resolve()
        for i in infos:
            target = (dest / i.filename).resolve()
            if root not in target.parents and target != root:
                raise UnsafeArchive(f"escapes destination: {i.filename}")
            if i.is_dir():
                target.mkdir(parents=True, exist_ok=True)
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            with z.open(i) as src, open(target, "wb") as dst:
                while chunk := src.read(1 << 20):
                    dst.write(chunk)
            out.append(target)
    return out
