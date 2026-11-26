#!/usr/bin/env sh
# Default synthetic dataset (NumPy/OpenCV) used for the shipped models.
set -e
cd "$(dirname "$0")/../../ai-service"
.venv/bin/python -m dataset_generator.generate --seed "${1:-42}" --out ../data/synthetic \
  --rgb-train 1200 --rgb-val 300 --thermal-train 800 --thermal-val 200
