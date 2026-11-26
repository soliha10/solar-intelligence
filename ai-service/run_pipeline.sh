#!/usr/bin/env sh
# Full training + evaluation pipeline (dataset must exist in ../data/synthetic).
#   RGB_EPOCHS=6 IMGSZ=320 THERMAL_EPOCHS=5 THERMAL_IMGSZ=256 ./run_pipeline.sh  (sized for a CPU laptop)
set -e
cd "$(dirname "$0")"
export NO_ALBUMENTATIONS_UPDATE=1 AI_TRAIN_DEVICE="${AI_TRAIN_DEVICE:-cpu}"
PY=.venv/bin/python
$PY -m training.train --modality rgb --epochs "${RGB_EPOCHS:-6}" --imgsz "${IMGSZ:-320}" --batch 16 --workers 2
$PY -m evaluation.evaluate --modality rgb
$PY -m training.train --modality thermal --epochs "${THERMAL_EPOCHS:-5}" --imgsz "${THERMAL_IMGSZ:-256}" --batch 16 --workers 2
$PY -m evaluation.evaluate --modality thermal
$PY -m evaluation.sanity_check --per-class 25
echo PIPELINE_DONE
