"""Fine-tune YOLO26n on the synthetic dataset rendered from the simulator scene.

    python -m training.train --modality rgb --epochs 10
    python -m training.train --modality thermal --epochs 10

10 epochs are far too few to train from scratch, so training starts from the free COCO-pretrained
``weights/yolo26n.pt`` (transfer learning; one download, AGPL-3.0). ``--from-scratch`` uses the
``yolo26n.yaml`` architecture with random weights instead.
"""

import argparse
import hashlib
import json
import shutil
import time
from datetime import UTC, datetime
from pathlib import Path

import yaml

from common.paths import AI_ROOT, DATA_DIR, MODELS_DIR, RUNS_DIR, dataset_yaml, model_dir
from common.yolo_env import YOLO, pick_device, set_cpu_threads

PRETRAINED = AI_ROOT / "weights" / "yolo26n.pt"
PRETRAINED_SHA256 = "9b09cc8bf347f0fc8a5f7657480587f25db09b34bf33b0652110fb03a8ad4fef"

# Thermal colours encode simulated temperature -> no HSV colour augmentation for thermal.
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
    val_each_epoch: bool = True,
    from_scratch: bool = False,
    resume: bool = False,
) -> dict:
    data_yaml = dataset_yaml(modality, data_dir)
    if not data_yaml.is_file():
        raise SystemExit(f"Dataset not found: {data_yaml}. Render it first: node services/ai/dataset_generator/render_scene.mjs (see README).")
    dev = pick_device(device)
    threads = set_cpu_threads()
    started = time.time()
    weights = PRETRAINED if not from_scratch else None
    if weights is not None:
        if not weights.is_file():
            raise SystemExit(f"Pretrained weights missing: {weights} (see services/ai/README.md)")
        if hashlib.sha256(weights.read_bytes()).hexdigest() != PRETRAINED_SHA256:
            raise SystemExit(f"Unexpected checksum for {weights}; re-download yolo26n.pt")
    last = runs_dir / modality / "weights" / "last.pt"
    if resume and last.is_file():
        # Continue an interrupted run with its own saved arguments (Ultralytics resume).
        model = YOLO(str(last))
        model.train(resume=True)
    else:
        model = YOLO(str(weights) if weights else "yolo26n.yaml")
        _fit(model, data_yaml, epochs, imgsz, batch, dev, workers, runs_dir, modality, seed, val_each_epoch, from_scratch)
    duration = time.time() - started
    return _write_card(model, modality, data_yaml, data_dir, models_dir, imgsz, epochs, batch, dev, threads, val_each_epoch, from_scratch, duration)


def _fit(model, data_yaml, epochs, imgsz, batch, dev, workers, runs_dir, modality, seed, val_each_epoch, from_scratch) -> None:
    model.train(
        data=str(data_yaml),
        epochs=epochs,
        imgsz=imgsz,
        batch=batch,
        device=dev,
        workers=workers,
        cache=False,
        plots=False,
        pretrained=not from_scratch,
        amp=False,
        project=str(runs_dir),
        name=modality,
        exist_ok=True,
        seed=seed,
        deterministic=dev == "cpu",  # MPS stalls with torch.use_deterministic_algorithms(True)
        verbose=False,
        patience=max(10, epochs // 3),
        # Short CPU schedules: brief warm-up, mosaic off for the final epoch.
        warmup_epochs=min(3.0, max(0.5, epochs / 10)),
        close_mosaic=max(1, min(10, epochs // 5)),
        # Per-epoch validation is optional (slow on CPU); evaluation/evaluate.py runs the real validation.
        val=val_each_epoch,
        **AUGMENT[modality],
    )


def _write_card(model, modality, data_yaml, data_dir, models_dir, imgsz, epochs, batch, dev, threads, val_each_epoch, from_scratch, duration) -> dict:
    trainer = model.trainer
    best = Path(trainer.best) if Path(trainer.best).is_file() else Path(trainer.last)

    out = model_dir(modality, models_dir)
    out.mkdir(parents=True, exist_ok=True)
    shutil.copy2(best, out / "best.pt")
    names = yaml.safe_load(data_yaml.read_text())["names"]
    gen_cfg = data_dir / "generation_config.json"
    info = {
        "name": f"yolo26n-{modality}-synthetic",
        "modality": modality,
        "version": datetime.now(UTC).strftime("%Y%m%d.%H%M"),
        "architecture": "YOLO26n (Ultralytics 8.4.211, NMS-free), " + ("trained from scratch" if from_scratch else "fine-tuned from COCO-pretrained yolo26n.pt"),
        "pretrained": None if from_scratch else {"file": "yolo26n.pt", "source": "https://github.com/ultralytics/assets/releases/download/v8.4.0/yolo26n.pt", "sha256": PRETRAINED_SHA256},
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
            "generation": json.loads(gen_cfg.read_text()).get("instances", {}).get(modality) if gen_cfg.is_file() else None,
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
    p.add_argument("--epochs", type=int, default=10)
    p.add_argument("--imgsz", type=int, default=416)
    p.add_argument("--batch", type=int, default=16)
    p.add_argument("--device", default="auto")
    p.add_argument("--workers", type=int, default=2)
    p.add_argument("--no-val", action="store_true", help="skip per-epoch validation (weights = last epoch)")
    p.add_argument("--from-scratch", action="store_true")
    p.add_argument("--resume", action="store_true", help="continue runs/<modality>/weights/last.pt if present")
    a = p.parse_args()
    info = train(a.modality, a.epochs, a.imgsz, a.batch, a.device, workers=a.workers, val_each_epoch=not a.no_val,
                 from_scratch=a.from_scratch, resume=a.resume)
    print(json.dumps(info, indent=2))


if __name__ == "__main__":
    main()
