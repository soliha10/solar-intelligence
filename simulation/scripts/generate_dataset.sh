#!/usr/bin/env sh
# Default synthetic dataset, rendered from the drone simulator's three.js scene (headless Chrome).
set -e
cd "$(dirname "$0")/../.."
node services/ai/dataset_generator/render_scene.mjs --seed "${1:-42}" --out data/synthetic \
  --rgb-train 1500 --rgb-val 300 --thermal-train 1000 --thermal-val 200
