# AI model — synthetic dataset, training, evaluation

> **Synthetic data only.** Both detectors are trained and evaluated exclusively on procedurally
> generated images. The numbers below describe performance **on synthetic validation images**;
> they say nothing about real drone imagery. Real-world data collection, annotation and
> validation are required before any operational use.

## 1. Pipeline overview

```
dataset_generator (NumPy/OpenCV, seed) ─▶ data/synthetic/{rgb,thermal}  (YOLO format + metadata)
        │                                          │
        │  (optional) simulation/blender/generate_dataset.py ─▶ data/synthetic_blender (same layout)
        ▼                                          ▼
training/train.py (YOLOv8n from scratch) ─▶ ai-service/models/{rgb,thermal}/best.pt + model.json
evaluation/evaluate.py ─▶ models/{modality}/metrics.json   evaluation/sanity_check.py ─▶ models/sanity_check.json
inference/app.py (FastAPI :8100) ─▶ /detect /models /metrics /health  ◀── backend capture pipeline
```

## 2. Synthetic dataset

Renderers follow `docs/SIMULATION_SPEC.md` so that training images resemble what the Three.js
drone camera captures: a 640×640 view perpendicular to a tilted module, centre panel ≈ 46 % of
the width and 78 % of the height, neighbouring modules partly visible, sand ground, mounting rails.

| Modality | Classes (YOLO id) | Rendering |
|---|---|---|
| RGB | 0 `soiling`, 1 `partial_shading`, 2 `surface_damage` | Cells grid (6×10), frame, busbars; soft dust blobs or bottom band; soft-edged shadow polygons (×0.35); radiating crack polylines + shattered blob |
| Thermal (**simulated**) | 0 `hotspot` | Temperature field (°C): panel 38 ± 1, frame 34, ground 30, rails 32; gaussian hotspots +15…35 °C; fixed 25–75 °C → OpenCV `COLORMAP_INFERNO` |

* **Normal** is represented by images with empty label files (~18 % of images; the generator
  targets 22 % normal centre panels, and neighbour-panel defects add labels to some of them).
* **Thermal distractors**: partial shading (−4 °C) and soiling (+1.5 °C) appear unlabelled, so
  the model learns that cooler/warm-ish areas are not hotspots. Surface damage has no thermal
  signature in this simulation. Hotspot severity uses the simulated ΔT recovered by inverting the
  colormap — a simulated measurement, not radiometric data.
* **No microcrack class**: hidden cell microcracks require electroluminescence imaging and are
  not claimed to be detectable from RGB or thermal imagery.
* **Domain randomisation** (camera homography per image): scale ±12 %, rotation ±6°, translation
  ±3 %, mild keystone perspective; panel brightness ±6 %, sky-reflection gradient; ground noise and
  optional row shadow; albumentations: brightness/contrast, hue/saturation, gamma, gaussian
  noise, blur, JPEG compression (RGB) — thermal gets only noise/blur/JPEG and small affine so
  colours keep encoding temperature.
* **Labels** are the projected extent of each defect's drawing mask (+2 % padding); defects on
  neighbouring panels are labelled when ≥ 50 % visible.
* **Determinism**: every image uses `default_rng([seed, modality, split, index])` and a seeded
  albumentations pipeline; same seed and counts ⇒ byte-identical images and labels (tested).

Shipped dataset (seed 42):

| Split | RGB images | RGB instances (soiling / shading / damage) | Thermal images | Hotspot instances |
|---|---|---|---|---|
| train | 1200 (213 unlabelled) | 633 / 341 / 258 | 800 (148 unlabelled) | 802 |
| val | 300 (60 unlabelled) | 144 / 78 / 80 | 200 (30 unlabelled) | 210 |

Regenerate: `cd ai-service && .venv/bin/python -m dataset_generator.generate --seed 42 --out ../data/synthetic --rgb-train 1200 --rgb-val 300 --thermal-train 800 --thermal-val 200`
(≈ 6 min with 6 worker processes). Output layout: `data/synthetic/{rgb,thermal}/{images,labels}/{train,val}`,
per-modality `dataset.yaml`, top-level `dataset.yaml`, `metadata/` (per-image ground truth JSON),
`generation_config.json`.

## 3. Training

`training/train.py` builds **YOLOv8n from `yolov8n.yaml` (random initialisation)** — no
pretrained weights are downloaded and Ultralytics runs with `YOLO_OFFLINE=1` and analytics sync
disabled. `plots=False` (avoids font downloads), `cache=False`, `workers=2`, `amp=False`.
Thermal training disables HSV colour augmentation. Per-epoch validation is off by default
(CPU budget), so the exported weights are the **last epoch**; `evaluation/evaluate.py`
performs the actual validation.

TRAINING_TABLE

## 4. Evaluation (real numbers from `ai-service/models/*/metrics.json`)

Validator: Ultralytics `model.val()` on the synthetic val split (conf 0.001, IoU 0.7 for mAP).
Confusion matrix: Ultralytics `ConfusionMatrix` (conf 0.25, IoU 0.45) fed with the model's
predictions on the same split; rows = predicted, columns = true, last = background.

METRICS_TABLES

### Fresh-seed sanity check (`models/sanity_check.json`)

SANITY_TABLE

## 5. Limitations

* Synthetic-only training and evaluation; strong domain gap to real drone imagery (lighting,
  glare, module types, motion blur, real soiling patterns, real shadows from structures).
* Short CPU training schedules on a shared laptop; more epochs (and GPU) would improve results.
* Thermal images are simulated colour maps, **not radiometric measurements**; temperatures
  recovered by inverting the colormap are simulated values within 25–75 °C.
* Detections are only as good as the Three.js renders match the generator's appearance; the
  backend additionally filters detections to the inspected panel's projected box.
* Model confidence is not damage severity; severity is computed separately by documented rules
  in the backend (`backend/app/services/severity.py`).
* No microcrack or electrical-fault detection.

## 6. Retraining and swapping in a real-world model

1. Collect real RGB/radiometric-thermal imagery, annotate in YOLO format with the same class
   names (or update `classes` in `model.json` and the backend class mapping).
2. Train: `python -m training.train --modality rgb --epochs 150 --imgsz 640 --device 0`
   (point `common/paths.DATA_DIR` or the yaml to the real dataset), then
   `python -m evaluation.evaluate --modality rgb`.
3. Drop `best.pt` + `model.json` (+ `metrics.json`) into `ai-service/models/{modality}/` — or
   mount another directory via `AI_MODELS_DIR`. The `/detect` contract stays unchanged, so the
   backend and frontend need no changes. For radiometric thermal data, replace the inverse
   colormap in `inference/service.py` with real temperature extraction.

## 7. Blender path (optional, higher fidelity)

`simulation/blender/generate_dataset.py` (Blender 4.x, `bpy`) builds procedural panel scenes
(brick-texture cell grid, frame, sand ground), procedural defect masks, random camera
distance/jitter, sun strength/elevation/azimuth (shadow position), panel orientation, dust
intensity and defect location/size; renders RGB (EEVEE/Cycles) and a simulated thermal pass
(emission shaders through an inferno colour ramp) and projects defect extents to the camera for
YOLO labels in the same folder layout. Run: `simulation/scripts/run_blender.sh 200 42`.
**Blender was not installed on the development machine, so the script is only compile-checked
and the shipped models were trained on the NumPy/OpenCV generator output.**

## 8. License

Ultralytics YOLO is licensed under **AGPL-3.0**. Weights trained with it and services exposing
them are subject to AGPL terms; commercial use requires compliance or an Ultralytics enterprise
licence. All other components used here are permissively licensed (PyTorch BSD, OpenCV Apache-2.0,
albumentations MIT, FastAPI MIT).
