import hashlib
import io
import stat
import threading
import urllib.error
import zipfile

import pytest

from ssds.archive import UnsafeArchive, safe_extract_zip
from ssds.download import fetch
from ssds.storage import Budget, BudgetExceeded
from conftest import FakeResp

DATA = bytes(range(256)) * 400
SHA = hashlib.sha256(DATA).hexdigest()


def opener_for(data, honour_range=True, fail_first=0, http_error=None):
    calls = {"n": 0, "ranges": []}

    def op(req, timeout):
        calls["n"] += 1
        rng = req.headers.get("Range")
        calls["ranges"].append(rng)
        if http_error:
            raise urllib.error.HTTPError(req.full_url, http_error, "x", {}, None)
        if calls["n"] <= fail_first:
            raise ConnectionError("reset")
        if rng and honour_range:
            start = int(rng.split("=")[1].rstrip("-"))
            return FakeResp(data[start:], status=206)
        return FakeResp(data)
    return op, calls


def test_download_and_checksum(tmp_path):
    op, _ = opener_for(DATA)
    r = fetch("https://x/a.bin", tmp_path / "a.bin", expected_sha256=SHA, opener=op)
    assert r.ok and r.sha256 == SHA and r.bytes == len(DATA)
    assert not (tmp_path / "a.bin.part").exists()


def test_resume_from_partial(tmp_path):
    (tmp_path / "a.bin.part").write_bytes(DATA[:1000])
    op, calls = opener_for(DATA)
    r = fetch("https://x/a.bin", tmp_path / "a.bin", expected_sha256=SHA, opener=op)
    assert r.ok and r.resumed and calls["ranges"][0] == "bytes=1000-"


def test_server_ignoring_range_restarts_cleanly(tmp_path):
    (tmp_path / "a.bin.part").write_bytes(b"garbage" * 10)
    op, _ = opener_for(DATA, honour_range=False)
    r = fetch("https://x/a.bin", tmp_path / "a.bin", expected_sha256=SHA, opener=op)
    assert r.ok and (tmp_path / "a.bin").read_bytes() == DATA


def test_retry_then_success_and_retry_limit(tmp_path):
    op, calls = opener_for(DATA, fail_first=2)
    assert fetch("https://x/a", tmp_path / "a", opener=op, retries=3).ok and calls["n"] == 3
    op, calls = opener_for(DATA, fail_first=10)
    r = fetch("https://x/b", tmp_path / "b", opener=op, retries=3)
    assert not r.ok and r.attempts == 3 and "reset" in r.error


def test_permanent_http_errors_are_not_retried(tmp_path):
    for code in (401, 403, 404):
        op, calls = opener_for(DATA, http_error=code)
        r = fetch("https://x/c", tmp_path / f"c{code}", opener=op, retries=3)
        assert not r.ok and calls["n"] == 1


def test_checksum_mismatch_never_publishes(tmp_path):
    op, _ = opener_for(DATA)
    r = fetch("https://x/a", tmp_path / "a", expected_sha256="0" * 64, opener=op, retries=2)
    assert not r.ok and not (tmp_path / "a").exists() and not (tmp_path / "a.part").exists()


def test_existing_verified_file_is_skipped(tmp_path):
    (tmp_path / "a").write_bytes(DATA)
    op, calls = opener_for(DATA)
    r = fetch("https://x/a", tmp_path / "a", expected_sha256=SHA, opener=op)
    assert r.ok and r.skipped and calls["n"] == 0


def test_scheme_and_size_limits(tmp_path):
    assert fetch("file:///etc/passwd", tmp_path / "p").error == "scheme refused"
    op, _ = opener_for(DATA)
    r = fetch("https://x/a", tmp_path / "a", max_bytes=100, opener=op)
    assert not r.ok and "max_bytes" in r.error


def test_budget_refuses_and_is_thread_safe(tmp_path):
    b = Budget(tmp_path, max_total=1000, min_free=0)
    op, _ = opener_for(DATA)
    r = fetch("https://x/a", tmp_path / "a", budget=b, opener=op)
    assert not r.ok and "budget" in r.error
    b2 = Budget(tmp_path, max_total=10_000, min_free=0)
    errs = []

    def worker():
        for _ in range(100):
            try:
                b2.reserve(10)
            except BudgetExceeded:
                errs.append(1)
    ts = [threading.Thread(target=worker) for _ in range(20)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert b2.used == 10_000 and len(errs) == 1000


def _zip(path, members, symlink=None, ratio_bomb=False):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in members.items():
            z.writestr(name, data)
        if symlink:
            info = zipfile.ZipInfo(symlink)
            info.external_attr = (stat.S_IFLNK | 0o777) << 16
            z.writestr(info, "/etc/passwd")
        if ratio_bomb:
            z.writestr("bomb.bin", b"\0" * 5_000_000)
    return path


@pytest.mark.parametrize("name", ["../evil.txt", "/abs.txt", "a/../../evil.txt", "C:/x.txt", "..\\evil.txt"])
def test_traversal_rejected(tmp_path, name):
    z = _zip(tmp_path / "t.zip", {name: b"x"})
    with pytest.raises(UnsafeArchive):
        safe_extract_zip(z, tmp_path / "out")
    assert not (tmp_path / "evil.txt").exists()


def test_symlink_bomb_and_corruption_rejected(tmp_path):
    with pytest.raises(UnsafeArchive):
        safe_extract_zip(_zip(tmp_path / "s.zip", {"ok.txt": b"1"}, symlink="link"), tmp_path / "o1")
    with pytest.raises(UnsafeArchive):
        safe_extract_zip(_zip(tmp_path / "b.zip", {}, ratio_bomb=True), tmp_path / "o2")
    good = _zip(tmp_path / "c.zip", {"data.txt": b"hello world" * 1000})
    raw = bytearray(good.read_bytes())
    i = raw.find(b"data.txt") + 40
    raw[i:i + 8] = b"\xff" * 8
    bad = tmp_path / "corrupt.zip"
    bad.write_bytes(bytes(raw))
    with pytest.raises((UnsafeArchive, zipfile.BadZipFile, Exception)):
        safe_extract_zip(bad, tmp_path / "o3")
    assert not (tmp_path / "o3" / "data.txt").exists()


def test_member_subset_extraction(tmp_path):
    z = _zip(tmp_path / "m.zip", {"annotations/a.json": b"{}", "annotations/b.json": b"[]"})
    out = safe_extract_zip(z, tmp_path / "o", members=["annotations/a.json"])
    assert [p.name for p in out] == ["a.json"] and not (tmp_path / "o" / "annotations" / "b.json").exists()
