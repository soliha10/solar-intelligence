"""Evaluate a trained model on the synthetic validation split and write metrics.json.

    python -m evaluation.evaluate --modality rgb

All numbers come from Ultralytics' validator (precision, recall, mAP) and from Ultralytics'
ConfusionMatrix fed with the model's real predictions on the same split. Nothing is estimated.
"""

import argparse
import json
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import torch
import yaml

from common.paths import DATA_DIR, MODELS_DIR, dataset_yaml, model_dir
from common.yolo_env import YOLO, pick_device, set_cpu_threads

CONF = 0.25
IOU = 0.45


def _read_labels(label_path: Path, w: int, h: int) -> tuple[torch.Tensor, torch.Tensor]:
    rows = [ln.split() for ln in label_path.read_text().splitlines() if ln.strip()] if label_path.is_file() else []
    if not rows:
        return torch.zeros((0, 4)), torch.zeros((0,))
    a = np.array(rows, dtype=np.float32)
    cls = torch.from_numpy(a[:, 0])
    cx, cy, bw, bh = a[:, 1] * w, a[:, 2] * h, a[:, 3] * w, a[:, 4] * h
    boxes = np.stack([cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2], axis=1)
    return torch.from_numpy(boxes), cls


def confusion_matrix(model, data_root: Path, names: list[str], imgsz: int, device: str) -> dict:
    from ultralytics.utils.metrics import ConfusionMatrix

    cm = ConfusionMatrix(nc=len(names), conf=CONF, iou_thres=IOU)
    images = sorted((data_root / "images" / "val").glob("*.jpg"))
    for i in range(0, len(images), 16):
        batch = images[i : i + 16]
        results = model.predict([str(p) for p in batch], imgsz=imgsz, conf=0.001, iou=0.7, device=device, verbose=False)
        for path, res in zip(batch, results, strict=True):
            h, w = res.orig_shape
            gt_boxes, gt_cls = _read_labels(data_root / "labels" / "val" / f"{path.stem}.txt", w, h)
            b = res.boxes
            det = torch.cat([b.xyxy.cpu(), b.conf.cpu()[:, None], b.cls.cpu()[:, None]], dim=1) if len(b) else torch.zeros((0, 6))
            cm.process_batch(det, gt_boxes, gt_cls)
    # Ultralytics layout: rows = predicted class, columns = true class; last index = background.
    return {
        "labels": [*names, "background"],
        "matrix": cm.matrix.astype(int).tolist(),
        "axes": "rows=predicted, columns=true",
        "conf_threshold": CONF,
        "iou_threshold": IOU,
    }


def evaluate(modality: str, data_dir: Path = DATA_DIR, models_dir: Path = MODELS_DIR, device: str = "auto", batch: int = 16) -> dict:
    mdir = model_dir(modality, models_dir)
    weights = mdir / "best.pt"
    if not weights.is_file():
        raise SystemExit(f"No weights at {weights}. Train first.")
    info = json.loads((mdir / "model.json").read_text()) if (mdir / "model.json").is_file() else {}
    imgsz = int(info.get("imgsz", 416))
    data_yaml = dataset_yaml(modality, data_dir)
    names_map = yaml.safe_load(data_yaml.read_text())["names"]
    names = [names_map[k] for k in sorted(names_map)]
    dev = pick_device(device)
    set_cpu_threads()

    model = YOLO(str(weights))
    m = model.val(data=str(data_yaml), split="val", imgsz=imgsz, batch=batch, device=dev, plots=False,
                  workers=2, verbose=False, conf=0.001, iou=0.7)
    box = m.box
    per_class = []
    for j, cls_idx in enumerate(box.ap_class_index):
        per_class.append({
            "class_name": names[int(cls_idx)],
            "precision": float(box.p[j]),
            "recall": float(box.r[j]),
            "map50": float(box.ap50[j]),
            "map50_95": float(box.ap[j]),
        })
    n_images = len(list((data_dir / modality / "images" / "val").glob("*.jpg")))
    metrics = {
        "modality": modality,
        "model": info.get("name", weights.name),
        "model_version": info.get("version"),
        "evaluated_at": datetime.now(UTC).isoformat(),
        "dataset_split": "synthetic/val",
        "images": n_images,
        "precision": float(box.mp),
        "recall": float(box.mr),
        "map50": float(box.map50),
        "map50_95": float(box.map),
        "per_class": per_class,
        "confusion_matrix": confusion_matrix(model, data_dir / modality, names, imgsz, dev),
        "speed_ms_per_image": {k: float(v) for k, v in (m.speed or {}).items()},
        "synthetic_only": True,
        "note": "Metrics computed on synthetic validation images only; they do not predict real-world performance.",
    }
    mdir.mkdir(parents=True, exist_ok=True)
    (mdir / "metrics.json").write_text(json.dumps(metrics, indent=2))
    return metrics


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--modality", choices=["rgb", "thermal"], required=True)
    p.add_argument("--device", default="auto")
    a = p.parse_args()
    m = evaluate(a.modality, device=a.device)
    print(json.dumps({k: m[k] for k in ("precision", "recall", "map50", "map50_95", "per_class")}, indent=2))


if __name__ == "__main__":
    main()
