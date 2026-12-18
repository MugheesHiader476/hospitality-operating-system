from __future__ import annotations
import os
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from pathlib import Path

from .manifest import sha256_file
from .storage import Budget, BudgetExceeded

ALLOWED_SCHEMES = ("https://", "http://")
USER_AGENT = "securestore-dataset-pipeline/0.1 (research; contact: local operator)"


@dataclass
class Result:
    url: str
    path: Path
    ok: bool
    bytes: int = 0
    sha256: str = ""
    attempts: int = 0
    error: str = ""
    resumed: bool = False
    skipped: bool = False


def fetch(url: str, dest: Path, *, budget: Budget | None = None, expected_sha256: str = "", timeout: float = 30,
          retries: int = 3, max_bytes: int | None = None, opener=urllib.request.urlopen) -> Result:
    """Resumable single-file download into dest via dest.part, with Range resume, retry limit, timeout,
    byte cap, budget reservation and optional checksum pinning. An existing verified file is never re-downloaded."""
    if not url.startswith(ALLOWED_SCHEMES):
        return Result(url, dest, False, error="scheme refused")
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists():
        digest = sha256_file(dest)
        if not expected_sha256 or digest == expected_sha256:
            return Result(url, dest, True, dest.stat().st_size, digest, skipped=True)
        return Result(url, dest, False, dest.stat().st_size, digest, error="existing file checksum mismatch")
    part = dest.with_name(dest.name + ".part")
    attempts, resumed, last = 0, False, ""
    while attempts < retries:
        attempts += 1
        have = part.stat().st_size if part.exists() else 0
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, **({"Range": f"bytes={have}-"} if have else {})})
        try:
            with opener(req, timeout=timeout) as resp:
                status = getattr(resp, "status", 200)
                if have and status != 206:          # server ignored Range: start over
                    have = 0
                    part.unlink(missing_ok=True)
                resumed = resumed or (have > 0 and status == 206)
                length = resp.headers.get("Content-Length")
                remaining = int(length) if length is not None else 0
                if max_bytes is not None and have + remaining > max_bytes:
                    return Result(url, dest, False, have, attempts=attempts, error=f"exceeds max_bytes {max_bytes}")
                if budget is not None and remaining:
                    budget.reserve(remaining)
                with open(part, "ab") as out:
                    while chunk := resp.read(1 << 16):
                        if budget is not None and not remaining:
                            budget.reserve(len(chunk))   # unknown length: reserve as bytes arrive
                        out.write(chunk)
                        if max_bytes is not None and out.tell() > max_bytes:
                            raise ValueError("stream exceeded max_bytes")
            digest = sha256_file(part)
            if expected_sha256 and digest != expected_sha256:
                part.unlink(missing_ok=True)
                last = "checksum mismatch"
                continue
            os.replace(part, dest)
            return Result(url, dest, True, dest.stat().st_size, digest, attempts, resumed=resumed)
        except BudgetExceeded as e:
            return Result(url, dest, False, have, attempts=attempts, error=str(e))
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError, ValueError) as e:
            last = f"{type(e).__name__}: {e}"[:300]
            if isinstance(e, urllib.error.HTTPError) and e.code in (401, 403, 404, 410):
                break                                  # permanent: never retry access-controlled or absent resources
            time.sleep(min(2 ** attempts, 10) * 0.1)
    return Result(url, dest, False, part.stat().st_size if part.exists() else 0, attempts=attempts, error=last)


def fetch_many(jobs: list[tuple[str, Path]], *, concurrency: int = 4, **kw) -> list[Result]:
    """Bounded-concurrency downloads. Failures are returned, never raised, so one bad file never stops the batch."""
    out: list[Result] = []
    with ThreadPoolExecutor(max_workers=max(1, min(concurrency, 8))) as pool:
        futures = [pool.submit(fetch, url, dest, **kw) for url, dest in jobs]
        for f in as_completed(futures):
            out.append(f.result())
    return out
