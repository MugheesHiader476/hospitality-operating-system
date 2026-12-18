import io
import json
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from ssds.config import Layout


@pytest.fixture
def lay(tmp_path):
    l = Layout(tmp_path / "data")
    l.ensure()
    return l


def jpeg(path: Path, w=64, h=48, seed=0, color=None):
    rng = np.random.default_rng(seed)
    arr = rng.integers(0, 255, (h, w, 3), dtype=np.uint8) if color is None else np.full((h, w, 3), color, np.uint8)
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr).save(path, "JPEG", quality=95)
    return path


class FakeResp:
    def __init__(self, data: bytes, status=200, length=True):
        self.buf, self.status = io.BytesIO(data), status
        self.headers = {"Content-Length": str(len(data))} if length else {}

    def read(self, n=-1):
        return self.buf.read(n)

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False
