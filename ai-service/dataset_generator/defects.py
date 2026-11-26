"""Defect parameter sampling and texture-space masks (spec §4–§6).

Masks are float32 arrays of shape (TEX_H, TEX_W) in [0, 1], drawn deterministically from
``DefectSpec.seed``.
"""

import cv2
import numpy as np

from .common import TEX_H, TEX_W, DefectSpec, soft_mask

DEFECT_WEIGHTS = {"SOILING": 0.35, "HOTSPOT": 0.30, "PARTIAL_SHADING": 0.20, "SURFACE_DAMAGE": 0.15}


def sample_defect(rng: np.random.Generator, dtype: str, panel: str = "center") -> DefectSpec:
    seed = int(rng.integers(0, 2**31 - 1))
    if dtype == "SOILING":
        variant = "band" if rng.random() < 0.3 else "patch"
        return DefectSpec("SOILING", float(rng.uniform(0.25, 0.75)), float(rng.uniform(0.2, 0.8)),
                          float(rng.uniform(0.15, 0.35)), variant, seed=seed, panel=panel)
    if dtype == "PARTIAL_SHADING":
        edge = str(rng.choice(["left", "right", "top", "bottom"]))
        shape = "tri" if rng.random() < 0.5 else "quad"
        return DefectSpec("PARTIAL_SHADING", 0.5, 0.5, float(rng.uniform(0.2, 0.5)), f"{edge}-{shape}",
                          seed=seed, panel=panel)
    if dtype == "SURFACE_DAMAGE":
        return DefectSpec("SURFACE_DAMAGE", float(rng.uniform(0.2, 0.8)), float(rng.uniform(0.15, 0.85)),
                          float(rng.uniform(0.10, 0.35)), "impact", seed=seed, panel=panel)
    if dtype == "HOTSPOT":
        return DefectSpec("HOTSPOT", float(rng.uniform(0.12, 0.88)), float(rng.uniform(0.08, 0.92)),
                          float(rng.uniform(0.03, 0.08)), "gaussian", intensity=float(rng.uniform(15, 35)),
                          seed=seed, panel=panel)
    raise ValueError(dtype)


def soiling_mask(d: DefectSpec) -> tuple[np.ndarray, float]:
    """Returns (soft mask, alpha level)."""
    rng = np.random.default_rng(d.seed)
    m = np.zeros((TEX_H, TEX_W), np.float32)
    alpha = float(rng.uniform(0.35, 0.75))
    if d.variant == "band":
        height = min(0.3, d.size) * TEX_H
        top = int(TEX_H - height)
        pts = [(0, TEX_H), (0, top)]
        for x in np.linspace(0, TEX_W, 7):
            pts.append((int(x), int(top + rng.uniform(-0.25, 0.25) * height)))
        pts.append((TEX_W, TEX_H))
        cv2.fillPoly(m, [np.array(pts, np.int32)], 1.0)
    else:
        r = d.size * TEX_W
        for _ in range(int(rng.integers(3, 8))):
            cx = d.u * TEX_W + rng.uniform(-0.6, 0.6) * r
            cy = d.v * TEX_H + rng.uniform(-0.6, 0.6) * r
            ax = rng.uniform(0.3, 0.8) * r
            ay = rng.uniform(0.3, 0.8) * r
            cv2.ellipse(m, (int(cx), int(cy)), (max(2, int(ax)), max(2, int(ay))), float(rng.uniform(0, 180)), 0, 360, 1.0, -1)
    return np.clip(soft_mask(m, int(0.05 * TEX_W)), 0, 1), alpha


def shading_mask(d: DefectSpec) -> np.ndarray:
    rng = np.random.default_rng(d.seed)
    edge, shape = d.variant.split("-")
    cov = d.size
    w, h = TEX_W, TEX_H
    if edge in ("left", "right"):
        depth = cov * w * (2 if shape == "tri" else 1)
        x_in = depth if edge == "left" else w - depth
        x_edge = 0 if edge == "left" else w
        if shape == "tri":
            y_tip = rng.uniform(0.3, 0.7) * h
            pts = [(x_edge, 0), (x_edge, h), (x_in, y_tip)]
        else:
            j = rng.uniform(-0.15, 0.15) * w
            pts = [(x_edge, 0), (x_in + j, 0), (x_in - j, h), (x_edge, h)]
    else:
        depth = cov * h * (2 if shape == "tri" else 1)
        y_in = depth if edge == "top" else h - depth
        y_edge = 0 if edge == "top" else h
        if shape == "tri":
            x_tip = rng.uniform(0.3, 0.7) * w
            pts = [(0, y_edge), (w, y_edge), (x_tip, y_in)]
        else:
            j = rng.uniform(-0.15, 0.15) * h
            pts = [(0, y_edge), (0, y_in + j), (w, y_in - j), (w, y_edge)]
    m = np.zeros((h, w), np.float32)
    cv2.fillPoly(m, [np.array(pts, np.float32).round().astype(np.int32)], 1.0)
    return np.clip(soft_mask(m, int(0.04 * w)), 0, 1)


def damage_masks(d: DefectSpec) -> tuple[np.ndarray, np.ndarray]:
    """Returns (crack line mask, shatter blob mask), both hard-ish [0,1]."""
    rng = np.random.default_rng(d.seed)
    cracks = np.zeros((TEX_H, TEX_W), np.float32)
    cx, cy = d.u * TEX_W, d.v * TEX_H
    for _ in range(int(rng.integers(6, 13))):
        angle = rng.uniform(0, 2 * np.pi)
        length = rng.uniform(0.10, 0.35) * TEX_W * (d.size / 0.35 + 0.4) / 1.4
        x, y = cx, cy
        segs = int(rng.integers(3, 6))
        for _ in range(segs):
            angle += rng.uniform(-0.35, 0.35)
            nx, ny = x + np.cos(angle) * length / segs, y + np.sin(angle) * length / segs
            cv2.line(cracks, (int(x), int(y)), (int(nx), int(ny)), 1.0, int(rng.integers(1, 3)), cv2.LINE_AA)
            if rng.random() < 0.25:  # branch
                ba = angle + rng.choice([-1, 1]) * rng.uniform(0.5, 1.0)
                bl = length / segs * rng.uniform(0.4, 0.9)
                cv2.line(cracks, (int(nx), int(ny)), (int(nx + np.cos(ba) * bl), int(ny + np.sin(ba) * bl)), 1.0, 1, cv2.LINE_AA)
            x, y = nx, ny
    blob = np.zeros_like(cracks)
    r = 0.03 * TEX_W
    pts = [(cx + np.cos(a) * r * rng.uniform(0.6, 1.3), cy + np.sin(a) * r * rng.uniform(0.6, 1.3))
           for a in np.linspace(0, 2 * np.pi, 9, endpoint=False)]
    cv2.fillPoly(blob, [np.array(pts).round().astype(np.int32)], 1.0)
    return cracks, blob


def hotspot_field(d: DefectSpec) -> np.ndarray:
    """Temperature rise (°C) in texture space."""
    yy, xx = np.mgrid[0:TEX_H, 0:TEX_W].astype(np.float32)
    sigma = d.size * TEX_W
    dist2 = (xx - d.u * TEX_W) ** 2 + (yy - d.v * TEX_H) ** 2
    return (d.intensity or 20.0) * np.exp(-dist2 / (2 * sigma**2))


def label_mask(d: DefectSpec) -> np.ndarray:
    """Binary texture-space mask whose extent defines the ground-truth bounding box."""
    if d.type == "SOILING":
        m, alpha = soiling_mask(d)
        return (m * alpha) > 0.08
    if d.type == "PARTIAL_SHADING":
        return shading_mask(d) > 0.15
    if d.type == "SURFACE_DAMAGE":
        cracks, blob = damage_masks(d)
        return (cracks + blob) > 0.2
    if d.type == "HOTSPOT":
        return hotspot_field(d) > 0.2 * (d.intensity or 20.0)
    raise ValueError(d.type)
