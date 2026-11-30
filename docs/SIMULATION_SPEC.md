# Simulation & integration contract

Single source of truth shared by the **Three.js digital twin / drone camera** (frontend), the
**synthetic dataset generator** (ai-service) and the **backend**. The model is trained on images
from the Python generator and must work on images captured from the Three.js scene, so both
renderers MUST follow the appearance rules below. Everything described here is **simulated**.

Units: metres, degrees Celsius (simulated), pixels. Scene axes: **Y up**, rows run along **X**,
row index increases along **+Z**.

## 1. Plant layout geometry (backend computes, frontend renders)

| Constant | Value |
|---|---|
| Module width `W` (along X) | 1.0 |
| Module length `L` (along slope) | 1.7 |
| Module thickness | 0.04 |
| Tilt `θ` | 25° - top edge raised toward **−Z**, module faces **+Z** and up |
| Module centre height | 1.2 |
| Column pitch | 1.1 (gap 0.1) |
| Row pitch | 4.0 |

Panel centre for row index `r` (0-based, label `A`, `B`, …) and column `c` (0-based):

```
x = (c - (N - 1) / 2) * 1.1
y = 1.2
z = (r - (R - 1) / 2) * 4.0
```

* Panel code: `PANEL-{rowLabel}{col+1:02d}` → `PANEL-A01`, `PANEL-B12`. Unique per plant.
* Surface normal `n = (0, cos θ, sin θ)`; up-slope unit vector `s = (0, sin θ, −cos θ)`.
* Panel local UV: `u` ∈ [0,1] left→right along +X; `v` ∈ [0,1] **top (up-slope edge) → bottom**.
  World point of (u,v): `centre + (u − 0.5)·W·(1,0,0) + (0.5 − v)·L·s`.
* Drone home pad: `x = −((N − 1)/2 · 1.1 + 6)`, `y = 0`, `z = (R − 1)/2 · 4.0 + 6`.
* Limits: 1 ≤ R ≤ 26, 1 ≤ N ≤ 40.

## 2. Mission waypoints (backend generates)

Kinds: `HOME`, `TAKEOFF`, `TRANSIT`, `INSPECT`, `RETURN`, `LAND`. Default cruise altitude
8 m, speed 4 m/s, capture distance `D = 3.0`.

1. `HOME` (pad, y=0) → `TAKEOFF` (pad, y=altitude)
2. For each selected row (serpentine: even rows left→right, odd rows right→left):
   `TRANSIT` above the row's first panel at cruise altitude, then one `INSPECT` per panel at
   `position = centre + n·D` with `look_at = centre`, then `TRANSIT` back up to altitude.
3. `RETURN` (pad, altitude) → `LAND` (pad, y=0)

## 3. Capture camera (frontend)

* PerspectiveCamera, **vertical FOV 40°, aspect 1, 640×640 px**, at the `INSPECT` waypoint
  position, looking at the panel centre, **camera up = `s`** (panel long axis is vertical in
  the image, top edge of the image = up-slope edge, v=0).
* Result: centre panel spans roughly x ∈ [0.27, 0.73], y ∈ [0.11, 0.89] of the image; neighbouring
  panels are partly visible at the left/right edges; ground fills the rest.
* For every capture the frontend projects the 4 panel corners and sends the axis-aligned
  **`panel_bbox` = [x0, y0, x1, y1] in image pixels**. The backend keeps only detections whose
  box centre lies inside `panel_bbox` and maps the centre to panel UV for marker placement:
  `u = (cx − x0)/(x1 − x0)`, `v = (cy − y0)/(y1 − y0)`.
* Two renders per waypoint: **RGB** (lit scene) and **THERMAL** (thermal materials, unlit). JPEG q=0.92.

## 4. RGB appearance

Panel texture aspect 1 : 1.7 (e.g. 256 × 435 px).

| Element | Spec |
|---|---|
| Frame | 3 % border, `#C8CDD5` |
| Cells | 6 columns × 10 rows, fill `#1B2A4A`, cell gaps `#2E4270` (~1 % of width) |
| Busbars | 2 thin vertical lines per cell, `#3B5078` |
| Per-panel variation | brightness ±6 % (deterministic from panel seed) |
| Ground | sand `#B9A27A` with low-frequency noise ±10 % |
| Structures (legs, rails) | `#7A808A` |

Defects (drawn into the panel texture; parameters in §6):

* **SOILING** - 3-7 soft-edged ellipses of `#A08660`, alpha 0.35-0.75, clustered around
  (u, v) within radius `size` (0.15-0.35 of width); variant `band`: a soft band along the
  bottom edge (v > 0.7) of height `size`.
* **PARTIAL_SHADING** - darkening multiplier 0.35 inside a soft-edged polygon (triangle or quad)
  attached to one panel edge, covering 20-50 % of the panel.
* **SURFACE_DAMAGE** - impact point (u, v); 6-12 crack polylines radiating from it, length
  0.10-0.35 of width, colour `#DCE3EE`, 1-2 px; a lighter shattered blob `#7F93B5` of radius ≈ 0.03.
* Bounding box (ground truth) = extent of the drawing + 2 % padding.

## 5. Thermal appearance (simulated - not radiometric)

Temperature field in °C, mapped with a **fixed range 25-75 °C** to the **inferno** colormap
(OpenCV `COLORMAP_INFERNO`; the 256-entry LUT is in `packages/twin-core/src/three/inferno.ts`).
Thermal renders are **unlit** (colour = colormap(temperature)).

| Element | Temperature |
|---|---|
| Panel base | 38 ± 1.0 (per panel) + smooth noise σ ≈ 0.4 |
| Frame | 34 |
| Ground | 30 + noise ±1 |
| Structures | 32 |
| HOTSPOT | `+A·exp(−d²/2σ²)`, A = 15-35, σ = 0.03-0.08 of width, centred on (u, v) |
| PARTIAL_SHADING region | −4 (cooler, soft edge) - not labelled |
| SOILING region | +1.5 - not labelled |
| SURFACE_DAMAGE | no thermal signature in this simulation |

Measured values derived from these images (e.g. hotspot ΔT) are **simulated measurements**.

## 6. Simulated ground truth (backend seeds per panel)

`solar_panels.sim_condition` (JSON), deterministic from `plant.sim_seed` and panel code:

```json
{ "defects": [ { "type": "HOTSPOT", "u": 0.42, "v": 0.31, "size": 0.05, "intensity": 24.0,
                 "variant": "patch", "seed": 918273 } ] }
```

`type` ∈ `SOILING | PARTIAL_SHADING | SURFACE_DAMAGE | HOTSPOT`. Default defect rate 18 %,
weights SOILING 0.35, HOTSPOT 0.30, PARTIAL_SHADING 0.20, SURFACE_DAMAGE 0.15. The frontend
draws textures from these parameters with a seeded PRNG (mulberry32(seed)). Ground truth is
**never sent to the AI service** - the model only sees pixels. It is exposed only via the
labelled "simulation ground truth" debug view and used to compute in-simulation agreement.

## 7. AI service API (ai-service, default `http://localhost:8100`)

| Method | Path | Notes |
|---|---|---|
| GET | `/health` | `{status, models: {rgb: {loaded, path}, thermal: {...}}}` |
| GET | `/models` | `[{name, modality, version, classes, imgsz, trained_at, dataset, synthetic: true, weights_path}]` |
| GET | `/metrics` | `{rgb: {...}, thermal: {...}}` from real validation runs (404 if not evaluated) |
| POST | `/detect` | multipart `file`, form `modality` = `rgb`/`thermal`, optional `conf` (default 0.35) |

`/detect` response:

```json
{ "model": {"name": "yolov8n-rgb-synthetic", "version": "…"}, "modality": "rgb",
  "image_size": [640, 640], "inference_ms": 41.2,
  "detections": [ { "class_name": "soiling", "class_id": 0, "confidence": 0.87,
                    "bbox": [x0, y0, x1, y1],
                    "measurements": {"area_px": 5120, "max_temp_c": null, "median_temp_c": null} } ] }
```

Classes - RGB model: `0 soiling, 1 partial_shading, 2 surface_damage`; thermal model:
`0 hotspot`. "Normal" is represented by images with empty label files. Thermal measurements:
`max_temp_c` inside the box and `median_temp_c` of the whole image, recovered by inverting the
fixed inferno colormap (simulated values).

## 8. Backend contract used by the frontend (prefix `/api/v1`)

* `GET /plants/{id}/twin` → `{plant, layout: {rows, panels_per_row, row_labels, constants}, home, panels: [Panel], drone, active_mission}`
* `GET /plants/{id}/panels`, `GET /panels/{id}` (incl. defects & inspection history)
* `POST /missions` `{plant_id, rows?: ["A","B"], altitude?, speed?}` → mission with waypoints
* `POST /missions/{id}/start|pause|resume|stop|return-home|complete|restart`
* `POST /missions/{id}/telemetry` `{waypoint_seq, position:[x,y,z], heading_deg, altitude, speed, battery_pct, scanned_panels}`
* `POST /missions/{id}/captures` multipart: `waypoint_id`, `rgb` (jpeg), `thermal` (jpeg),
  `panel_bbox` (`"x0,y0,x1,y1"`), optional `meta` (JSON). Idempotent per waypoint.
* Event channels `plants/{id}` and `missions/{id}` (formerly WebSocket `/api/v1/ws/...?token=JWT`; in the browser version they are served by the backend SharedWorker, `packages/mock-server`).

Panel JSON: `{id, code, row_label, row_index, col_index, position:[x,y,z], inspection_status
(NOT_INSPECTED|INSPECTED), condition (NOT_INSPECTED|NORMAL|LOW|MEDIUM|HIGH|CRITICAL),
last_inspected_at, open_defects, sim_condition}`.

WebSocket messages: `{"type": "...", "ts": "...", "data": {...}}` with types
`mission.status`, `mission.telemetry`, `capture.processed`, `capture.failed`, `defect.created`,
`panel.updated`.

Colours in the twin: NOT_INSPECTED gray `#6B7280`, NORMAL green `#22C55E`, MEDIUM/LOW yellow
`#EAB308` (LOW may use a lighter yellow), HIGH orange `#F97316`, CRITICAL red `#EF4444`.
