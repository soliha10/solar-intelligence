import os
import sys
from pathlib import Path

import pytest

os.environ.setdefault("NO_ALBUMENTATIONS_UPDATE", "1")
os.environ.setdefault("YOLO_OFFLINE", "1")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from dataset_generator.generate import generate  # noqa: E402

TINY = {"rgb": {"train": 12, "val": 6}, "thermal": {"train": 8, "val": 6}}


@pytest.fixture(scope="session")
def tiny_dataset(tmp_path_factory) -> Path:
    out = tmp_path_factory.mktemp("synthetic")
    generate(out, seed=123, counts=TINY)
    return out


@pytest.fixture(scope="session")
def tiny_models(tiny_dataset, tmp_path_factory) -> Path:
    """Models trained for 1 epoch at imgsz 64 — exercises the real training code path."""
    from training.train import train

    models = tmp_path_factory.mktemp("models")
    runs = tmp_path_factory.mktemp("runs")
    for modality in ("rgb", "thermal"):
        train(modality, epochs=1, imgsz=64, batch=4, device="cpu", data_dir=tiny_dataset,
              models_dir=models, runs_dir=runs, workers=0)
    return models
