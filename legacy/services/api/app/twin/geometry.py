"""Plant layout geometry and mission route generation (docs/SIMULATION_SPEC.md §1-§2).

Pure functions - no database access - so they are easy to test and to mirror in the frontend.
"""

import math
import string
from dataclasses import dataclass

MODULE_WIDTH = 1.0
MODULE_LENGTH = 1.7
MODULE_THICKNESS = 0.04
TILT_DEG = 25.0
MODULE_HEIGHT = 1.2
COLUMN_PITCH = 1.1
ROW_PITCH = 4.0
CAPTURE_DISTANCE = 3.0
CAPTURE_FOV_DEG = 40.0
CAPTURE_SIZE_PX = 640
DEFAULT_ALTITUDE = 8.0
DEFAULT_SPEED = 4.0
METRES_PER_DEG_LAT = 111_320.0

ROW_LABELS = string.ascii_uppercase

_THETA = math.radians(TILT_DEG)
NORMAL = (0.0, math.cos(_THETA), math.sin(_THETA))
UP_SLOPE = (0.0, math.sin(_THETA), -math.cos(_THETA))

Vec3 = tuple[float, float, float]


def constants() -> dict[str, float]:
    return {
        "module_width": MODULE_WIDTH,
        "module_length": MODULE_LENGTH,
        "module_thickness": MODULE_THICKNESS,
        "tilt_deg": TILT_DEG,
        "module_height": MODULE_HEIGHT,
        "column_pitch": COLUMN_PITCH,
        "row_pitch": ROW_PITCH,
        "capture_distance": CAPTURE_DISTANCE,
        "capture_fov_deg": CAPTURE_FOV_DEG,
        "capture_size_px": CAPTURE_SIZE_PX,
    }


def panel_code(row_index: int, col_index: int) -> str:
    return f"PANEL-{ROW_LABELS[row_index]}{col_index + 1:02d}"


def panel_position(row_index: int, col_index: int, rows: int, cols: int) -> Vec3:
    x = (col_index - (cols - 1) / 2) * COLUMN_PITCH
    z = (row_index - (rows - 1) / 2) * ROW_PITCH
    return (round(x, 4), MODULE_HEIGHT, round(z, 4))


def home_position(rows: int, cols: int) -> Vec3:
    return (round(-((cols - 1) / 2 * COLUMN_PITCH + 6), 4), 0.0, round((rows - 1) / 2 * ROW_PITCH + 6, 4))


def uv_to_world(centre: Vec3, u: float, v: float) -> Vec3:
    du = (u - 0.5) * MODULE_WIDTH
    dv = (0.5 - v) * MODULE_LENGTH
    return (
        centre[0] + du,
        centre[1] + dv * UP_SLOPE[1],
        centre[2] + dv * UP_SLOPE[2],
    )


def offset_to_latlon(lat: float, lon: float, x: float, z: float) -> tuple[float, float]:
    """Scene X → east, scene Z → south (rows advance away from the north edge)."""
    d_lat = -z / METRES_PER_DEG_LAT
    d_lon = x / (METRES_PER_DEG_LAT * max(0.01, math.cos(math.radians(lat))))
    return lat + d_lat, lon + d_lon


@dataclass(frozen=True)
class PlannedWaypoint:
    kind: str
    position: Vec3
    look_at: Vec3 | None = None
    panel_key: tuple[int, int] | None = None  # (row_index, col_index)


def plan_route(
    rows: int, cols: int, row_indices: list[int], altitude: float, only: set[tuple[int, int]] | None = None
) -> list[PlannedWaypoint]:
    """Serpentine inspection route over the selected rows (spec §2); `only` limits it to these (row, col) panels."""
    home = home_position(rows, cols)
    wps = [
        PlannedWaypoint("HOME", home),
        PlannedWaypoint("TAKEOFF", (home[0], altitude, home[2])),
    ]
    for order, r in enumerate(sorted(row_indices)):
        columns = list(range(cols)) if order % 2 == 0 else list(range(cols - 1, -1, -1))
        if only is not None:
            columns = [c for c in columns if (r, c) in only]
            if not columns:
                continue
        first = panel_position(r, columns[0], rows, cols)
        wps.append(PlannedWaypoint("TRANSIT", (first[0], altitude, first[2])))
        for c in columns:
            centre = panel_position(r, c, rows, cols)
            pos = tuple(round(centre[i] + NORMAL[i] * CAPTURE_DISTANCE, 4) for i in range(3))
            wps.append(PlannedWaypoint("INSPECT", pos, centre, (r, c)))  # type: ignore[arg-type]
        last = panel_position(r, columns[-1], rows, cols)
        wps.append(PlannedWaypoint("TRANSIT", (last[0], altitude, last[2])))
    wps.append(PlannedWaypoint("RETURN", (home[0], altitude, home[2])))
    wps.append(PlannedWaypoint("LAND", home))
    return wps
