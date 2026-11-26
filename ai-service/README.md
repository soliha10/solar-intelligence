# AI service

Independent FastAPI service for defect detection on drone captures. YOLOv8n models (Ultralytics)
are trained **from scratch on synthetic data only** — see [docs/AI_MODEL.md](../docs/AI_MODEL.md).

```bash
cd ai-service
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r requirements-dev.txt

# 1. Synthetic dataset (deterministic for a given seed) → ../data/synthetic
.venv/bin/python -m dataset_generator.generate --seed 42 --out ../data/synthetic \
    --rgb-train 1200 --rgb-val 300 --thermal-train 800 --thermal-val 200

# 2. Train (offline, no pretrained weights) → models/{rgb,thermal}/best.pt + model.json
.venv/bin/python -m training.train --modality rgb --epochs 35
.venv/bin/python -m training.train --modality thermal --epochs 20

# 3. Evaluate on the synthetic val split → models/{modality}/metrics.json
.venv/bin/python -m evaluation.evaluate --modality rgb
.venv/bin/python -m evaluation.evaluate --modality thermal
.venv/bin/python -m evaluation.sanity_check --per-class 25   # fresh-seed per-class check

# 4. Serve
.venv/bin/uvicorn inference.app:app --port 8100

# Tests (dataset, annotations, training startup, inference format, evaluation)
.venv/bin/pytest -q
```

Endpoints: `GET /health`, `GET /models`, `GET /metrics`, `POST /detect` (multipart `file`,
form `modality=rgb|thermal`, optional `conf`). Contract: [docs/SIMULATION_SPEC.md §7](../docs/SIMULATION_SPEC.md).

Environment: `AI_MODELS_DIR` (default `./models`), `AI_DEVICE` (`cpu` default; `mps`/`0` possible).
Ultralytics runs with `YOLO_OFFLINE=1` and analytics sync disabled.

| Folder | Contents |
|---|---|
| `dataset_generator/` | NumPy/OpenCV renderers (`rgb.py`, `thermal.py`), defect masks, albumentations augmentation, CLI |
| `training/` | `train.py` (YOLOv8n from `yolov8n.yaml`, no downloads) |
| `evaluation/` | `evaluate.py` (validator metrics + confusion matrix), `sanity_check.py` |
| `inference/` | `service.py` (model registry, inverse-colormap thermal measurements), `app.py` (FastAPI) |
| `models/` | Trained weights, `model.json` cards, `metrics.json` |
| `../simulation/blender/` | Optional Blender `bpy` generator (same YOLO layout) |

License note: Ultralytics YOLO is **AGPL-3.0**.
