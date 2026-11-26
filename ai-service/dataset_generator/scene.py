"""Composes the drone-camera view: sand ground, mounting rails and three panels
(centre + partly visible neighbours) on a plane canvas, projected into a 640x640 image."""

import cv2
import numpy as np

from .common import (
    IMG_SIZE,
    PLANE_PX_PER_M,
    PLANE_SIZE,
    TEX_H,
    TEX_W,
    DefectSpec,
    camera_homography,
    panel_origin_px,
    project_mask_bbox,
    smooth_noise,
)
from .defects import label_mask

PANELS = ("left", "center", "right")


def place(texture_mask: np.ndarray, panel: str) -> np.ndarray:
    """Texture-space mask → plane-canvas mask."""
    out = np.zeros((PLANE_SIZE, PLANE_SIZE), texture_mask.dtype)
    x, y = panel_origin_px(panel)
    out[y : y + TEX_H, x : x + TEX_W] = texture_mask
    return out


def panel_coverage() -> np.ndarray:
    m = np.zeros((PLANE_SIZE, PLANE_SIZE), np.float32)
    for p in PANELS:
        x, y = panel_origin_px(p)
        m[y : y + TEX_H, x : x + TEX_W] = 1.0
    return m


def rail_mask() -> np.ndarray:
    """Two horizontal mounting rails behind the panels (visible in the gaps)."""
    m = np.zeros((PLANE_SIZE, PLANE_SIZE), np.float32)
    c = PLANE_SIZE // 2
    thick = int(0.05 * PLANE_PX_PER_M)
    for off in (-0.45, 0.45):
        y = int(c + off * PLANE_PX_PER_M)
        m[y - thick // 2 : y + thick // 2, :] = 1.0
    return m


def project(plane: np.ndarray, h: np.ndarray) -> np.ndarray:
    flags = cv2.INTER_LINEAR
    return cv2.warpPerspective(plane, h, (IMG_SIZE, IMG_SIZE), flags=flags, borderMode=cv2.BORDER_REFLECT)


def labels_for(defects: list[DefectSpec], h: np.ndarray, class_of) -> list[tuple[int, tuple[float, float, float, float], int]]:
    """(class_id, bbox_px, defect_index) for every labelled defect still mostly visible in the image."""
    out = []
    for i, d in enumerate(defects):
        cls = class_of(d)
        if cls is None:
            continue
        bbox = project_mask_bbox(place(label_mask(d).astype(np.uint8), d.panel), h)
        if bbox is not None:
            out.append((cls, bbox, i))
    return out


def ground_noise(rng: np.random.Generator) -> np.ndarray:
    return 0.7 * smooth_noise(rng, (PLANE_SIZE, PLANE_SIZE), 80) + 0.3 * smooth_noise(rng, (PLANE_SIZE, PLANE_SIZE), 12)


__all__ = ["PANELS", "camera_homography", "ground_noise", "labels_for", "panel_coverage", "place", "project", "rail_mask"]
