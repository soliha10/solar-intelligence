# Architecture

> **Current setup (browser version).** The backend now runs in the browser: `packages/mock-server`
> is a TypeScript port of the FastAPI service below, hosted in a SharedWorker (`/si-mock-worker.js`)
> that every tab of `http://localhost:5180` shares. REST calls go through an axios adapter
> (`packages/twin-core/src/services/http.ts`) and the WebSocket channels are replaced by the worker's
> event channels with the same names and payloads. State and files (captures, uploads, PDFs) live in
> IndexedDB. The YOLO26 service is replaced by a simulated detector that derives detections from the
> panels' simulated ground truth. The dashboard is served at `/`, the drone simulator at `/sim/`.
> The diagram and tables below describe the same data flow; read "API" as the worker and "WS" as an
> event channel. The former server code is kept in `legacy/`.

Two separate web apps share one API. They exchange data only through REST and WebSocket, with
the payloads defined in `packages/contracts`.

```
┌──────── apps/dashboard (:5173) ────────┐            ┌──────── apps/drone-sim (:5174) ─────────┐
│ KPI · GIS · defects · O&M · reports     │            │ 3D twin (pilot) · SimulatedDroneController│
│ 3D twin in OBSERVER mode (telemetry)    │            │ CaptureRig: offscreen RGB + thermal       │
│ plans missions, never flies the drone   │            │ Smart Hangar: auto take-off on assignment │
└───────┬───────────────────▲─────────────┘            └──────┬───────────────────▲───────────────┘
        │ POST /missions    │ WS plants/{id}, missions/{id}    │ start, telemetry, │ WS drone-sim,
        ▼                   │                                  ▼ captures          │ plants/{id}
┌──────────────────────────────── services/api (FastAPI) ─────────────────────────────────┐   ┌── services/ai ──┐
│ missions · twin · captures · defects · auto O&M tasks · SCADA anomalies · reports · RBAC │──▶│ /detect (YOLO)  │
│ emit() -> system_events + WebSocket broadcast after commit                              │   └─────────────────┘
└───────────────┬──────────────────────────────▲──────────────────────────────────────────┘
                ▼                              │ POST /scada/anomaly
        PostgreSQL 16 + PostGIS         services/mock (simulated SCADA feed)
```

Shared code: `packages/twin-core` (3D scene, controller, store, API client) and
`packages/contracts` (types + JSON Schema). The apps never import each other.

## Data exchange

| # | From -> to | Message | Channel |
|---|---|---|---|
| 1 | Dashboard -> API | `POST /missions` | REST |
| 2 | API -> drone-sim, dashboard | `mission.assigned` (mission + waypoints) | `drone-sim`, `plants/{id}` |
| 3 | drone-sim -> API | `POST /missions/{id}/start` after the hangar opens (2,5 s) | REST |
| 4 | API -> all | `mission.status` | `drone-sim`, `plants/{id}`, `missions/{id}` |
| 5 | drone-sim -> API | `POST /missions/{id}/telemetry` (1 Hz) | REST |
| 6 | API -> dashboard | `mission.telemetry` (drone mirrored in observer mode) | `missions/{id}` |
| 7 | drone-sim -> API | `POST /missions/{id}/captures` (RGB + IR JPEG, panel bbox) | REST |
| 8 | API -> AI | `POST /detect` per modality | HTTP |
| 9 | API -> both apps | `capture.processed`, `defect.created`, `task.created` (CRITICAL/HIGH), `panel.updated` | `plants/{id}`, `missions/{id}` |
| 10 | SCADA mock -> API | `POST /scada/anomaly` -> `scada.anomaly` + automatic mission (back to step 2) | REST, `plants/{id}` |

Commands from the dashboard (pause, return home, stop) change the mission status in the API; the
drone simulator obeys `mission.status`. The API is the source of truth for mission state.

Auth: the drone simulator signs in with the `drone-sim@solar-intelligence.demo` service account
(DRONE_OPERATOR role). `/ws/drone-sim` accepts only accounts allowed to run missions.

Verified by `services/api/tests/test_contracts.py` (every emitted event matches the JSON Schema and
goes to the documented channels) and `e2e/mission-flow.mjs` (two browser contexts, full flow; both now in `legacy/`, the browser version is covered by `packages/mock-server` tests).

## Demo data and demo mode (phase 3)

```
services/mock/solar_mock (seed 42) --writes--> data/mock/*.json --read-only--> services/api/app/demo
   catalog, daily, intraday SCADA, history          fixtures.py | analytics.py | history_seed.py | scenario.py
                                                     |              |                |
                     /analytics/*, /scada/series, /crews     seed: 3 plants + 12 months     POST /demo/scenario
                                                                                         (now 2 min, real services)
```

The scenario calls the same functions that operation uses:
- `report_anomaly` (SCADA);
- `create_mission(notify_drone_sim=False)`;
- `apply_action`;
- `record_telemetry`;
- `_auto_tasks`;
- `generate_report`.

Between those calls it emits `demo.step`. The dashboard keeps one WebSocket per plant (`LiveConnections`), sends the events over an in-app bus to the demo overlay and the defect cards, and refreshes the lists.

## Backend (`services/api/app`)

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

## ai-service (`services/ai/`)

Independent FastAPI service holding the models. The data generator, training, evaluation and
inference live there (see `docs/AI_MODEL.md`). Replacing the synthetic-trained models with
real-world models only requires serving the same `/detect` contract (`docs/SIMULATION_SPEC.md` §7).

## Frontend (`apps/dashboard/src`)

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
