"""Fixed simulated thermal scale shared with the simulator (packages/twin-core/src/three/inferno.ts).

SIMULATED: 25-75 C mapped linearly to OpenCV's inferno colormap; not radiometric camera data.
"""

import cv2
import numpy as np

THERMAL_MIN_C = 25.0
THERMAL_MAX_C = 75.0


def temperature_to_bgr(temp: np.ndarray) -> np.ndarray:
    idx = np.clip((temp - THERMAL_MIN_C) / (THERMAL_MAX_C - THERMAL_MIN_C) * 255.0, 0, 255).round().astype(np.uint8)
    return cv2.applyColorMap(idx, cv2.COLORMAP_INFERNO)
