# REST API (v1)

> **Browser version.** This contract is now served by `packages/mock-server` (SharedWorker) through
> the axios adapter of `packages/twin-core`; there is no HTTP server and no OpenAPI page. The
> WebSocket channels below are worker event channels with the same names and payloads. Differences:
> tokens are opaque demo tokens (no JWT), file URLs are `/api/v1/files/<key>` (the page turns them
> into object URLs), `/ai/*` describes the simulated detector and the offline YOLO26 record. The
> FastAPI implementation is in `legacy/services/api`.

Interactive OpenAPI docs: **http://localhost:8000/api/v1/docs** (or `/api/v1/docs` behind nginx).

* Auth: `Authorization: Bearer <JWT>` from `POST /auth/login`.
* Lists return `{ items, total, page, page_size }`; query params `page` (≥1), `page_size` (≤100),
  `sort` (`field` or `-field`, whitelisted per endpoint; invalid → 422).
* Errors: `{ "detail": "..." }` (or FastAPI validation list). 401 unauthenticated, 403 role
  not permitted, 404 not found, 409 state conflict, 422 validation, 503 provider unavailable.

| Method & path | Roles | Purpose |
|---|---|---|
| `POST /auth/login` | public | Email + password → access token |
| `GET /auth/me` · `POST /auth/logout` | any | Current user · stateless logout |
| `GET /users?role=` · `POST /users` | any · ADMIN | List active users (assignee picker) · create user |
| `GET /meta` | any | Defect categories, diagnostics provider info/disclaimer, RBAC matrix |
| `GET /dashboard/overview` | any | KPIs + `contains_demo_data` flag |
| `GET /dashboard/inspection-trends?months=` | any | Monthly inspections & defect counts |
| `GET /dashboard/defect-statistics?plant_id=` | any | Counts by severity/category/status/source + task statuses |
| `GET /plants?search=&status=&sort=` | any | Plants with latest inspection, inspection count, open defects |
| `POST /plants` · `PATCH /plants/{id}` · `DELETE /plants/{id}` | ADMIN, PLANT_MANAGER | CRUD (optional GeoJSON `boundary`) |
| `GET /plants/{id}` | any | Detail + stats + boundary GeoJSON |
| `GET /plants/{id}/defects` | any | Plant defects (same filters as `/defects`) |
| `GET /plants/{id}/map?severity=&defect_type=&inspection_id=` | any | Plant point, boundary, defects (incl. unlocated), image GPS points |
| `GET /inspections?plant_id=&status=&inspection_type=&date_from=&date_to=&search=` | any | List |
| `POST /inspections` · `PATCH /inspections/{id}` | ADMIN, PM, DRONE_OPERATOR | Create (PLANNED) · edit (not when PROCESSING/COMPLETED) |
| `POST /inspections/{id}/start` · `/complete` | ADMIN, PM, DRONE_OPERATOR | State transitions |
| `GET /inspections/{id}` | any | Detail incl. severity summary, images by type, latest run |
| `POST /inspections/{id}/images` (multipart `image_type`, `files[]`) | ADMIN, PM, DRONE_OPERATOR | Upload ≤20 files; JPEG/PNG/TIFF by content; ≤ `MAX_UPLOAD_SIZE_MB` |
| `GET /inspections/{id}/images` | any | Image metadata with signed `url` |
| `DELETE /images/{id}` | ADMIN, PM, DRONE_OPERATOR | Not allowed after processing |
| `GET /images/{id}/file?expires=&sig=` | signed URL | Image bytes |
| `POST /inspections/{id}/diagnostics` | ADMIN, PM, DIAGNOSTIC_ENGINEER | Run provider (409 on duplicate) |
| `GET /inspections/{id}/diagnostics` | any | Provider, disclaimer, run history |
| `GET /defects?plant_id=&inspection_id=&severity=&defect_type=&status=&detection_source=&search=` | any | List |
| `POST /defects` | ADMIN, PM, DIAGNOSTIC_ENGINEER | Manual defect (`MANUAL`), modality-checked |
| `GET /defects/{id}` · `PATCH /defects/{id}` | any · ADMIN, PM, DIAG_ENG | Detail (image, tasks, location note) · review/status |
| `GET /map/defects?plant_id=&inspection_id=&severity=&defect_type=&status=` | any | Map features |
| `GET /maintenance?plant_id=&defect_id=&status=&priority=&assigned_to=&search=` | any | List |
| `POST /maintenance` | ADMIN, PM, DIAGNOSTIC_ENGINEER | Create (priority derived from defect severity if omitted) |
| `GET /maintenance/{id}` · `PATCH /maintenance/{id}` | any · managers / assigned O&M specialist | Detail · update (state machine enforced) |
| `POST /inspections/{id}/reports` | ADMIN, PM, DIAGNOSTIC_ENGINEER | Generate PDF |
| `GET /reports?plant_id=&inspection_id=&search=` · `GET /reports/{id}/download` | any | List · download PDF |
| `GET /activity?entity_type=&entity_id=&limit=` | any | Activity history |
| `GET /health` | public | Liveness |

## Digital twin, drone missions, AI and real-time (added for the simulation MVP)

Shapes are defined in `docs/SIMULATION_SPEC.md` §8 and `services/api/app/schemas/twin.py`.

| Method & path | Roles | Purpose |
|---|---|---|
| `GET /plants/{id}/twin` | any | Layout constants, home pad, all panels (position, status, condition, simulated condition), drone, active mission, panel-linked defects |
| `GET /plants/{id}/panels` · `GET /panels/{id}` | any | Panels · panel detail with defects and inspection history |
| `GET /missions?plant_id=&status=` · `GET /missions/{id}` | any | Mission list · detail incl. waypoints and last telemetry |
| `POST /missions` `{plant_id, rows?, altitude?, speed?}` | ADMIN, PM, DRONE_OPERATOR | Plan a mission (serpentine waypoints generated server-side) |
| `POST /missions/{id}/start·pause·resume·return-home·stop·complete·restart` | ADMIN, PM, DRONE_OPERATOR | State machine (409 on invalid transition; one active mission per plant) |
| `POST /missions/{id}/telemetry` | ADMIN, PM, DRONE_OPERATOR | Simulated telemetry (~1 Hz); broadcast, not persisted as events |
| `POST /missions/{id}/captures` (multipart `waypoint_id`, `rgb`, `thermal`, `panel_bbox`, `meta?`) | ADMIN, PM, DRONE_OPERATOR | Capture pipeline → ai-service → defects; idempotent per waypoint; 503 if AI unavailable (capture marked FAILED, retry allowed) |
| `GET /captures?mission_id=&inspection_id=&panel_id=&image_type=&status=&with_detections=` | any | Captured images with raw detections (kept/neighbour) and signed URL |
| `GET /captures/{id}/file?expires=&sig=` | signed URL | Capture bytes |
| `GET /ai/status` · `GET /ai/models` · `GET /ai/metrics` | any | Proxy to ai-service (models synced into `ai_models`) |
| `POST /ai/detect` (multipart `file`, `modality`) | ADMIN, PM, DIAGNOSTIC_ENGINEER | Ad-hoc detection, no records created |
| `POST /demo/reset` | ADMIN | Wipe operational data, re-seed deterministic demo plants (users kept) |
| `WS /ws/plants/{id}?token=JWT` · `WS /ws/missions/{id}?token=JWT` | any authenticated | `mission.status`, `mission.telemetry`, `capture.processed`, `capture.failed`, `defect.created`, `panel.updated` (close code 4401 if unauthenticated) |

Mapping to the endpoint names suggested in the brief: `/api/...` → `/api/v1/...`;
`POST /images/upload` → `POST /inspections/{id}/images` (manual) or `POST /missions/{id}/captures`
(drone); `POST /reports/generate` → `POST /inspections/{id}/reports`; `PUT /plants/{id}` → `PATCH`;
`POST /auth/register` → `POST /users` (admin only - self-registration is disabled deliberately).

## Drone simulator and SCADA (phase 2)

| Method | Path | Who | Notes |
|---|---|---|---|
| WS | `/api/v1/ws/drone-sim?token=` | roles with `mission:run` | `mission.assigned`, `mission.status` for every plant |
| POST | `/api/v1/scada/anomaly` | roles with `mission:run` | `{plant_id, inverter: "INV-C", expected_kw, actual_kw, observed_at}`; drop >= 8 % plans a mission over the inverter's row (201), else 422; 409 if a mission is active |

Events added: `mission.assigned` (on mission creation), `task.created` (automatic O&M work order
for CRITICAL/HIGH defects), `scada.anomaly`. Channels per event: `packages/contracts/src/twin.ts`
(`EVENT_CHANNELS`); envelope schema: `packages/contracts/schema/events.schema.json`.


## Demo data, analytics and demo mode (phase 3)

All responses are built from `data/mock` (services/mock) and carry `is_demo: true`.

| Method | Path | Role | Description |
|---|---|---|---|
| GET | `/analytics/portfolio` | any | Portfolio totals. Today, 30 d and year values for energy, PR and availability, plus losses by cause in kWh and so'm. Also: per-plant summaries with meteo and last cleaning, 12 monthly buckets, and crews |
| GET | `/analytics/plants/{id}` | any | Plant summary, 12 months, last 30 days, cleanings, inverter outages |
| GET | `/scada/series?plant_id=&day=` | any | 15-min rows (GHI, t_amb, expected and actual kW, kW per inverter) for one of the last 7 days (default: the demo day, with `demo_fault`) |
| GET | `/crews` | any | O&M crew catalog |
| POST | `/demo/scenario` | admin, plant manager | Starts the 2-minute scenario on СЭС-1 (202). 409 if a mission is active or a scenario is running |
| GET | `/demo/scenario` | any | `running`, `step`, `elapsed_s`, `result` (mission, defects, task ids, report, loss estimate) |

Scenario events on `plants/{id}`:
- `demo.step` at `t` = 0 scada, 8 anomaly, 10 mission, 12 flight, 40 landed, 44 task, 50 report, 58 done;
- `demo.failed`;
- the ordinary events: `scada.anomaly`, `mission.assigned`, `mission.status`, `mission.telemetry` (on the mission channel), `defect.created`, `task.created`, `panel.updated`, `task.updated`, `report.created`.
