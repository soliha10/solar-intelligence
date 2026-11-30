# AI service

Independent FastAPI service that detects defects on drone captures. It runs two YOLO26n models (Ultralytics 8.4.211):
- **RGB:** soiling, bird_droppings, partial_shading, glass_crack;
- **IK:** hotspot, uneven_heating.

The models are fine-tuned for 10 epochs on synthetic frames that come from the drone simulator's own three.js scene. Metrics, honesty notes and the measurement against simulated ground truth: [docs/AI_MODEL.md](../../docs/AI_MODEL.md).

```bash
cd services/ai
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r requirements-dev.txt

# 0. Pretrained weights (one download, COCO, AGPL-3.0; sha256 9b09cc8b...a8ad4fef, checked in training/train.py)
mkdir -p weights && (cd weights && ../.venv/bin/python -c "from ultralytics.utils.downloads import attempt_download_asset as d; d('yolo26n.pt')")

# 1. Dataset: rendered from apps/drone-sim/dataset.html in headless Chrome, labels auto-projected (~4 min)
(cd ../.. && node services/ai/dataset_generator/render_scene.mjs --seed 42 --out data/synthetic \
     --rgb-train 1500 --rgb-val 300 --thermal-train 1000 --thermal-val 200)

# 2+3. Train (10 epochs, imgsz 640, batch 16, workers 2) and evaluate -> models/{rgb,thermal}/{best.pt,model.json,metrics.json}
./run_training.sh                    # CPU by default (see "Device"); about 3.5 h on an Apple M3

# 4. Serve
.venv/bin/uvicorn inference.app:app --port 8100

# Tests: dataset renderer, determinism, training start-up, /detect format, evaluation
.venv/bin/pytest -q
```

Endpoints:
- `GET /health`, `GET /models`, `GET /metrics`;
- `POST /detect`: multipart `file`, form field `modality=rgb|thermal`, optional `conf`. The response format (`bbox`, `class_name`, `confidence`, `measurements`) is unchanged from the YOLOv8 version and covered by tests. YOLO26 is NMS-free; `iou` is ignored by its end-to-end head.

Environment:
- `AI_MODELS_DIR` (default `./models`);
- `AI_DEVICE` for inference (default `cpu`);
- `AI_TRAIN_DEVICE` (default `cpu` in `run_training.sh`);
- `AI_TORCH_THREADS`.

Ultralytics runs with `YOLO_OFFLINE=1` and analytics sync disabled.

**Device.** On this Mac (Apple M3, torch 2.14.1), MPS stalls on the first YOLO26 training batch. torch 2.5.1 even fails in backward with "view size is not compatible". Training therefore runs on the CPU, which takes ~6 s per batch of 16 at 640 px. `train_colab.ipynb` runs the same recipe on a free Colab or Kaggle GPU.

| Folder | Contents |
|---|---|
| `dataset_generator/render_scene.mjs` | Dataset renderer. It runs `apps/drone-sim/dataset.html` (same panels, procedural defects, lights and 640 px capture camera as the simulator) and writes YOLO layout, `generation_config.json` and `samples.jsonl` |
| `training/` | `train.py`: YOLO26n from `weights/yolo26n.pt` (transfer), `--from-scratch` uses `yolo26n.yaml` |
| `evaluation/` | `evaluate.py`: validator metrics and confusion matrix written to `metrics.json`. `promo_frame.py`: runs the models on the promo frame at 8.55 s and writes the result to `solar-promo/scene-data.json` |
| `inference/` | `service.py`: model registry and inverse-colormap temperature measurement. `app.py`: FastAPI |
| `models/` | Trained weights, `model.json` cards, `metrics.json`, `twin_agreement.json` |

Licence: Ultralytics YOLO and the `yolo26n.pt` weights are **AGPL-3.0**. Weights trained from them inherit those terms. Review this before any commercial use.
