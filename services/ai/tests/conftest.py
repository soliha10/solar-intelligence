import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

os.environ.setdefault("YOLO_OFFLINE", "1")
AI_ROOT = Path(__file__).resolve().parents[1]
REPO = AI_ROOT.parents[1]
sys.path.insert(0, str(AI_ROOT))

TINY = {"rgb-train": 10, "rgb-val": 6, "thermal-train": 8, "thermal-val": 6}
CHROME = os.environ.get("CHROME_PATH", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")


def render(out: Path, seed: int, counts: dict, port: int) -> None:
    cmd = ["node", "services/ai/dataset_generator/render_scene.mjs", "--seed", str(seed), "--out", str(out), "--port", str(port)]
    for k, v in counts.items():
        cmd += [f"--{k}", str(v)]
    subprocess.run(cmd, cwd=REPO, check=True, capture_output=True, timeout=300)


@pytest.fixture(scope="session")
def tiny_dataset(tmp_path_factory) -> Path:
    """A few samples rendered by the real three.js dataset renderer (needs node + Chrome)."""
    if not shutil.which("node") or not Path(CHROME).exists() or not (REPO / "node_modules/.bin/vite").exists():
        pytest.skip("dataset renderer needs node, npm install and Chrome")
    out = tmp_path_factory.mktemp("synthetic")
    render(out, 123, TINY, 5191)
    return out


@pytest.fixture(scope="session")
def tiny_models(tiny_dataset, tmp_path_factory) -> Path:
    """YOLO26n trained for 1 epoch at imgsz 64 from the architecture yaml (offline) - real training code path."""
    from training.train import train

    models = tmp_path_factory.mktemp("models")
    runs = tmp_path_factory.mktemp("runs")
    for modality in ("rgb", "thermal"):
        train(modality, epochs=1, imgsz=64, batch=4, device="cpu", data_dir=tiny_dataset,
              models_dir=models, runs_dir=runs, workers=0, val_each_epoch=False, from_scratch=True)
    return models
