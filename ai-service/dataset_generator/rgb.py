"""Synthetic RGB renderer (spec §4)."""

import cv2
import numpy as np

from .common import (
    CLASS_OF_TYPE,
    COLOURS,
    PLANE_SIZE,
    RGB_CLASSES,
    TEX_H,
    TEX_W,
    DefectSpec,
    Label,
    Sample,
    camera_homography,
    panel_origin_px,
)
from .defects import DEFECT_WEIGHTS, damage_masks, sample_defect, shading_mask, soiling_mask
from .scene import PANELS, ground_noise, labels_for, panel_coverage, place, project, rail_mask

RGB_TYPES = ["SOILING", "PARTIAL_SHADING", "SURFACE_DAMAGE"]
_W = np.array([DEFECT_WEIGHTS[t] for t in RGB_TYPES])
RGB_WEIGHTS = _W / _W.sum()


def base_panel_texture(brightness: float) -> np.ndarray:
    """Frame, 6x10 cells, gaps and busbars — BGR float32 in [0, 255]."""
    tex = np.empty((TEX_H, TEX_W, 3), np.float32)
    tex[:] = COLOURS["frame"]
    border = int(round(0.03 * TEX_W))
    x0, y0, x1, y1 = border, border, TEX_W - border, TEX_H - border
    tex[y0:y1, x0:x1] = COLOURS["cell_gap"]
    gap = max(1, int(round(0.01 * TEX_W)))
    cw = (x1 - x0 - gap * 7) / 6
    ch = (y1 - y0 - gap * 11) / 10
    for r in range(10):
        for c in range(6):
            cx0 = int(x0 + gap + c * (cw + gap))
            cy0 = int(y0 + gap + r * (ch + gap))
            cx1, cy1 = int(cx0 + cw), int(cy0 + ch)
            tex[cy0:cy1, cx0:cx1] = COLOURS["cell"]
            for k in (1, 2):
                bx = int(cx0 + k * cw / 3)
                tex[cy0:cy1, bx : bx + 1] = COLOURS["busbar"]
    return tex * brightness


def apply_rgb_defect(tex: np.ndarray, d: DefectSpec) -> None:
    if d.type == "SOILING":
        m, alpha = soiling_mask(d)
        a = (m * alpha)[..., None]
        tex[:] = tex * (1 - a) + COLOURS["dust"] * a
    elif d.type == "PARTIAL_SHADING":
        m = shading_mask(d)[..., None]
        tex[:] = tex * (1 - 0.65 * m)
    elif d.type == "SURFACE_DAMAGE":
        cracks, blob = damage_masks(d)
        tex[:] = tex * (1 - blob[..., None]) + COLOURS["shatter"] * blob[..., None]
        tex[:] = tex * (1 - cracks[..., None]) + COLOURS["crack"] * cracks[..., None]
    # HOTSPOT has no visible RGB signature.


def choose_defects(rng: np.random.Generator, normal: bool) -> list[DefectSpec]:
    defects: list[DefectSpec] = []
    if not normal:
        for _ in range(1 if rng.random() < 0.85 else 2):
            defects.append(sample_defect(rng, str(rng.choice(RGB_TYPES, p=RGB_WEIGHTS)), "center"))
    for side in ("left", "right"):
        if rng.random() < 0.15:
            defects.append(sample_defect(rng, str(rng.choice(RGB_TYPES, p=RGB_WEIGHTS)), side))
    return defects


def render_rgb(rng: np.random.Generator, normal: bool | None = None) -> Sample:
    if normal is None:
        normal = rng.random() < 0.22
    defects = choose_defects(rng, normal)

    # Ground
    plane = np.empty((PLANE_SIZE, PLANE_SIZE, 3), np.float32)
    plane[:] = COLOURS["ground"]
    plane *= (1 + 0.10 * ground_noise(rng))[..., None]
    plane += rng.normal(0, 4, plane.shape[:2])[..., None]
    # Panel shadow band on the ground (offset below the row), sometimes
    if rng.random() < 0.5:
        shadow = np.zeros(plane.shape[:2], np.float32)
        off = int(rng.uniform(0.9, 1.2) * TEX_H / 2)
        c = plane.shape[0] // 2
        shadow[c + off - 40 : c + off + int(rng.uniform(30, 90)), :] = 1
        shadow = cv2.GaussianBlur(shadow, (31, 31), 0)
        plane *= (1 - 0.35 * shadow)[..., None]
    rails = rail_mask()[..., None]
    plane = plane * (1 - rails) + COLOURS["structure"] * rails

    # Panels
    for p in PANELS:
        tex = base_panel_texture(float(rng.uniform(0.94, 1.06)))
        for d in defects:
            if d.panel == p:
                apply_rgb_defect(tex, d)
        cov = place(np.ones((TEX_H, TEX_W), np.float32), p)
        tex_plane = np.zeros_like(plane)
        x, y = panel_origin_px(p)
        tex_plane[y : y + TEX_H, x : x + TEX_W] = tex
        plane = plane * (1 - cov[..., None]) + tex_plane * cov[..., None]

    # Sky reflection / specular gradient across the panel surfaces
    cov_all = panel_coverage()
    gy, gx = np.mgrid[0 : plane.shape[0], 0 : plane.shape[1]].astype(np.float32) / plane.shape[0]
    ang = rng.uniform(0, 2 * np.pi)
    grad = (np.cos(ang) * gx + np.sin(ang) * gy)
    grad = (grad - grad.min()) / (grad.max() - grad.min() + 1e-6)
    plane += (rng.uniform(0, 40) * grad * cov_all)[..., None]

    h, cam = camera_homography(rng)
    img = project(np.clip(plane, 0, 255), h).astype(np.uint8)
    labels = [
        Label(cls, RGB_CLASSES[cls], bbox, idx)
        for cls, bbox, idx in labels_for(defects, h, lambda d: CLASS_OF_TYPE.get(d.type))
    ]
    return Sample(img, labels, defects, {"camera": cam, "normal": normal})
