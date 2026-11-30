#!/usr/bin/env sh
# Phase 4 training run on the Apple GPU (MPS): YOLO26n fine-tuned 10 epochs per modality, then real metrics.
# imgsz 416 / batch 16 keeps MPS memory at ~2.4 GB, so an 8 GB Mac does not swap (at 640 px MPS used 5.3 GB
# and stalled). About 1.5 min per RGB epoch and 1 min per thermal epoch on an M3.
# Safe to re-run after an interruption: finished modalities are skipped, a started one resumes from last.pt.
set -e
cd "$(dirname "$0")"
export AI_TRAIN_DEVICE="${AI_TRAIN_DEVICE:-mps}" YOLO_OFFLINE=1 PYTORCH_ENABLE_MPS_FALLBACK=1
done_for() { [ -f "models/$1/model.json" ] && grep -q '"epochs_completed": 10' "models/$1/model.json"; }
for m in rgb thermal; do
  if done_for "$m"; then echo "skip $m (already trained)"; continue; fi
  .venv/bin/python -m training.train --modality "$m" --epochs 10 --imgsz "${IMGSZ:-416}" --batch 16 --workers 2 --resume
done
for m in rgb thermal; do
  .venv/bin/python -m evaluation.evaluate --modality "$m" --device "${AI_TRAIN_DEVICE}"
done
echo TRAINING_PIPELINE_DONE
