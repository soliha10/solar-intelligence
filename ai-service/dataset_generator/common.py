"""Shared constants and helpers for the synthetic renderers (docs/SIMULATION_SPEC.md)."""

from dataclasses import asdict, dataclass, field

import cv2
import numpy as np

IMG_SIZE = 640

# Panel geometry (metres) — §1
MODULE_W = 1.0
MODULE_L = 1.7
COLUMN_PITCH = 1.1

# Capture framing — §3: centre panel ~46 % of width, ~78 % of height.
BASE_PX_PER_M = 0.46 * IMG_SIZE / MODULE_W  # ≈ 294 px per metre on the panel plane

# Plane canvas used before projecting into the camera image.
PLANE_PX_PER_M = 320
PLANE_HALF_EXTENT_M = 1.9
PLANE_SIZE = int(2 * PLANE_HALF_EXTENT_M * PLANE_PX_PER_M)  # 1216

# Panel texture resolution (aspect 1 : 1.7) — §4
TEX_W = int(MODULE_W * PLANE_PX_PER_M)  # 320
TEX_H = int(MODULE_L * PLANE_PX_PER_M)  # 544

RGB_CLASSES = ["soiling", "partial_shading", "surface_damage"]
THERMAL_CLASSES = ["hotspot"]
CLASS_OF_TYPE = {"SOILING": 0, "PARTIAL_SHADING": 1, "SURFACE_DAMAGE": 2}

# Thermal colormap range — §5
THERMAL_MIN_C = 25.0
THERMAL_MAX_C = 75.0


def hex_bgr(hex_colour: str) -> np.ndarray:
    h = hex_colour.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) for i in (0, 2, 4))
    return np.array([b, g, r], dtype=np.float32)


COLOURS = {
    "frame": hex_bgr("#C8CDD5"),
    "cell": hex_bgr("#1B2A4A"),
    "cell_gap": hex_bgr("#2E4270"),
    "busbar": hex_bgr("#3B5078"),
    "ground": hex_bgr("#B9A27A"),
    "structure": hex_bgr("#7A808A"),
    "dust": hex_bgr("#A08660"),
    "crack": hex_bgr("#DCE3EE"),
    "shatter": hex_bgr("#7F93B5"),
}


@dataclass
class DefectSpec:
    """Ground-truth parameters of one drawn defect (panel UV coordinates, spec §6)."""

    type: str
    u: float
    v: float
    size: float
    variant: str = "patch"
    intensity: float | None = None
    seed: int = 0
    panel: str = "center"  # center | left | right

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class Label:
    class_id: int
    class_name: str
    bbox_px: tuple[float, float, float, float]  # x0, y0, x1, y1 in image pixels
    defect_index: int

    def yolo_line(self, w: int = IMG_SIZE, h: int = IMG_SIZE) -> str:
        x0, y0, x1, y1 = self.bbox_px
        cx, cy = (x0 + x1) / 2 / w, (y0 + y1) / 2 / h
        bw, bh = (x1 - x0) / w, (y1 - y0) / h
        return f"{self.class_id} {cx:.6f} {cy:.6f} {bw:.6f} {bh:.6f}"


@dataclass
class Sample:
    image: np.ndarray  # BGR uint8
    labels: list[Label]
    defects: list[DefectSpec]
    params: dict = field(default_factory=dict)


def smooth_noise(rng: np.random.Generator, shape: tuple[int, int], scale: int) -> np.ndarray:
    """Low-frequency noise in roughly [-1, 1]."""
    small = rng.standard_normal((max(2, shape[0] // scale), max(2, shape[1] // scale))).astype(np.float32)
    big = cv2.resize(small, (shape[1], shape[0]), interpolation=cv2.INTER_CUBIC)
    return big / (np.abs(big).max() + 1e-6)


def soft_mask(mask: np.ndarray, blur_px: int) -> np.ndarray:
    k = max(3, blur_px | 1)
    return cv2.GaussianBlur(mask.astype(np.float32), (k, k), 0)


# --- Camera projection ---------------------------------------------------------------


def camera_homography(rng: np.random.Generator) -> tuple[np.ndarray, dict]:
    """Homography from plane-canvas pixels to the 640x640 camera image.

    Base mapping places the centre panel per §3; randomisation (scale ±12 %, rotation ±6°,
    small translation, mild perspective) covers rendering differences in the simulator.
    """
    scale = BASE_PX_PER_M / PLANE_PX_PER_M * rng.uniform(0.88, 1.12)
    angle = np.deg2rad(rng.uniform(-6, 6))
    tx, ty = rng.uniform(-0.03, 0.03, size=2) * IMG_SIZE
    c = PLANE_SIZE / 2
    # plane centre → origin, scale+rotate, → image centre
    t1 = np.array([[1, 0, -c], [0, 1, -c], [0, 0, 1]], dtype=np.float64)
    rs = np.array(
        [[scale * np.cos(angle), -scale * np.sin(angle), 0], [scale * np.sin(angle), scale * np.cos(angle), 0], [0, 0, 1]]
    )
    t2 = np.array([[1, 0, IMG_SIZE / 2 + tx], [0, 1, IMG_SIZE / 2 + ty], [0, 0, 1]])
    h = t2 @ rs @ t1
    # mild perspective (keystone) applied in image space
    px, py = rng.uniform(-1.0e-4, 1.0e-4, size=2)
    persp = np.array([[1, 0, 0], [0, 1, 0], [px, py, 1]])
    centre = np.array([[1, 0, -IMG_SIZE / 2], [0, 1, -IMG_SIZE / 2], [0, 0, 1]])
    h = np.linalg.inv(centre) @ persp @ centre @ h
    params = {"scale": float(scale * PLANE_PX_PER_M / BASE_PX_PER_M), "rotation_deg": float(np.rad2deg(angle)),
              "translate_px": [float(tx), float(ty)], "perspective": [float(px), float(py)]}
    return h, params


def project_mask_bbox(mask: np.ndarray, h: np.ndarray, min_visible: float = 0.5) -> tuple[float, float, float, float] | None:
    """Axis-aligned image bbox of a plane-canvas mask after projection; None if mostly outside."""
    ys, xs = np.nonzero(mask)
    if xs.size == 0:
        return None
    if xs.size > 20000:  # subsample for speed; extents stay accurate
        idx = np.linspace(0, xs.size - 1, 20000).astype(int)
        xs, ys = xs[idx], ys[idx]
    pts = np.stack([xs, ys], axis=1).astype(np.float32).reshape(-1, 1, 2)
    proj = cv2.perspectiveTransform(pts, h).reshape(-1, 2)
    inside = (proj[:, 0] >= 0) & (proj[:, 0] < IMG_SIZE) & (proj[:, 1] >= 0) & (proj[:, 1] < IMG_SIZE)
    if inside.mean() < min_visible:
        return None
    p = proj[inside]
    x0, y0 = p.min(axis=0)
    x1, y1 = p.max(axis=0)
    pad = 0.02 * (BASE_PX_PER_M * MODULE_W)  # 2 % padding (of panel width)
    x0, y0 = max(0.0, x0 - pad), max(0.0, y0 - pad)
    x1, y1 = min(IMG_SIZE - 1.0, x1 + pad), min(IMG_SIZE - 1.0, y1 + pad)
    if x1 - x0 < 3 or y1 - y0 < 3:
        return None
    return float(x0), float(y0), float(x1), float(y1)


def panel_origin_px(panel: str) -> tuple[int, int]:
    """Top-left corner (plane canvas px) of the centre / left / right panel texture."""
    c = PLANE_SIZE / 2
    dx = {"center": 0.0, "left": -COLUMN_PITCH, "right": COLUMN_PITCH}[panel]
    x = c + dx * PLANE_PX_PER_M - TEX_W / 2
    y = c - TEX_H / 2
    return int(round(x)), int(round(y))
