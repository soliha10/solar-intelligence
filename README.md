# SMART SOLAR INSPECTION & MONITORING - simulated drone inspection and 3D digital twin (MVP)

A simulated autonomous drone flies over a procedurally generated **Three.js digital twin** of a
solar plant. It captures **synthetic RGB and thermal images** rendered from the 3D scene. A
**simulated detector** turns them into defects, the twin recolours live, and the findings feed
**O&M work orders**, **repair control with drone re-inspection** and **PDF inspection reports**.

The MVP runs **entirely in the browser**: no Docker, no Python, no database server. Like the other
MVPs of the drone programme, it is a frontend with a client-side mock backend.

> **Everything is simulated or synthetic, and labelled as such in the UI and the PDF.**
> - There is no drone hardware; the drone is a browser simulation.
> - Plants, SCADA, weather and the 12-month history are fictional DEMO data (seed 42).
> - Detections in the browser come from a simulated detector that reads the twin's simulated ground
>   truth; it does not look at pixels. Its confidence values are simulated, not measured accuracy.
> - Thermal images map *simulated* temperatures; they are not radiometric measurements.
> - Hidden microcracks are out of scope.
>
> Real-world validation is required before any operational use.

## Run

```bash
npm install
npm run dev        # http://localhost:5180
```

| URL | App |
|---|---|
| **http://localhost:5180/** | Dashboard (Solar Monitoring Platform): KPI, GIS map, 3D twin, defects, O&M, reports |
| **http://localhost:5180/sim/** | Drone simulator (separate app, open it in a second tab) |

Typical flow:

1. Open the drone simulator **/sim/** and sign in with the service account
   `drone-sim@solar-intelligence.demo`. It waits in the DJI Dock 3.
2. In another tab open the dashboard **/**, sign in (for example `manager@…`), go to
   **3D Digital Twin** and press **Send inspection to drone**.
3. The drone takes off in the simulator tab, flies the route, captures RGB + IR frames; the
   dashboard shows the drone, the captures, new defects and work orders live (**Events** tab).

Data is kept in the browser (IndexedDB of `localhost:5180`), so a reload keeps it. **Reset demo**
(admin) restores the starting state; clearing the site data does the same.

### Demo accounts

One password for all: **`admin123`**

| Role | Email | Can |
|---|---|---|
| Administrator | `admin@solar-intelligence.demo` | everything, **Reset demo** |
| Plant manager | `manager@solar-intelligence.demo` | plants, missions, tasks, reports, demo mode |
| Drone operator | `pilot@solar-intelligence.demo` | plan & fly missions |
| Diagnostic engineer | `engineer@solar-intelligence.demo` | review defects, create tasks, reports |
| O&M specialist | `om@solar-intelligence.demo` | work on assigned tasks |
| Drone simulator (service) | `drone-sim@solar-intelligence.demo` | used by the drone simulator: flies missions, uploads captures |

UI languages: Russian (default), Uzbek (Latin), English.

### Other commands

| Command | What it does |
|---|---|
| `npm run build` | Production build into `dist/` (dashboard at `/`, simulator at `/sim/`, worker `/si-mock-worker.js`) |
| `npm run preview` | Serve `dist/` on :5180 |
| `npm run typecheck` | `tsc` for the mock backend, the dashboard and the drone simulator |
| `npm test` | vitest: mock backend, dashboard (+ `packages/twin-core`), drone simulator |
| `npm run mock-data` | Regenerate `data/mock/*.json` (offline tool, Python stdlib) |

`PORT` and `SIM_PORT` change the ports of `npm run dev` (defaults 5180 and 5181).

## Architecture (browser version)

```
             one origin: http://localhost:5180
┌──────── dashboard (/) ────────┐        ┌──────── drone simulator (/sim/) ────────┐
│ React, R3F twin (observer),   │        │ React, three.js twin (pilot),            │
│ TanStack Query, maplibre      │        │ SimulatedDroneController, CaptureRig     │
└──────┬──────────────▲─────────┘        └──────┬──────────────────▲────────────────┘
       │ axios        │ channel events          │ axios (FormData) │ channel events
       ▼ (adapter)    │ (plants/{id},…)         ▼ captures, telem. │ (drone-sim,…)
┌───────────────────────── SharedWorker /si-mock-worker.js ───────────────────────────┐
│ packages/mock-server: REST contract of /api/v1, auth, missions, captures pipeline,   │
│ simulated detector, defects, O&M, repair control, inspections + uploads, reports    │
│ (jsPDF), analytics/SCADA (data/mock), activity, 2 min demo scenario, event channels │
└───────────────────────────────┬──────────────────────────────────────────────────────┘
                                ▼
                 IndexedDB: state (one JSON document) + files (Blobs)
```

Why this design:

- **One Vite origin.** The dashboard dev server serves `/` and proxies `/sim/` to the simulator's
  dev server (base `/sim/`). Both tabs therefore share `localStorage`, IndexedDB and, most
  importantly, one SharedWorker. The production build has the same layout in `dist/`.
- **A SharedWorker is the single source of truth.** Every tab of the origin connects to the same
  worker, so the dashboard and the simulator work together live exactly as they did through the
  API (mission sent in the dashboard -> flown in the simulator -> captures -> detector -> defects in
  the dashboard). Its timers keep running when tabs are hidden, so the 2-minute demo scenario and
  telemetry are not throttled. The worker is one classic script at a fixed URL, built with esbuild
  by a small Vite plugin (`packages/mock-server/vite-plugin.ts`), so both apps reach the same
  instance.
- **The HTTP layer is unchanged for the apps.** `packages/twin-core/src/services/http.ts` installs
  an axios adapter that sends `/api/v1/*` requests to the worker, with the same status codes and
  `{detail}` errors; the API modules, React Query hooks and tests did not change. The WebSocket
  hooks keep their API (`connect`, `useTwinSocket`, `useDroneSimSocket`) and are fed by the worker's
  event channels with the same event names and payloads (`packages/contracts`).
- **Files as Blobs.** Captures, uploaded photos and PDFs are stored as Blobs in IndexedDB. API
  payloads carry `/api/v1/files/...` URLs; the page-side client swaps them for object URLs before
  React sees them, so `<img>` tags, thumbnails and before/after views work as before.
- **Persistence.** The state is debounced into IndexedDB after every change; a reload or a new tab
  continues where it was. Without SharedWorker support (some mobile browsers) the backend runs in
  the page itself (then each tab has its own backend).

Repository layout:

```
apps/dashboard/       Solar Monitoring Platform (served at /). Plans missions, never flies the drone.
apps/drone-sim/       Drone simulator + 3D twin (served at /sim/): receives missions, flies, renders RGB + IR.
packages/mock-server/ In-browser backend (SharedWorker): REST contract, events, detector, PDF, IndexedDB.
packages/contracts/   Shared TypeScript types + JSON Schema of the events.
packages/twin-core/   Shared 3D scene, SimulatedDroneController, twin store, API client (axios adapter).
data/mock/            DEMO fixtures (catalog, daily, intraday, history, twin ground truth), bundled into the worker.
services/mock/        Offline generator of data/mock (Python stdlib, seed 42).
services/ai/          Offline YOLO26 dataset rendering, training and evaluation tooling + trained weights.
legacy/               The former FastAPI + PostgreSQL backend, Docker and nginx files, old E2E scripts.
```

The apps never import each other; shared code comes only from `packages/`.

## What is simulated in the browser

| Area | Browser version |
|---|---|
| Backend | `packages/mock-server`, a TypeScript port of the former FastAPI service (`legacy/services/api`): same endpoints, payloads, status rules, RBAC and Russian error messages |
| Auth | Demo accounts with the demo password; the token is an opaque random string stored in the worker (no JWT) |
| AI on drone captures | Simulated detector: for each defect in the panel's simulated ground truth it returns the class, a box (the defect's UV bounds mapped into the reported panel box) and a deterministic simulated confidence. Severity uses the same rules as before (class + panel area share / simulated ΔT). Model name `sim-detector-rgb|thermal vbrowser-1` |
| AI on uploaded photos | The former DEMO diagnostics rules: the SHA-256 of the file picks the scenario, results are `ДЕМО` with no confidence; thermal boxes go around the brightest region |
| Trained models | Not run. The AI page shows the YOLO26 model cards and validation metrics as the record of the offline training ([docs/AI_MODEL.md](docs/AI_MODEL.md)) and says that detections come from the simulator |
| PDF reports | Generated in the worker with jsPDF (DejaVu Sans for Cyrillic), same sections as before |
| SCADA, energy, history | `data/mock` fixtures from `services/mock` (unchanged) |

## Demo mode (2 min, executive demo)

Sign in as `manager@…` or `admin@…` and press **Демо-режим · 2 мин** in the top bar. The dashboard switches to
the 3D twin and a caption panel explains every step: step n / 8, what happens and why, and a live
**Сейчас:** line refreshed every 0.5 s from the events (mission planned, take-off from the DJI Dock 3,
flight progress and panels n / N, RGB + IR survey of the current panel, the finding, the work order,
landing). While the drone flies, the camera follows it.

| Step | Starts at | On screen |
|---|---|---|
| 1. SCADA: generation monitoring for СЭС-1 | 0:00 | 12 s |
| 2. INV-C power drop (`scada.anomaly`) | 0:12 | 10 s |
| 3. Automatic mission over row C, pre-flight check in the DJI Dock 3 | 0:22 | 10 s |
| 4. Flight along the mission waypoints (take-off 3 s, row, return, landing 3 s), 7 s hover over PANEL-C06 while the hotspot and its work order are shown | 0:32 | 35 s |
| 5. Landing in the DJI Dock 3, mission summary | 1:07 | 11 s |
| 6. O&M work order assigned to Бригада O&M №1 | 1:18 | 13 s |
| 7. PDF report | 1:31 | 11 s |
| 8. Summary: power drop, finding, losses in kWh and so'm | 1:42 | until 2:00 |

The flight is played by the backend worker; the twin follows it by telemetry. Every number comes from
`data/mock` (services/mock, seed 42). The scenario's defect has `detection_source = DEMO`, comes from
the twin's simulated ground truth, and has no confidence (the caption says so). All of this is
labelled "ДЕМО-ДАННЫЕ". The drone simulator does not fly this mission, so the timing is fixed. Repair
control (re-inspection, CLEARED) is not part of the 2-minute run; it is shown manually (scenario 3 below).

## Demo scenarios (manual)

1. **Inspection**: dashboard **3D Digital Twin** -> **Start inspection** (all rows or chosen rows, altitude, speed). The
   simulator tab flies the serpentine route and captures RGB + IR at every panel; panels recolour
   and markers appear as `capture.processed` / `panel.updated` arrive. Pause / Resume / Return to home /
   Stop / Restart drive the simulator through the mission status.
2. **Work order**: click a panel -> details, defects, history -> **Create maintenance task**; CRITICAL/HIGH
   findings get a work order automatically.
3. **Repair control**: complete the work order (assign, In progress, notes, Completed) -> the defect goes to
   "проверка" and the crew's repair is applied to the panel's simulated ground truth -> **Повторная
   проверка дроном** in the defect card -> the simulator re-flies that panel -> CLEARED (or PERSISTS
   with a rework order) and a before/after pair of captures.
4. **Inspections**: create an inspection, upload photos (try `samples/`), run diagnostics, generate the PDF report.
5. **Reports**: **Drone Missions** -> mission -> **Generate PDF report**, or the Reports page.

## Tests

| Suite | Command |
|---|---|
| Mock backend: seed, auth, mission -> captures -> defects + work orders, idempotent uploads, PDF, repair control (CLEARED and PERSISTS), 2 min scenario, axios adapter and channels | `npm test -w packages/mock-server` |
| Dashboard + `packages/twin-core` (navigation, forms, mission controls, store, controller, i18n) | `npm test -w apps/dashboard` |
| Drone simulator | `npm test -w apps/drone-sim` |

`npm test` runs all three one after another. The former backend, AI-service and two-browser E2E
suites are kept in `legacy/` (they need the old Docker/Python setup).

## AI pipeline (offline tooling, YOLO26 on synthetic data)

The trained models and their tooling stay in `services/ai` as an offline record; the browser
version does not run them.

```bash
node services/ai/dataset_generator/render_scene.mjs --seed 42 --out data/synthetic   # from the simulator scene, ~4 min
cd services/ai && ./run_training.sh      # YOLO26n, 10 epochs per modality on the Apple GPU (~25 min), then metrics
```

* Classes: RGB `soiling`, `bird_droppings`, `partial_shading`, `glass_crack`; thermal `hotspot`, `uneven_heating`.
* Validation metrics (synthetic val split): RGB mAP50 0.990, mAP50-95 0.930; IR mAP50 0.994, mAP50-95 0.954.
  Details and limitations: **[docs/AI_MODEL.md](docs/AI_MODEL.md)**.
* Ultralytics and the `yolo26n.pt` weights are **AGPL-3.0**. Review the licence before commercial use.

## Documentation

* [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): components and end-to-end flow
* [docs/API.md](docs/API.md): REST endpoints and event channels (served by `packages/mock-server`)
* [docs/SIMULATION_SPEC.md](docs/SIMULATION_SPEC.md): shared geometry, rendering, AI and event contract
* [docs/AI_MODEL.md](docs/AI_MODEL.md): dataset, training, **actual** evaluation results, limitations
* [docs/DRONE_INTEGRATION.md](docs/DRONE_INTEGRATION.md): simulator architecture, PX4/MAVLink plan
* [docs/DATABASE.md](docs/DATABASE.md) (former PostgreSQL schema) · [docs/PROGRESS.md](docs/PROGRESS.md)
* [legacy/README.md](legacy/README.md): how to run the former Docker + FastAPI setup
