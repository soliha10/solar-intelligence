"""Synthetic thermal renderer (spec §5). SIMULATED — not radiometric camera data.

A temperature field (°C) is composed on the plane canvas, projected into the camera image and
mapped with the fixed 25–75 °C range to OpenCV's inferno colormap (same LUT as the frontend).
"""

import cv2
import numpy as np

from .common import (
    PLANE_SIZE,
    TEX_H,
    TEX_W,
    THERMAL_CLASSES,
    THERMAL_MAX_C,
    THERMAL_MIN_C,
    DefectSpec,
    Label,
    Sample,
    camera_homography,
    panel_origin_px,
    smooth_noise,
)
from .defects import hotspot_field, sample_defect, shading_mask, soiling_mask
from .scene import PANELS, ground_noise, labels_for, place, project, rail_mask


def temperature_to_bgr(temp: np.ndarray) -> np.ndarray:
    idx = np.clip((temp - THERMAL_MIN_C) / (THERMAL_MAX_C - THERMAL_MIN_C) * 255.0, 0, 255).round().astype(np.uint8)
    return cv2.applyColorMap(idx, cv2.COLORMAP_INFERNO)


def panel_temperature(rng: np.random.Generator, defects: list[DefectSpec]) -> np.ndarray:
    base = 38.0 + rng.uniform(-1.0, 1.0)
    t = base + 0.4 * smooth_noise(rng, (TEX_H, TEX_W), 40)
    border = int(round(0.03 * TEX_W))
    frame = np.ones((TEX_H, TEX_W), bool)
    frame[border:-border, border:-border] = False
    t[frame] = 34.0
    for d in defects:
        if d.type == "HOTSPOT":
            t += hotspot_field(d)
        elif d.type == "PARTIAL_SHADING":
            t -= 4.0 * shading_mask(d)  # unlabelled distractor
        elif d.type == "SOILING":
            m, _ = soiling_mask(d)
            t += 1.5 * m  # unlabelled distractor
    return t.astype(np.float32)


def choose_defects(rng: np.random.Generator, normal: bool) -> list[DefectSpec]:
    defects: list[DefectSpec] = []
    if not normal:
        for _ in range(1 if rng.random() < 0.85 else 2):
            defects.append(sample_defect(rng, "HOTSPOT", "center"))
    if rng.random() < 0.3:  # distractors that must NOT be detected as hotspots
        defects.append(sample_defect(rng, str(rng.choice(["PARTIAL_SHADING", "SOILING"])), "center"))
    for side in ("left", "right"):
        if rng.random() < 0.12:
            defects.append(sample_defect(rng, "HOTSPOT", side))
    return defects


def render_thermal(rng: np.random.Generator, normal: bool | None = None) -> Sample:
    if normal is None:
        normal = rng.random() < 0.22
    defects = choose_defects(rng, normal)

    plane = (30.0 + 1.0 * ground_noise(rng)).astype(np.float32)
    rails = rail_mask()
    plane = plane * (1 - rails) + 32.0 * rails
    for p in PANELS:
        t = panel_temperature(rng, [d for d in defects if d.panel == p])
        x, y = panel_origin_px(p)
        plane[y : y + TEX_H, x : x + TEX_W] = t
    plane += rng.normal(0, 0.15, plane.shape).astype(np.float32)  # sensor noise (simulated)

    h, cam = camera_homography(rng)
    temp_img = project(plane, h)
    img = temperature_to_bgr(temp_img)
    labels = [
        Label(cls, THERMAL_CLASSES[cls], bbox, idx)
        for cls, bbox, idx in labels_for(defects, h, lambda d: 0 if d.type == "HOTSPOT" else None)
    ]
    return Sample(img, labels, defects, {"camera": cam, "normal": normal, "range_c": [THERMAL_MIN_C, THERMAL_MAX_C]})


__all__ = ["PLANE_SIZE", "place", "render_thermal", "temperature_to_bgr"]
