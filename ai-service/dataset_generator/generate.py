"""Reproducible synthetic dataset generator.

    python -m dataset_generator.generate --seed 42 --out ../data/synthetic \
        --rgb-train 1200 --rgb-val 300 --thermal-train 800 --thermal-val 200

Same seed and counts ⇒ byte-identical dataset. All images are SYNTHETIC.
"""

import argparse
import json
import os
import shutil
from concurrent.futures import ProcessPoolExecutor
from datetime import UTC, datetime
from pathlib import Path

import cv2
import numpy as np
import yaml

from . import __version__
from .augment import augment
from .common import IMG_SIZE, RGB_CLASSES, THERMAL_CLASSES
from .rgb import render_rgb
from .thermal import render_thermal

MODALITIES = {"rgb": (render_rgb, RGB_CLASSES, 0), "thermal": (render_thermal, THERMAL_CLASSES, 1)}
SPLITS = {"train": 0, "val": 1}


def _render_one(args: tuple[str, str, int, int, str]) -> tuple[list[str], bool]:
    modality, split, i, seed, out_str = args
    out = Path(out_str)
    render, _, mod_id = MODALITIES[modality]
    image_seed = [seed, mod_id, SPLITS[split], i]
    rng = np.random.default_rng(image_seed)
    sample = render(rng)
    sample = augment(sample, modality, int(np.random.default_rng(image_seed + [99]).integers(0, 2**31 - 1)))
    stem = f"{modality}_{split}_{i:05d}"
    cv2.imwrite(str(out / modality / "images" / split / f"{stem}.jpg"), sample.image, [cv2.IMWRITE_JPEG_QUALITY, 92])
    (out / modality / "labels" / split / f"{stem}.txt").write_text("".join(lab.yolo_line() + "\n" for lab in sample.labels))
    meta = {
        "image": f"{modality}/images/{split}/{stem}.jpg",
        "synthetic": True,
        "modality": modality,
        "seed": image_seed,
        "generator": f"numpy-opencv v{__version__}",
        "defects": [d.to_dict() for d in sample.defects],
        "labels": [
            {"class_id": lab.class_id, "class_name": lab.class_name, "bbox_px": list(lab.bbox_px), "defect_index": lab.defect_index}
            for lab in sample.labels
        ],
        "params": sample.params,
    }
    (out / "metadata" / modality / split / f"{stem}.json").write_text(json.dumps(meta, indent=1))
    return [lab.class_name for lab in sample.labels], not sample.labels


def generate_split(out: Path, modality: str, split: str, count: int, seed: int, workers: int | None = None) -> dict:
    _, classes, _ = MODALITIES[modality]
    for d in (out / modality / "images" / split, out / modality / "labels" / split, out / "metadata" / modality / split):
        d.mkdir(parents=True, exist_ok=True)
    jobs = [(modality, split, i, seed, str(out)) for i in range(count)]
    workers = workers or min(6, os.cpu_count() or 2)
    if workers > 1 and count > 8:
        with ProcessPoolExecutor(max_workers=workers) as pool:
            results = list(pool.map(_render_one, jobs, chunksize=8))
    else:
        results = [_render_one(j) for j in jobs]
    counts = {c: 0 for c in classes}
    for names, _ in results:
        for n in names:
            counts[n] += 1
    return {"images": count, "instances": counts, "images_without_labels": sum(1 for _, empty in results if empty)}


def write_yaml(out: Path, modality: str, classes: list[str]) -> None:
    data = {
        "path": str((out / modality).resolve()),
        "train": "images/train",
        "val": "images/val",
        "nc": len(classes),
        "names": dict(enumerate(classes)),
    }
    (out / modality / "dataset.yaml").write_text(yaml.safe_dump(data, sort_keys=False))


def generate(out: Path, seed: int, counts: dict[str, dict[str, int]], clean: bool = True) -> dict:
    if clean:
        for modality in MODALITIES:
            shutil.rmtree(out / modality, ignore_errors=True)
        shutil.rmtree(out / "metadata", ignore_errors=True)
    out.mkdir(parents=True, exist_ok=True)
    stats: dict = {}
    for modality, (_, classes, _) in MODALITIES.items():
        stats[modality] = {}
        for split in SPLITS:
            n = counts[modality][split]
            if n:
                stats[modality][split] = generate_split(out, modality, split, n, seed)
        (out / modality).mkdir(parents=True, exist_ok=True)
        write_yaml(out, modality, classes)
    top = {
        "description": "Synthetic solar panel inspection dataset (SIMULATED imagery, not real drone data)",
        "modalities": {
            m: {"yaml": f"{m}/dataset.yaml", "names": dict(enumerate(c))} for m, (_, c, _) in MODALITIES.items()
        },
        "image_size": IMG_SIZE,
        "spec": "docs/SIMULATION_SPEC.md",
    }
    (out / "dataset.yaml").write_text(yaml.safe_dump(top, sort_keys=False))
    config = {
        "seed": seed,
        "counts": counts,
        "generator": f"numpy-opencv v{__version__}",
        "image_size": IMG_SIZE,
        "classes": {"rgb": RGB_CLASSES, "thermal": THERMAL_CLASSES},
        "thermal_range_c": [25.0, 75.0],
        "normal_fraction_target": 0.22,
        "stats": stats,
        # Timestamp is informational and excluded from determinism checks.
        "generated_at": datetime.now(UTC).isoformat(),
    }
    (out / "generation_config.json").write_text(json.dumps(config, indent=2))
    return config


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--out", type=Path, default=Path("../data/synthetic"))
    p.add_argument("--rgb-train", type=int, default=1200)
    p.add_argument("--rgb-val", type=int, default=300)
    p.add_argument("--thermal-train", type=int, default=800)
    p.add_argument("--thermal-val", type=int, default=200)
    a = p.parse_args()
    counts = {
        "rgb": {"train": a.rgb_train, "val": a.rgb_val},
        "thermal": {"train": a.thermal_train, "val": a.thermal_val},
    }
    cfg = generate(a.out, a.seed, counts)
    print(json.dumps(cfg["stats"], indent=2))


if __name__ == "__main__":
    main()
