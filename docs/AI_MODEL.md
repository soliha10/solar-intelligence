# AI model - YOLO26 on simulator-rendered synthetic data

> **Browser version.** The MVP no longer runs these models: `npm run dev` uses a simulated detector
> (`packages/mock-server/src/detector.ts`) that derives detections from the twin's simulated ground
> truth, labelled as a simulation in the UI. This document stays the record of the trained YOLO26
> models; the weights and the training tooling remain in `services/ai`.

**Everything here is synthetic.** The models were trained and evaluated only on frames rendered from the
drone simulator's three.js scene. The numbers below measure how well the model fits that simulation,
**not** how it performs on real drone imagery. Model output is called "уверенность" (confidence), never
"точность" (accuracy). Thermal images are simulated colour maps (fixed 25-75 °C inferno scale), not
radiometric data. Microcracks (EL diagnostics) are not detectable from RGB/IR and are not claimed.

## 1. Pipeline

```
apps/drone-sim/dataset.html ── headless Chrome (render_scene.mjs) ──> data/synthetic/{rgb,thermal}  (YOLO layout)
   same panels, procedural defects, lights, 640 px capture camera as the simulator; labels = defect UV box
   projected through the capture camera
training/train.py   YOLO26n, fine-tuned from COCO-pretrained yolo26n.pt, 10 epochs, Apple GPU (MPS)
evaluation/evaluate.py  -> models/<m>/metrics.json (validator P/R/mAP + confusion matrix)
inference/app.py    POST /detect (unchanged contract) <- (former) services/api capture pipeline <- drone-sim captures
```

## 2. Dataset (`data/synthetic`, seed 42, ~4 min to render)

| Modality | Classes | Train / val images | Instances |
|---|---|---|---|
| RGB | soiling, bird_droppings, partial_shading, glass_crack | 1500 / 300 | soiling 422, bird_droppings 393, partial_shading 415, glass_crack 385 |
| IK (thermal) | hotspot, uneven_heating | 1000 / 200 | hotspot 299, uneven_heating 277 |

* Sample *i* = 3 x 5 panels, target panel in the middle (defect probability 0.85, neighbours 0.25, sometimes two
  defects), drone at 2.4-4.2 m (20 % at 4.5-6.5 m) along the panel normal with lateral and look-at jitter, sun
  intensity/direction and sky light jittered. "Normal" frames have empty label files (31-58 % of frames).
* Defect shapes are the simulator's own procedural textures (`packages/twin-core/src/three/panelTextures.ts`);
  bird droppings and uneven heating were added for this phase. Labels are the defect's ground-truth UV box
  projected through the camera; boxes less than 40 % inside the frame or under 5 px are dropped.
* Validation samples are never in train (`samples.jsonl` lists every sample's defects and split).
* Deterministic: the same seed renders byte-identical images and labels (tested).

## 3. Training

* Ultralytics **8.4.211** (released 2026-11-11), torch 2.14.1, `yolo26n.pt` (COCO, 5.3 MB, sha256
  `9b09cc8b...a8ad4fef`, checked before training) - transfer learning, because 10 epochs are far too few
  from scratch.
* 10 epochs, batch 16, workers 2, `cache=False`, `plots=False`, analytics sync off, validation every epoch
  (weights = best by val fitness). Thermal: no HSV colour augmentation (colours encode temperature).
* **imgsz 416 on the Apple GPU (MPS)**: at 640 px the MPS run needed 5.3 GB and stalled on an 8 GB Mac
  (swap), and CPU training took ~11 min/epoch. 416 px / batch 16 uses ~2.4 GB: **~1.5 min per RGB epoch,
  ~45 s per thermal epoch**. Simulator captures (640 px) are resized to 416 at inference.
* `train_colab.ipynb` runs the same recipe on a free Colab/Kaggle GPU.

## 4. Evaluation (copied verbatim from `services/ai/models/*/metrics.json`, `python -m evaluation.report`)

| Modality | Epochs | imgsz | Batch | Device | Training time | Weights | Trained at |
|---|---|---|---|---|---|---|---|
| rgb | 10/10 | 416 | 16 | mps (6 threads) | 15.7 min | best (by val fitness) | 2026-11-27T11:10:50 |
| thermal | 10/10 | 416 | 16 | mps (6 threads) | 8.1 min | best (by val fitness) | 2026-11-27T11:18:56 | 

 **RGB** - yolo26n-rgb-synthetic (version 20261127.1110), 300 val images, evaluated 2026-11-27T11:19:02

| Class | Precision | Recall | mAP50 | mAP50-95 |
|---|---|---|---|---|
| **all** | 0.972 | 0.987 | 0.990 | 0.930 |
| soiling | 0.960 | 1.000 | 0.992 | 0.915 |
| bird_droppings | 1.000 | 0.959 | 0.984 | 0.902 |
| partial_shading | 0.930 | 0.988 | 0.989 | 0.951 |
| glass_crack | 0.997 | 1.000 | 0.995 | 0.954 |

Confusion matrix (rows = predicted, columns = true):

| pred \ true | soiling | bird_droppings | partial_shading | glass_crack | background |
|---|---|---|---|---|---|
| soiling | 76 | 0 | 0 | 0 | 7 |
| bird_droppings | 0 | 62 | 0 | 0 | 1 |
| partial_shading | 0 | 0 | 67 | 0 | 8 |
| glass_crack | 0 | 0 | 0 | 66 | 6 |
| background | 0 | 3 | 0 | 0 | 0 |

**THERMAL** - yolo26n-thermal-synthetic (version 20261127.1118), 200 val images, evaluated 2026-11-27T11:19:09

| Class | Precision | Recall | mAP50 | mAP50-95 |
|---|---|---|---|---|
| **all** | 0.986 | 0.989 | 0.994 | 0.954 |
| hotspot | 0.998 | 1.000 | 0.995 | 0.938 |
| uneven_heating | 0.974 | 0.978 | 0.993 | 0.970 |

Confusion matrix (rows = predicted, columns = true):

| pred \ true | hotspot | uneven_heating | background |
|---|---|---|---|
| hotspot | 45 | 0 | 1 |
| uneven_heating | 0 | 45 | 5 |
| background | 0 | 1 | 0 |
 

 MSN-0001 over rows A, B, C, D, E, F of СЭС-1 · Навоийская область: 72 panels, 72 with exactly the ground-truth classes (panel (class present / absent), not box IoU).

| Class | TP | FP | FN | Precision | Recall |
|---|---|---|---|---|---|
| HOTSPOT | 4 | 0 | 0 | 1.00 | 1.00 |
| PARTIAL_SHADING | 2 | 0 | 0 | 1.00 | 1.00 |
| SOILING | 2 | 0 | 0 | 1.00 | 1.00 |
| SURFACE_CRACK | 5 | 0 | 0 | 1.00 | 1.00 |

## 5. Simulator mission vs simulated ground truth (`models/twin_agreement.json`)

`npm run test:e2e:ai` (former setup, now `legacy/e2e/ai-mission.mjs`) flies a drone-sim mission with the **real** models behind the API (no test double) and
compares, per inspected panel, the defect classes stored by the AI pipeline with the panel's simulated
ground truth (`legacy/services/api/scripts/twin_agreement.py`, panel level, not box IoU).

| Mission | Panels | Exact panel match | HOTSPOT TP/FP/FN | PARTIAL_SHADING | SOILING | SURFACE_CRACK |
|---|---|---|---|---|---|---|
| СЭС-1, block A (`twin_agreement_blockA.json`) | 12 | 12 / 12 | 0/0/0 | 1/0/0 | 0/0/0 | 1/0/0 |
| СЭС-1, blocks A-F (`twin_agreement.json`) | 72 | 72 / 72 | 4/0/0 | 2/0/0 | 2/0/0 | 5/0/0 |

13 of 13 simulated defects were found with no false positives. This is the same procedural renderer the
model was trained on, so it shows that the integration works end to end - it is not evidence of real-world
performance.

## 6. Promo video frame (`solar-promo/scene-data.json -> model_run`)

The B shot at 8.55 s shows whole rows from far away (a different domain). On the **full frame the models
detect nothing** (conf >= 0.05). As a drone pipeline would, the target module is cut out at the training
scale (module = 0.416 of the crop width, the share a panel has in a median training capture, rule fixed in
advance), resized to 640 px and sent to `/detect`:

* B-14 (thermal): **hotspot, уверенность 0.82**, box on the hot cell -> the video now shows "уверенность 0,82"
  (`confidence_source: "model"`). The same crop also produced several `uneven_heating` boxes on the warmer
  cell patches of the promo panels (false positives of this domain), recorded in `model_run`.
* B-12 (RGB soiling): **not detected** -> the placeholder is kept and the video shows no confidence for it.

## 7. Limitations

* Synthetic-only training and evaluation; large gap to real imagery (glare, real soiling, module types,
  motion blur, real shadows). The near-perfect val metrics reflect an easy, clean, procedural domain.
* Severity is not derived from confidence: it comes from documented rules
  (`legacy/services/api/app/core/severity_rules.json`, ported to `packages/mock-server/src/catalog.ts`); `bird_droppings` is stored as SOILING, `glass_crack` as SURFACE_CRACK.
* Thermal temperatures are recovered by inverting the colormap; they are simulated values.
* No microcrack or electrical-fault detection.

## 8. Retraining / real data

Collect and annotate real RGB and radiometric thermal imagery with the same class names, train with
`python -m training.train --modality rgb --epochs 100 --imgsz 640 --device 0`, evaluate, and drop
`best.pt` + `model.json` + `metrics.json` into `services/ai/models/<modality>/` (or `AI_MODELS_DIR`). The
`/detect` contract stays the same. For radiometric data replace the inverse colormap in `inference/service.py`.

## 9. License

Ultralytics YOLO and the `yolo26n.pt` weights are **AGPL-3.0**; weights fine-tuned from them and services
exposing them inherit those terms. Review before commercial use (or obtain an Ultralytics enterprise licence).
