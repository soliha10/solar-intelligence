"""Model registry and detection logic (spec §7)."""

import json
import os
import threading
import time
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

from common.paths import CLASSES, MODELS_DIR
from common.thermal import THERMAL_MAX_C, THERMAL_MIN_C

MODALITIES = ("rgb", "thermal")


class ModelUnavailableError(RuntimeError):
    pass


class InvalidImageError(ValueError):
    pass


# --- Inverse inferno colormap (simulated temperatures) ---------------------------------

_LUT = cv2.applyColorMap(np.arange(256, dtype=np.uint8).reshape(1, -1), cv2.COLORMAP_INFERNO)[0].astype(np.float32)
_CUBE_LEVELS = 64
_cube: np.ndarray | None = None


def _inverse_cube() -> np.ndarray:
    """64³ lookup: quantised BGR → nearest inferno index (computed once)."""
    global _cube
    if _cube is None:
        q = (np.arange(_CUBE_LEVELS, dtype=np.float32) + 0.5) * (256 / _CUBE_LEVELS)
        grid = np.stack(np.meshgrid(q, q, q, indexing="ij"), axis=-1).reshape(-1, 1, 3)
        idx = np.empty(grid.shape[0], np.uint8)
        for s in range(0, grid.shape[0], 32768):
            d = ((grid[s : s + 32768] - _LUT[None]) ** 2).sum(-1)
            idx[s : s + 32768] = d.argmin(1)
        _cube = idx.reshape(_CUBE_LEVELS, _CUBE_LEVELS, _CUBE_LEVELS)
    return _cube


def thermal_to_celsius(bgr: np.ndarray) -> np.ndarray:
    q = (bgr.astype(np.int32) * _CUBE_LEVELS) // 256
    idx = _inverse_cube()[q[..., 0], q[..., 1], q[..., 2]].astype(np.float32)
    return THERMAL_MIN_C + idx / 255.0 * (THERMAL_MAX_C - THERMAL_MIN_C)


# --- Image validation ---------------------------------------------------------------------

MAX_BYTES = 15 * 1024 * 1024
_MAGIC = (b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n")


def decode_image(data: bytes) -> np.ndarray:
    if not data:
        raise InvalidImageError("Empty file")
    if len(data) > MAX_BYTES:
        raise InvalidImageError("File exceeds the 15 MB limit")
    if not data.startswith(_MAGIC):
        raise InvalidImageError("Unsupported file type; JPEG or PNG required")
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise InvalidImageError("File is not a decodable image")
    return img


# --- Registry -------------------------------------------------------------------------------


@dataclass
class LoadedModel:
    modality: str
    info: dict
    model: object


class ModelRegistry:
    def __init__(self, models_dir: Path | None = None, device: str | None = None) -> None:
        self.models_dir = Path(models_dir or os.environ.get("AI_MODELS_DIR", MODELS_DIR))
        self.device = device or os.environ.get("AI_DEVICE", "cpu")
        self._models: dict[str, LoadedModel] = {}
        self._lock = threading.Lock()

    def weights_path(self, modality: str) -> Path:
        return self.models_dir / modality / "best.pt"

    def info(self, modality: str) -> dict | None:
        p = self.models_dir / modality / "model.json"
        return json.loads(p.read_text()) if p.is_file() else None

    def metrics(self, modality: str) -> dict | None:
        p = self.models_dir / modality / "metrics.json"
        return json.loads(p.read_text()) if p.is_file() else None

    def is_loaded(self, modality: str) -> bool:
        return modality in self._models

    def get(self, modality: str) -> LoadedModel:
        if modality not in MODALITIES:
            raise ValueError(modality)
        with self._lock:
            if modality not in self._models:
                weights = self.weights_path(modality)
                if not weights.is_file():
                    raise ModelUnavailableError(
                        f"No trained {modality} model at {weights}. Generate the dataset and run "
                        f"`python -m training.train --modality {modality}` first."
                    )
                from common.yolo_env import YOLO

                info = self.info(modality) or {"name": f"{modality}-model", "version": "unknown", "imgsz": 640}
                self._models[modality] = LoadedModel(modality, info, YOLO(str(weights)))
            return self._models[modality]

    def detect(self, data: bytes, modality: str, conf: float = 0.35) -> dict:
        img = decode_image(data)
        loaded = self.get(modality)
        started = time.perf_counter()
        res = loaded.model.predict(img, imgsz=int(loaded.info.get("imgsz", 640)), conf=conf, iou=0.5,
                                   device=self.device, verbose=False)[0]
        elapsed = (time.perf_counter() - started) * 1000
        names = loaded.info.get("classes") or CLASSES[modality]
        temps = thermal_to_celsius(img) if modality == "thermal" else None
        detections = []
        for box, score, cls in zip(res.boxes.xyxy.cpu().numpy(), res.boxes.conf.cpu().numpy(),
                                   res.boxes.cls.cpu().numpy().astype(int), strict=True):
            x0, y0, x1, y1 = (float(v) for v in box)
            m = {"area_px": int(max(0, x1 - x0) * max(0, y1 - y0)), "max_temp_c": None, "median_temp_c": None}
            if temps is not None:
                region = temps[int(y0) : int(np.ceil(y1)) + 1, int(x0) : int(np.ceil(x1)) + 1]
                m["max_temp_c"] = round(float(region.max()), 2) if region.size else None
                m["median_temp_c"] = round(float(np.median(temps)), 2)
            detections.append({
                "class_name": names[cls] if cls < len(names) else str(cls),
                "class_id": int(cls),
                "confidence": round(float(score), 4),
                "bbox": [round(x0, 1), round(y0, 1), round(x1, 1), round(y1, 1)],
                "measurements": m,
            })
        return {
            "model": {"name": loaded.info.get("name"), "version": loaded.info.get("version")},
            "modality": modality,
            "image_size": [int(img.shape[1]), int(img.shape[0])],
            "inference_ms": round(elapsed, 1),
            "detections": detections,
            "synthetic_model": bool(loaded.info.get("synthetic", True)),
        }
