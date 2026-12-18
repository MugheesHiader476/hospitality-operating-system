"""Regression tests for two P8A.2 findings: (1) releases hardlink source files, so in-place rewrites of a source would
mutate an immutable release; (2) pyarrow from_pylist drops keys that are absent from the first row."""
import os

import pyarrow.parquet as pq

from ssds.manifest import atomic_write, sha256_file, write_parquet


def test_atomic_write_preserves_hardlinked_release_copy(tmp_path):
    src = tmp_path / "src" / "events.parquet"
    write_parquet([{"t": 1, "type": "a"}], src)
    rel = tmp_path / "release" / "events.parquet"
    rel.parent.mkdir()
    os.link(src, rel)                                   # what export._link does
    before = sha256_file(rel)
    write_parquet([{"t": 2, "type": "b", "session": 7}], src)       # regenerate the source
    atomic_write(tmp_path / "src" / "notes.txt", "x")
    assert sha256_file(rel) == before                   # release bytes unchanged
    assert sha256_file(src) != before
    assert os.stat(rel).st_ino != os.stat(src).st_ino


def test_write_parquet_keeps_union_of_keys():
    import tempfile
    from pathlib import Path
    rows = [{"t": 0.0, "type": "held", "reservation": 1}, {"t": 1.0, "type": "opened", "session": 5},
            {"t": 2.0, "type": "served", "session": 5, "line": 9}]
    with tempfile.TemporaryDirectory() as d:
        cols = write_parquet(rows, Path(d) / "e.parquet")
        t = pq.read_table(Path(d) / "e.parquet").to_pylist()
    assert cols == ["t", "type", "reservation", "session", "line"]
    assert t[2]["line"] == 9 and t[1]["session"] == 5 and t[0]["session"] is None
