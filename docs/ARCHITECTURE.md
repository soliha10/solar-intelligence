# Architecture

```
┌──────────────────────────── Browser (React + R3F) ────────────────────────────┐
│ 3D Digital Twin ── SimulatedDroneController ── CaptureRig (offscreen RGB+thermal)│
│        ▲  Zustand store ◀── WebSocket (plants/{id}, missions/{id})              │
└────────┼──────────────────────────────┬──────────────────────────────────────────┘
         │ REST /api/v1                 │ captures (JPEG ×2 + panel_bbox), telemetry
         ▼                              ▼
┌──────────────────────── FastAPI backend ────────────────────────┐      ┌───────────── ai-service ─────────────┐
│ missions · twin · captures · defects · maintenance · reports      │ HTTP │ FastAPI /detect /models /metrics     │
│ severity rules · WebSocket broadcaster (after-commit) · RBAC      │─────▶│ YOLOv8n RGB model · YOLOv8n thermal  │
└───────────────┬───────────────────────────────┬───────────────────┘      │ trained on synthetic data only       │
                ▼                               ▼                          └──────────────────────────────────────┘
       PostgreSQL 16 + PostGIS           Local storage (captures, uploads, reports)
```

The end-to-end flow (the core product):

**Simulated drone → synthetic camera capture → AI detection → backend → PostgreSQL → WebSocket →
3D twin update → maintenance task → PDF report.**

1. `POST /missions` generates waypoints server-side (`app/twin/geometry.py`, spec §2).
2. `POST /missions/{id}/start` sets RUNNING, creates the mission's inspection, and broadcasts
   `mission.status`. The browser's `MissionRunner` drives a `SimulatedDroneController` from that status.
3. At each INSPECT waypoint the browser renders two 640×640 offscreen frames from the actual Three.js
   scene: an RGB pass (lit) and a thermal pass (unlit, simulated temperature colormap). It then uploads
   them with the projected `panel_bbox`, with retry and idempotency per waypoint.
4. The backend stores the images and calls **ai-service** for each modality, with retry and backoff.
   It keeps only detections centred on the target panel, maps them to panel UV, derives severity from
   documented rules, and upserts defects (unique per inspection, panel and type). It then updates panel
   condition, waypoint status and mission counters. All of this happens in one transaction.
5. After commit it emits `capture.processed`, `defect.created` and `panel.updated`. Each event is
   also persisted as a `system_events` row. The twin recolours the panel and drops a marker at the
   detection's UV position, with no page reload.
6. Defects feed maintenance tasks. Completing a task resolves the defect, the panel condition is
   recomputed, and `panel.updated` is broadcast.
7. The PDF report includes mission, drone, coverage, defects, capture images with boxes, and the
   synthetic-data disclaimer.

## Backend (`backend/app`)

| Layer | Folder | Responsibility |
|---|---|---|
| API | `api/v1/*.py` | HTTP/WS concerns, auth & RBAC dependencies |
| Services | `services/*.py` | Business rules: missions state machine, capture pipeline, severity, twin, maintenance |
| Twin | `twin/geometry.py`, `twin/simulation.py` | Pure layout/route maths and deterministic simulated ground truth |
| Realtime | `websocket/events.py` | `emit()` → persisted SystemEvent + broadcast after commit |
| AI client | `services/ai_client.py` | HTTP client to ai-service (retries); the backend never loads model code |
| Models / schemas | `models/`, `schemas/` | SQLAlchemy 2 + GeoAlchemy2 / Pydantic contracts |
| Reports | `reports/pdf.py` | ReportLab rendering from a context dataclass |

Mission state machine: `PLANNED → RUNNING ⇄ PAUSED`, `RUNNING|PAUSED → RETURNING`,
`RUNNING|RETURNING → COMPLETED`, `RUNNING|PAUSED|RETURNING → ABORTED`, terminal → `restart`
(clone as a new PLANNED mission). Only one active mission per plant.

The WebSocket broadcaster is in-process. Run a single API worker, or replace `Broadcaster` with
Redis or Postgres LISTEN/NOTIFY; `emit()` stays the same.

## ai-service (`ai-service/`)

Independent FastAPI service holding the models. The data generator, training, evaluation and
inference live there (see `docs/AI_MODEL.md`). Replacing the synthetic-trained models with
real-world models only requires serving the same `/detect` contract (`docs/SIMULATION_SPEC.md` §7).

## Frontend (`frontend/src`)

| Folder | Contents |
|---|---|
| `three/` | Procedural farm, panels (instanced), textures (RGB + thermal per spec), drone model, overlays, capture rig |
| `drone/` | `DroneController` interface, `SimulatedDroneController` (pure TS), `MissionRunner`, capture/upload queue, `MavlinkDroneController` stub |
| `store/` | Zustand twin store with `applyEvent()` for WebSocket events |
| `features/twin`, `pages/TwinPage.tsx` | Central digital-twin page: mission controls, telemetry HUD, capture feed, panel details |
| `features/missions`, `pages/Missions*` | Mission planning, list, detail (route map, waypoints, captures) |
| `features/ai`, `pages/AIDiagnosticsPage.tsx` | Captured images (RGB/thermal tabs) with boxes, model info, real evaluation metrics |
| other `features/*` | Plants, inspections, defects, maintenance, reports, dashboard, GIS map |

## Shared contract

`docs/SIMULATION_SPEC.md` is the single source of truth for geometry, camera framing, RGB/thermal
appearance, the AI API and backend events. Both renderers (Three.js and the Python dataset
generator) follow it so the model transfers from training data to in-simulation captures.

## Not implemented (by design)

Real drone control (PX4/MAVLink plan in `docs/DRONE_INTEGRATION.md`), SCADA, predictive analytics,
Smart Hangar, multi-worker WebSocket fan-out, S3 storage, and real-world model validation.
