#!/usr/bin/env sh
# High-fidelity synthetic dataset via Blender (optional; Blender 4.x must be installed).
#   simulation/scripts/run_blender.sh [count] [seed]
set -e
COUNT="${1:-200}"
SEED="${2:-42}"
cd "$(dirname "$0")/../.."
blender -b -P simulation/blender/generate_dataset.py -- \
  --seed "$SEED" --out data/synthetic_blender --count "$COUNT" \
  --config simulation/configs/blender_default.json
echo "Dataset written to data/synthetic_blender (train with: python -m training.train ... after pointing DATA to it)"
