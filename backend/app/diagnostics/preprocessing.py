"""OpenCV preprocessing helpers shared by diagnostics providers.

These are conventional image-processing utilities, not learned models.
"""

import cv2
import numpy as np


def decode_image(data: bytes) -> np.ndarray:
    array = np.frombuffer(data, dtype=np.uint8)
    image = cv2.imdecode(array, cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Image could not be decoded")
    return image


def to_normalized_gray(image: np.ndarray) -> np.ndarray:
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    gray = cv2.GaussianBlur(gray, (5, 5), 0)
    return cv2.normalize(gray, None, 0, 255, cv2.NORM_MINMAX)


def brightest_region(gray: np.ndarray, percentile: float = 99.0) -> dict[str, int] | None:
    """Bounding box of the largest connected region above the given intensity percentile.

    On a pseudo-coloured thermal image this approximates the warmest area. It is
    a simple heuristic used to place demo bounding boxes, not a calibrated
    temperature measurement (radiometric data is not interpreted).
    """
    threshold = float(np.percentile(gray, percentile))
    if threshold <= float(gray.min()):
        return None
    _, mask = cv2.threshold(gray, threshold, 255, cv2.THRESH_BINARY)
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return None
    # Prefer the region containing the hottest pixel; fall back to the largest region.
    _, _, _, peak = cv2.minMaxLoc(gray)
    containing = [c for c in contours if cv2.pointPolygonTest(c, (float(peak[0]), float(peak[1])), False) >= 0]
    x, y, w, h = cv2.boundingRect(containing[0] if containing else max(contours, key=cv2.contourArea))
    pad = max(4, int(0.15 * max(w, h)))
    height, width = gray.shape[:2]
    x0, y0 = max(0, x - pad), max(0, y - pad)
    x1, y1 = min(width, x + w + pad), min(height, y + h + pad)
    return {"x": x0, "y": y0, "width": max(1, x1 - x0), "height": max(1, y1 - y0)}


def grid_cell(width: int, height: int, index: int, rows: int = 3, cols: int = 4) -> dict[str, int]:
    """Deterministic grid cell used as a placeholder region."""
    index %= rows * cols
    r, c = divmod(index, cols)
    cw, ch = width // cols, height // rows
    return {"x": c * cw, "y": r * ch, "width": max(1, cw), "height": max(1, ch)}
