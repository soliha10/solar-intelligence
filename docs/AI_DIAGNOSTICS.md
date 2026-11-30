# AI Diagnostics - current state, limitations and integration path

## Honest status

| Item | Status |
|---|---|
| Labelled dataset | **None** |
| Trained model | **None** |
| Validated accuracy / precision / recall | **None - no claims are made** |
| Diagnostics in the MVP | `DemoDiagnosticsProvider` - **simulated, deterministic results** |

Every defect produced by the demo provider is stored with `detection_source = DEMO`,
`confidence_score = NULL`, and a description suffixed `[SIMULATED - not a validated AI result]`.
The UI shows a **DEMO** badge on every such record, a warning before diagnostics are run,
a banner wherever results are displayed, and the PDF report carries a "SIMULATED DIAGNOSTICS"
banner and per-page footer.

Hidden cell damage such as **microcracks cannot be reliably detected from ordinary RGB or
thermal imagery**; electroluminescence (EL) imaging or other methods are required. The
platform therefore offers no microcrack category. `SURFACE_CRACK` refers only to visible
cracks in module glass.

## Architecture

```
app/services/diagnostics.py      orchestration: claim inspection, run provider, persist defects (one transaction)
        │ depends only on ▼
app/diagnostics/base.py          DiagnosticsProvider (ABC), ImageInput, Detection, ProviderUnavailableError
app/diagnostics/demo.py          DemoDiagnosticsProvider      (selected by DIAGNOSTICS_PROVIDER=demo)
app/diagnostics/model_provider.py FutureModelDiagnosticsProvider (DIAGNOSTICS_PROVIDER=model - stub)
app/diagnostics/preprocessing.py  OpenCV helpers (decode, normalise, brightest region, grid cell)
app/diagnostics/catalog.py        defect categories → modality + recommendation text
```

API routes never contain diagnostics logic. Swapping the provider requires no changes to
routes, schemas or database.

### Provider contract

```python
class DiagnosticsProvider(ABC):
    name: str                      # stored on each DiagnosticRun
    version: str
    is_simulated: bool             # True ⇒ defects stored as DEMO, else AI_MODEL
    supported_image_types: frozenset[ImageType]

    def analyze(self, image: ImageInput) -> list[Detection]: ...
    def disclaimer(self) -> str | None: ...
```

`Detection` carries `defect_type`, `severity`, `title`, `description`, `recommendation`,
`confidence` (calibrated 0-1 for real models; `None` for simulations) and a pixel
`bounding_box`. Defect coordinates are **never produced by the provider**: they are copied
from the source image's EXIF GPS when present, otherwise left NULL and shown as
"Location unavailable".

### Demo provider rules (deterministic)

* Seeded by the SHA-256 of the image bytes → the same file always yields the same result.
* `hash % 4 == 0` → no finding; `== 3` → two findings; otherwise one.
* Modality-consistent scenarios only:
  * THERMAL → Hotspot (HIGH), Uneven heating (MEDIUM), Abnormal thermal zone (LOW)
  * RGB → Dust/sand (MEDIUM), Partial shading (LOW), Visible mechanical damage (CRITICAL), Soiling (LOW)
* Thermal boxes: the brightest connected region (OpenCV percentile threshold) on the
  pseudo-coloured image - an illustrative placement, not a temperature measurement.
  RGB boxes: a deterministic grid cell.

### Failure handling & idempotency

* `POST /inspections/{id}/diagnostics` atomically moves the inspection to `PROCESSING` with
  `UPDATE … WHERE status IN ('IN_PROGRESS','FAILED')`. A second concurrent/accidental call
  gets **409 Conflict**; completed inspections cannot be re-processed.
* All defect inserts and the status change to `COMPLETED` happen in one transaction. On any
  provider error the transaction is rolled back, the run is recorded as `FAILED`, the
  inspection becomes `FAILED` and can be retried.
* Runs execute synchronously in the request (fine for MVP volumes). For production, move
  `_process` into a worker (Celery/RQ/Arq) - the claim/transaction logic stays the same.

## Integrating a real model

1. Implement `FutureModelDiagnosticsProvider.load()` / `analyze()` (see docstring) - e.g.
   a YOLOv8 detector exported to TorchScript or ONNX; add `torch`/`onnxruntime` to
   `requirements.txt`.
2. Map model class ids → `DefectType`; derive severity from validated thresholds
   (e.g. ΔT bands from IEC TS 62446-3 for radiometric thermal data).
3. Return calibrated `confidence`; set `is_simulated = False`.
4. Set `DIAGNOSTICS_PROVIDER=model` and `DIAGNOSTICS_MODEL_PATH=/path/to/weights`.
5. Add provider tests mirroring `tests/test_inspection_workflow.py`.

Other model types fit the same contract: classification (one `Detection` per image without a
box), segmentation (convert masks to boxes; store polygons in an added JSONB column), or a
classical thermal analyser using radiometric R-JPEG temperature arrays.

## Dataset requirements (before training)

* **Volume:** start with ≥ 2,000-5,000 annotated images per modality, covering several
  plants, module types, seasons, times of day and flight altitudes; more for rare classes.
* **Thermal:** radiometric data (R-JPEG/TIFF) with emissivity, ambient temperature,
  irradiance (≥ 600 W/m² recommended) and flight metadata recorded.
* **RGB:** consistent GSD, nadir and oblique views, varied lighting/soiling conditions.
* **Ground truth:** findings confirmed on site (handheld IR, I-V curve, visual check, EL where
  needed) - not only visual opinion from imagery.
* **Splits:** split **by plant/flight**, not by image, to avoid leakage - e.g. 70 % train,
  15 % validation, 15 % test; keep the test set frozen.

## Annotation requirements

* Written annotation guideline per class with positive/negative examples.
* Bounding boxes (or polygons) per affected module/cell area; module identifier where
  known; severity per agreed criteria.
* Two annotators on a subset; measure inter-annotator agreement (IoU / Cohen's κ) and
  adjudicate disagreements.
* Tools: CVAT, Label Studio or Roboflow; export in COCO or YOLO format.

## Evaluation

| Metric | Meaning |
|---|---|
| Precision | Of predicted defects, the share that are real (false alarm cost) |
| Recall | Of real defects, the share found (missed defect cost) |
| F1-score | Harmonic mean of precision and recall |
| mAP@0.5, mAP@0.5:0.95 | Detection quality across IoU thresholds (object detection) |
| Per-class confusion matrix | Which categories are confused |

Report metrics **per class and per modality on the held-out test set**, plus calibration of
confidence scores. Only after documented evaluation should results be displayed as
`AI_MODEL` without the demo disclaimer, and confidence values shown to users.
