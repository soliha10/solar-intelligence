# Progress & resume notes

Last updated: 2026-11-30 (browser-only version, see below). The older sections describe the
FastAPI + PostgreSQL phases, whose code is now in `legacy/`; their "resume here" notes no longer
apply to `npm run dev`.

## Demo mode 2 min, live caption, outcome colours (2026-11-30)

* User feedback: the 60 s demo ran too fast to follow. The scenario (`packages/mock-server/src/svc/scenario.ts`)
  now lasts 2:00: SCADA 0:00, anomaly 0:12, mission 0:22, flight 0:32 (take-off 3 s, row, return, landing 3 s,
  7 s hover over the panel with the finding), landing 1:07, work order 1:18, report 1:31, summary 1:42-2:00.
  Same 8 steps and event contract; button "Демо-режим · 2 мин" (ru/uz/en).
* Dashboard overlay (`features/demo/DemoOverlay.tsx`): "Шаг n / 8", the step text and a live "Сейчас:" line
  refreshed every 0.5 s (`features/demo/liveLine.ts`, from the plant events in `demoStore` and the twin
  store's telemetry): mission planned, take-off from the DJI Dock 3, flight % and panels n / N, the panel
  being imaged in RGB + IR, the finding (severity; the DEMO defect has no model confidence), the work order,
  return and landing, crew, report, losses. The twin camera follows the drone during flight and landing.
* Colours: `--color-success` token; `success` badges are green (were blue-bordered); stat/KPI cards take a
  tone (`components/common/tone.ts`) that colours border, background and value. Red: critical defects, open
  defects/work orders, open task status, losses, new-defect cards, failed panels, PERSISTS; green: none open,
  completed mission/inspection, normal panels, CLEARED, response card of the summary. In-progress stays
  blue/amber. AI confidence and model metrics are not coloured.
* Tests: mock-server scenario timing (120 s, steps >= 10 s apart, flight >= 30 s, hover samples); dashboard
  live-line test. The worker changed: close all tabs of localhost:5180 once to load it.

## Browser-only version: no Docker, no Python (2026-11-30)

* The MVP now runs like the other drone-programme MVPs: `npm install && npm run dev`, everything at
  **http://localhost:5180** (dashboard `/`, drone simulator `/sim/`).
* `packages/mock-server`: TypeScript port of the FastAPI backend (same `/api/v1` contract, RBAC,
  Russian error messages, mission state machine, capture pipeline, auto work orders, repair control,
  inspections + uploads + diagnostics, reports, analytics/SCADA from `data/mock`, activity, demo reset,
  demo scenario (now 2 min, see below), event channels with the `packages/contracts` names and payloads).
  * Hosted in a SharedWorker (`/si-mock-worker.js`, bundled by `packages/mock-server/vite-plugin.ts`),
    shared by all tabs of the origin; state and Blobs in IndexedDB.
  * `packages/twin-core`: axios adapter in `services/http.ts`; `connect()` in `hooks/useTwinSocket.ts`
    subscribes to worker channels instead of WebSockets; separate token key for the simulator.
  * Simulated detector instead of YOLO26 for drone captures (from the panels' simulated ground truth,
    same response shape and severity rules); uploads keep the DEMO diagnostics rules (SHA-256, no
    confidence). The AI page says so; the YOLO26 metrics stay as the offline record.
  * PDF reports with jsPDF in the worker (DejaVu Sans copied to `apps/dashboard/public/fonts`).
  * The demo plants' ground truth is now a fixture (`data/mock/twin.json`, `services/mock`), identical
    to the former `solar_panels.sim_condition`; `services/mock` carries its own copy of `simulation.py`.
* Moved to `legacy/`: `services/api`, docker-compose, Dockerfiles, nginx configs, docker Makefile
  targets, `.env.example`, the API-based E2E scripts.
* Tests: `packages/mock-server` vitest (seed, auth, mission -> captures -> defects, PDF, repair
  control CLEARED/PERSISTS, scenario, adapter + channels, contract channels).

## Final storyboard alignment: SMART SOLAR INSPECTION & MONITORING (2026-11-29)

* Branding: SMART SOLAR INSPECTION & MONITORING · Uzinfocom. The simulated drone is "DJI Matrice 4TD + DJI Dock 3" (M4TD-01); "Smart Hangar" was renamed to DJI Dock 3 everywhere (migration 0005).
* **Scenario 3, repair control** (new):
  - When the O&M work order is completed, the twin defect goes to UNDER_REVIEW ("проверка"), not RESOLVED, and the crew's repair is applied to the panel's simulated ground truth.
  - `POST /defects/{id}/reinspect` plans a one-panel REINSPECTION mission (migration 0004: `drone_missions.purpose`, `target_defect_ids`, defect verification fields).
  - When that capture is processed: the same class is no longer found -> RESOLVED ("устранение подтверждено"); still found -> IN_REPAIR plus an automatic rework order. A `defect.verified` event is emitted.
  - The defect card has a "Контроль устранения" section: steps Выявлено → В работе → Проверка → Подтверждено, before/after captures, and a "Повторная проверка дроном" button. `/defects?defect=<id>` opens the card.
* Twin page: the "Снимки" tab was removed. The mission tab shows "Панели с ошибкой обработки" (from waypoint FAILED status plus capture `error_message`, which survives reloads).
* Drone-sim keeps flying while its tab is hidden (worker clock), and stale out-of-order telemetry is ignored by the API.
* Tests:
  - `tests/test_repair_control.py` (3 tests);
  - `FailedPanelsCard.test.tsx`;
  - `npm run test:e2e:repair`, with real models: C06 hotspot → work done → re-inspection → CLEARED. Passed.

## Phase 4: YOLO26 (2026-11-27)

* The dataset is rendered from the simulator's own three.js scene in headless Chrome:
  - `apps/drone-sim/dataset.html` + `services/ai/dataset_generator/render_scene.mjs`, about 4 min;
  - RGB 1500/300 and IK 1000/200 images, seed 42, deterministic;
  - labels come from defect UV boxes projected through the capture camera.

  The old NumPy generator was removed. Two simulated defect types were added: bird droppings and uneven heating.
* Training:
  - Ultralytics 8.4.211 with torch 2.14.1, fine-tuned from `yolo26n.pt` (COCO, AGPL-3.0, sha256 checked);
  - 10 epochs, batch 16, on the Apple GPU (MPS) at imgsz 416: ~1.5 min per RGB epoch, ~45 s per IK epoch, 24 min in total;
  - at 640 px, MPS stalled on 8 GB (swap) and CPU took ~11 min/epoch.
* Validation metrics (synthetic, `models/*/metrics.json`):
  - RGB: P 0.972, R 0.987, mAP50 0.990, mAP50-95 0.930;
  - IK: P 0.986, R 0.989, mAP50 0.994, mAP50-95 0.954.
* `npm run test:e2e:ai`: drone-sim flies with the real models.
  - Block A: 12/12 panels match the ground truth.
  - Blocks A-F: 72/72 panels, 13 of 13 defects, 0 FP.
* Promo frame at 8.55 s: the full frame gives no detections. A module crop at training scale gives B-14 hotspot уверенность 0.82, which v1 and v2 now show (re-rendered). B-12 was not detected, so no confidence is shown for it.
* `/detect` contract unchanged (tests). `train_colab.ipynb` provided for free GPUs.

## Phase 3: mock data, animations, 60 s demo mode (2026-11-27)

* `services/mock/solar_mock`: a deterministic generator (stdlib, seed 42, `--check` for staleness) that writes `data/mock/*.json`:
  * 3 fictional plants (6 / 4 / 5 blocks);
  * 12 months of daily energy and losses by cause, plus meteo;
  * 7 days of 15-min SCADA per inverter;
  * monthly inspection history (normal -> anomaly -> repaired, with work orders and crews);
  * cleanings (scheduled or Smart Cleaning) and inverter outages.

  The November inspection uses the twin's simulated ground truth. Model details are in `services/mock/README.md`.
* API:
  * `app/demo/`: fixtures, analytics, history seed, 60 s scenario.
  * Endpoints: `/analytics/portfolio`, `/analytics/plants/{id}`, `/scada/series`, `/crews`, `/demo/scenario`.
  * Migration 0003 adds `maintenance_tasks.crew`.
  * New events, added to the contracts and JSON Schema: `task.updated`, `report.created`, `demo.step`, `demo.failed`.
  * The seed now creates the 3 catalog plants with their history, stored as DEMO with no confidence.
* Dashboard:
  * Fully in Russian. Accent switched to the video's blue.
  * Energy KPIs with count-up.
  * OpenFreeMap map with pulsing plants (orange after a new anomaly or defect).
  * Live SCADA chart (accelerated clock, anomaly marker).
  * 12-month generation and losses chart.
  * Slide-in card for every new defect, on any page.
  * One WebSocket per plant refreshes all lists live.
  * "Демо-режим · 60 с" overlay with the step timeline.
  * Plant tab "Генерация и SCADA".
  * Crew shown on work orders.
  * "ДЕМО-ДАННЫЕ" in the header and on every demo widget.
* Backend user-facing text and the PDF report are in Russian (DejaVu Sans embedded for Cyrillic).
* Tests:
  * pytest 51 passed, 1 skipped;
  * vitest 73 + 2;
  * `npm run test:e2e` passed;
  * `npm run test:e2e:demo` passed (scenario 58.6 s).
* Known simplification: the demo scenario's mission is flown by the server (drone-sim is not told about it) so the run always fits in 60 s. The manual and SCADA-triggered missions are still flown by drone-sim.

## Phase 2: monorepo with two apps (2026-11-27)

| Item | Status | Verified |
|---|---|---|
| Layout `apps/dashboard`, `apps/drone-sim`, `services/api`, `services/ai`, `services/mock`, `packages/contracts`, `packages/twin-core` (npm workspaces) | done | both apps build, typecheck clean |
| Dashboard plans missions only; 3D twin in observer mode (drone from telemetry); live Events tab | done | vitest 70 tests |
| Drone simulator app (Russian UI, ДЕМО-ДАННЫЕ badge, Smart Hangar auto take-off, HUD, captures, event log) | done | vitest 2 tests, E2E |
| API: `/ws/drone-sim` (mission-run roles only), `mission.assigned`, auto O&M task + `task.created` for CRITICAL/HIGH, `POST /scada/anomaly` + `scada.anomaly` | done | pytest 47 passed, 1 skipped (needs real AI) |
| Contracts: TS types, `CHANNELS`, `EVENT_CHANNELS`, JSON Schema | done | `tests/test_contracts.py` |
| Service account `drone-sim@solar-intelligence.demo` (seed adds missing demo accounts to existing DBs) | done | |
| SCADA mock (`services/mock/scada_mock.py`) | done | E2E step |
| E2E two browser contexts (`npm run test:e2e`) | done | passed: mission -> fly -> capture -> AI test double -> defect + task live in both apps -> SCADA auto-mission |
| Docker: `dashboard` (:8080) and `drone-sim` (:8081) images, build context = repo root | written | `docker compose config` OK; images not built yet |

Notes:
* The E2E uses `e2e/fake_ai.py`, a test double (one fixed hotspot), because the YOLO26 models are
  not trained yet. It is never used outside the E2E run.
* `npm run test:e2e` runs `app.seed --reset`, so it wipes the local demo database.
* The API venv was recreated at `services/api/.venv` (uv) after the move.
* Dashboard UI text is still English; phase 3 localises it to Russian.

## Status by area

| Area | Status | Verified |
|---|---|---|
| Backend: twin, panels, missions state machine, telemetry, capture pipeline, severity rules, WebSocket (after-commit) + SystemEvent, demo reset, mission PDF | ✅ done | 43 pytest tests pass (`cd services/api && .venv/bin/pytest`) |
| DB migrations 0001 + 0002 (roles, panels, drones, missions, waypoints, captures, ai_models, system_events) | ✅ done | upgrade ↔ downgrade round-trip, `alembic check` clean |
| Frontend: 3D twin (R3F), procedural farm, drone model, SimulatedDroneController, offscreen RGB+thermal capture, WS store, Missions pages, AI Diagnostics page, dashboard KPIs | ✅ done | 66 vitest tests, `npm run build` OK |
| Browser walkthrough | ✅ partial | Twin renders; normal / inspection / thermal views work; mission flies take-off → row A → RTH → land → COMPLETED; with the AI service down, captures fail gracefully (toast, mission continues) |
| ai-service code: dataset generator, augmentation, train, evaluate, inference API, tests, Dockerfile | ✅ written | AI tests last run with no failures recorded |
| Synthetic dataset | ✅ generated | `data/synthetic` (gitignored, 302 MB): RGB 1200/300, thermal 800/200, seed 42. Reproduce with `simulation/scripts/generate_dataset.sh` |
| Blender generator | ✅ written, ⚠️ not run | Blender not installed; script only compile-checked |
| **Trained models** | ❌ **not yet** | YOLOv8n training was stopped on purpose (switching to YOLO26). `services/ai/models/{rgb,thermal}` are empty |
| End-to-end with the real model | ❌ pending | `services/api/tests/test_e2e_pipeline.py` is skipped until the AI service serves weights |
| `docs/AI_MODEL.md` metrics | ❌ pending | Must be filled from real `metrics.json` after evaluation; never invent numbers |

## Resume here - next steps

1. **Start services**: `docker compose start db` (data is preserved in the volume). Dev servers:
   backend `cd services/api && .venv/bin/uvicorn app.main:app --reload --port 8010`, frontend
   `cd apps/dashboard && VITE_PROXY_TARGET=http://localhost:8010 npx vite --port 5180` (ports 8000/5173
   are used by another local project).
2. **Switch to YOLO26** (ai-service only; backend and frontend depend only on the `/detect` contract):
   * Bump `ultralytics` in `services/ai/requirements.txt` from `8.3.40` to a stable 8.4.x release
     that ships YOLO26 and is at least two weeks old. Verify that `yolo26n.yaml` exists in
     `ultralytics/cfg/models` after install.
   * `training/train.py`: change `YOLO("yolov8n.yaml")` to `YOLO("yolo26n.yaml")` (still from
     scratch, no weight download), and change the model name `yolov8n-{modality}-synthetic` to
     `yolo26n-{modality}-synthetic`.
   * YOLO26 is NMS-free (end-to-end head). Re-check `inference/service.py` output parsing
     (`boxes.xyxy`, `cls`, `conf`) and run `services/ai/tests/test_model_pipeline.py`.
   * Update the model name mentions in `docs/` and `README.md`. The backend test fake uses its own
     names, so no change is needed there.
3. **Training speed**: the stopped run used **CPU** at ~8 s/iteration (imgsz 320, about 10 min per
   epoch while the machine was overloaded). Options:
   * use `--device mps` on the M3 (verify it works with the new ultralytics);
   * close other workloads;
   * reduce the dataset or epochs for a first model;
   * or train on a free GPU notebook and copy `best.pt` into `services/ai/models/{rgb,thermal}/`.
4. **Evaluate**: run `python -m evaluation.evaluate --modality rgb|thermal`, which writes
   `models/*/metrics.json`. Then put the actual numbers in `docs/AI_MODEL.md`.
5. **Measure the sim-to-model gap**: run a full mission in the twin, then compare detections with the
   simulated ground truth (`solar_panels.sim_condition`). Report per-class agreement honestly. If
   recall is poor, align the generator with the Three.js capture appearance; the main gaps are
   cleaner captures and more muted blue cells (see `docs/SIMULATION_SPEC.md` §4).
6. **E2E**: with the AI service running on :8100, run `cd services/api && .venv/bin/pytest tests/test_e2e_pipeline.py -s`.
   In the browser: full demo, then maintenance task, then PDF report.
7. **Docker**: `docker compose up -d --build` (the ai-service image installs CPU torch and needs
   the weights in `services/ai/models`).

## Known limitations

* Everything is simulated or synthetic: browser drone, procedural datasets, synthetic-trained
  models, and thermal images that are simulated rather than radiometric. There is no microcrack
  detection.
* Partial shading is drawn as texture darkening, not as cast shadows.
* The simulator runs in the browser tab. Two tabs on the same active mission would both fly it;
  per-waypoint idempotency keeps this harmless.
* The in-process WebSocket broadcaster requires a single API worker.
* Captures are processed synchronously in the request, which is fine at MVP scale.
* JWTs are stored in browser storage; local file storage only; no PX4/MAVLink integration (see
  `docs/DRONE_INTEGRATION.md`).
* Ultralytics is AGPL-3.0.
