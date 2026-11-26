"""Train a YOLOv8n detector FROM SCRATCH on the synthetic dataset (no pretrained weights, offline).

    python -m training.train --modality rgb --epochs 40
    python -m training.train --modality thermal --epochs 25
"""

import argparse
import json
import shutil
import time
from datetime import UTC, datetime
from pathlib import Path

import yaml

from common.paths import DATA_DIR, MODELS_DIR, RUNS_DIR, dataset_yaml, model_dir
from common.yolo_env import YOLO, pick_device, set_cpu_threads

# Thermal colours encode simulated temperature → no HSV colour augmentation for thermal.
AUGMENT = {
    "rgb": {"hsv_h": 0.015, "hsv_s": 0.5, "hsv_v": 0.4, "fliplr": 0.5, "flipud": 0.0},
    "thermal": {"hsv_h": 0.0, "hsv_s": 0.0, "hsv_v": 0.0, "fliplr": 0.5, "flipud": 0.0},
}


def train(
    modality: str,
    epochs: int,
    imgsz: int = 416,
    batch: int = 16,
    device: str = "auto",
    data_dir: Path = DATA_DIR,
    models_dir: Path = MODELS_DIR,
    runs_dir: Path = RUNS_DIR,
    workers: int = 2,
    seed: int = 0,
    val_each_epoch: bool = False,
) -> dict:
    data_yaml = dataset_yaml(modality, data_dir)
    if not data_yaml.is_file():
        raise SystemExit(f"Dataset not found: {data_yaml}. Run `python -m dataset_generator.generate` first.")
    dev = pick_device(device)
    threads = set_cpu_threads()
    started = time.time()
    model = YOLO("yolov8n.yaml")  # architecture only — random init, nothing downloaded
    model.train(
        data=str(data_yaml),
        epochs=epochs,
        imgsz=imgsz,
        batch=batch,
        device=dev,
        workers=workers,
        cache=False,
        plots=False,
        pretrained=False,
        amp=False,
        project=str(runs_dir),
        name=modality,
        exist_ok=True,
        seed=seed,
        deterministic=True,
        verbose=False,
        patience=max(10, epochs // 3),
        # Short CPU schedules: brief warm-up, mosaic off for the final epoch.
        warmup_epochs=min(3.0, max(0.5, epochs / 10)),
        close_mosaic=max(1, min(10, epochs // 5)),
        # Per-epoch validation is optional (slow on CPU); evaluation/evaluate.py runs the real validation.
        val=val_each_epoch,
        **AUGMENT[modality],
    )
    duration = time.time() - started
    trainer = model.trainer
    best = Path(trainer.best) if Path(trainer.best).is_file() else Path(trainer.last)

    out = model_dir(modality, models_dir)
    out.mkdir(parents=True, exist_ok=True)
    shutil.copy2(best, out / "best.pt")
    names = yaml.safe_load(data_yaml.read_text())["names"]
    gen_cfg = data_dir / "generation_config.json"
    info = {
        "name": f"yolov8n-{modality}-synthetic",
        "modality": modality,
        "version": datetime.now(UTC).strftime("%Y%m%d.%H%M"),
        "architecture": "YOLOv8n (Ultralytics), trained from scratch",
        "classes": [names[k] for k in sorted(names)],
        "imgsz": imgsz,
        "epochs": epochs,
        "epochs_completed": int(getattr(trainer, "epoch", epochs - 1)) + 1,
        "batch": batch,
        "device": dev,
        "cpu_threads": threads,
        "weights": "best (by val fitness)" if val_each_epoch else "last epoch (no per-epoch validation)",
        "training_seconds": round(duration, 1),
        "trained_at": datetime.now(UTC).isoformat(),
        "dataset": {
            "path": f"data/synthetic/{modality}" if data_dir.resolve() == DATA_DIR.resolve() else str(data_yaml.parent),
            "generation": json.loads(gen_cfg.read_text()).get("stats", {}).get(modality) if gen_cfg.is_file() else None,
            "seed": json.loads(gen_cfg.read_text()).get("seed") if gen_cfg.is_file() else None,
        },
        "synthetic": True,
        "disclaimer": "Trained and evaluated on synthetic data only. Requires real-world validation before operational use.",
        "license": "Ultralytics YOLO is AGPL-3.0 licensed; weights trained with it inherit those terms.",
    }
    (out / "model.json").write_text(json.dumps(info, indent=2))
    return info


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--modality", choices=["rgb", "thermal"], required=True)
    p.add_argument("--epochs", type=int, default=40)
    p.add_argument("--imgsz", type=int, default=416)
    p.add_argument("--batch", type=int, default=16)
    p.add_argument("--device", default="auto")
    p.add_argument("--workers", type=int, default=2)
    p.add_argument("--val-each-epoch", action="store_true")
    a = p.parse_args()
    info = train(a.modality, a.epochs, a.imgsz, a.batch, a.device, workers=a.workers, val_each_epoch=a.val_each_epoch)
    print(json.dumps(info, indent=2))


if __name__ == "__main__":
    main()
