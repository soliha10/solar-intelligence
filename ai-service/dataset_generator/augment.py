"""Domain-randomisation augmentations (albumentations).

Geometric operations go through ``bbox_params`` so labels stay aligned with the pixels.
Thermal augmentations avoid colour shifts: thermal colours encode (simulated) temperature and
the inference service inverts the colormap to recover it.
"""

import os

os.environ.setdefault("NO_ALBUMENTATIONS_UPDATE", "1")  # no network version check

import albumentations as A  # noqa: E402
import numpy as np

from .common import IMG_SIZE, Label, Sample

_BBOX = A.BboxParams(format="pascal_voc", label_fields=["class_ids", "defect_idx"], min_visibility=0.5)


def _rgb_pipeline() -> A.Compose:
    return A.Compose(
        [
            A.Affine(translate_percent=(-0.02, 0.02), scale=(0.97, 1.03), rotate=(-2, 2), p=0.5),
            A.RandomBrightnessContrast(brightness_limit=0.25, contrast_limit=0.2, p=0.9),
            A.HueSaturationValue(hue_shift_limit=6, sat_shift_limit=20, val_shift_limit=10, p=0.6),
            A.RandomGamma(gamma_limit=(80, 120), p=0.4),
            A.GaussNoise(var_limit=(3.0, 20.0), p=0.4),
            A.OneOf([A.GaussianBlur(blur_limit=(3, 5)), A.MotionBlur(blur_limit=(3, 5))], p=0.35),
            A.ImageCompression(quality_range=(70, 95), p=0.6),
        ],
        bbox_params=_BBOX,
    )


def _thermal_pipeline() -> A.Compose:
    return A.Compose(
        [
            A.Affine(translate_percent=(-0.02, 0.02), scale=(0.97, 1.03), rotate=(-2, 2), p=0.5),
            A.GaussNoise(var_limit=(1.0, 6.0), p=0.4),
            A.GaussianBlur(blur_limit=(3, 5), p=0.35),
            A.ImageCompression(quality_range=(80, 96), p=0.6),
        ],
        bbox_params=_BBOX,
    )


PIPELINES = {"rgb": _rgb_pipeline(), "thermal": _thermal_pipeline()}


def augment(sample: Sample, modality: str, seed: int) -> Sample:
    """Deterministic for a given seed."""
    pipeline = PIPELINES[modality]
    pipeline.set_random_seed(seed)
    out = pipeline(
        image=sample.image,
        bboxes=[lab.bbox_px for lab in sample.labels],
        class_ids=[lab.class_id for lab in sample.labels],
        defect_idx=[lab.defect_index for lab in sample.labels],
    )
    names = {lab.class_id: lab.class_name for lab in sample.labels}
    labels = []
    for box, cls, idx in zip(out["bboxes"], out["class_ids"], out["defect_idx"], strict=True):
        x0, y0, x1, y1 = (float(np.clip(v, 0, IMG_SIZE - 1)) for v in box)
        if x1 - x0 >= 3 and y1 - y0 >= 3:
            labels.append(Label(int(cls), names[int(cls)], (x0, y0, x1, y1), int(idx)))
    return Sample(out["image"], labels, sample.defects, sample.params)
