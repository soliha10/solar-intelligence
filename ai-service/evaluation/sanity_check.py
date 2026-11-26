"""Per-class sanity check on FRESH synthetic images (unseen seed), via the inference service code.

    python -m evaluation.sanity_check --per-class 25

For each condition renders N images containing exactly that condition on the centre panel and
reports how often the model detects the expected class (conf ≥ 0.35), plus false alarms on normal
panels. Writes models/sanity_check.json. Synthetic data only.
"""

import argparse
import json
from datetime import UTC, datetime

import cv2
import numpy as np

from common.paths import MODELS_DIR
from dataset_generator.common import Sample
from dataset_generator.defects import sample_defect
from dataset_generator.rgb import render_rgb
from dataset_generator.thermal import render_thermal
from inference.service import ModelRegistry

CASES = {
    "rgb": {"normal": None, "soiling": "SOILING", "partial_shading": "PARTIAL_SHADING", "surface_damage": "SURFACE_DAMAGE"},
    "thermal": {"normal": None, "hotspot": "HOTSPOT", "shading_distractor": "PARTIAL_SHADING", "soiling_distractor": "SOILING"},
}


def render_case(modality: str, dtype: str | None, rng: np.random.Generator) -> Sample:
    import dataset_generator.rgb as rgb_mod
    import dataset_generator.thermal as th_mod

    mod = rgb_mod if modality == "rgb" else th_mod
    original = mod.choose_defects
    mod.choose_defects = lambda r, normal: [] if dtype is None else [sample_defect(r, dtype, "center")]
    try:
        return (render_rgb if modality == "rgb" else render_thermal)(rng, normal=dtype is None)
    finally:
        mod.choose_defects = original


def run(per_class: int, seed: int = 2026, conf: float = 0.35) -> dict:
    reg = ModelRegistry(MODELS_DIR, device="cpu")
    report: dict = {"generated_at": datetime.now(UTC).isoformat(), "seed": seed, "per_class": per_class,
                    "conf": conf, "synthetic_only": True, "results": {}}
    for modality, cases in CASES.items():
        report["results"][modality] = {}
        for case_idx, (name, dtype) in enumerate(cases.items()):
            hits, any_det, counts = 0, 0, {}
            for i in range(per_class):
                rng = np.random.default_rng([seed, case_idx, i, 0 if modality == "rgb" else 1])
                sample = render_case(modality, dtype, rng)
                ok, buf = cv2.imencode(".jpg", sample.image, [cv2.IMWRITE_JPEG_QUALITY, 92])
                res = reg.detect(buf.tobytes(), modality, conf)
                names = [d["class_name"] for d in res["detections"]]
                for n in names:
                    counts[n] = counts.get(n, 0) + 1
                any_det += bool(names)
                expected = name if dtype is not None and not name.endswith("distractor") else None
                hits += bool(expected and expected in names)
            entry = {"images": per_class, "images_with_any_detection": any_det, "detections_by_class": counts}
            if dtype is not None and not name.endswith("distractor"):
                entry["detected_expected_class"] = hits
            report["results"][modality][name] = entry
    (MODELS_DIR / "sanity_check.json").write_text(json.dumps(report, indent=2))
    return report


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--per-class", type=int, default=25)
    a = p.parse_args()
    print(json.dumps(run(a.per_class)["results"], indent=2))


if __name__ == "__main__":
    main()
