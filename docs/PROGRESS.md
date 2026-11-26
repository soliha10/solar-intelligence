# Progress & resume notes

Last updated: 2026-11-26. The project is paused at a checkpoint and the next step is **switching
the detector to YOLO26**.

## Status by area

| Area | Status | Verified |
|---|---|---|
| Backend: twin, panels, missions state machine, telemetry, capture pipeline, severity rules, WebSocket (after-commit) + SystemEvent, demo reset, mission PDF | ✅ done | 43 pytest tests pass (`cd backend && .venv/bin/pytest`) |
| DB migrations 0001 + 0002 (roles, panels, drones, missions, waypoints, captures, ai_models, system_events) | ✅ done | upgrade ↔ downgrade round-trip, `alembic check` clean |
| Frontend: 3D twin (R3F), procedural farm, drone model, SimulatedDroneController, offscreen RGB+thermal capture, WS store, Missions pages, AI Diagnostics page, dashboard KPIs | ✅ done | 66 vitest tests, `npm run build` OK |
| Browser walkthrough | ✅ partial | Twin renders; normal / inspection / thermal views work; mission flies take-off → row A → RTH → land → COMPLETED; with the AI service down, captures fail gracefully (toast, mission continues) |
| ai-service code: dataset generator, augmentation, train, evaluate, inference API, tests, Dockerfile | ✅ written | AI tests last run with no failures recorded |
| Synthetic dataset | ✅ generated | `data/synthetic` (gitignored, 302 MB): RGB 1200/300, thermal 800/200, seed 42. Reproduce with `simulation/scripts/generate_dataset.sh` |
| Blender generator | ✅ written, ⚠️ not run | Blender not installed; script only compile-checked |
| **Trained models** | ❌ **not yet** | YOLOv8n training was stopped on purpose (switching to YOLO26). `ai-service/models/{rgb,thermal}` are empty |
| End-to-end with the real model | ❌ pending | `backend/tests/test_e2e_pipeline.py` is skipped until the AI service serves weights |
| `docs/AI_MODEL.md` metrics | ❌ pending | Must be filled from real `metrics.json` after evaluation; never invent numbers |

## Resume here — next steps

1. **Start services**: `docker compose start db` (data is preserved in the volume). Dev servers:
   backend `cd backend && .venv/bin/uvicorn app.main:app --reload --port 8010`, frontend
   `cd frontend && VITE_PROXY_TARGET=http://localhost:8010 npx vite --port 5180` (ports 8000/5173
   are used by another local project).
2. **Switch to YOLO26** (ai-service only; backend and frontend depend only on the `/detect` contract):
   * Bump `ultralytics` in `ai-service/requirements.txt` from `8.3.40` to a stable 8.4.x release
     that ships YOLO26 and is at least two weeks old. Verify that `yolo26n.yaml` exists in
     `ultralytics/cfg/models` after install.
   * `training/train.py`: change `YOLO("yolov8n.yaml")` to `YOLO("yolo26n.yaml")` (still from
     scratch, no weight download), and change the model name `yolov8n-{modality}-synthetic` to
     `yolo26n-{modality}-synthetic`.
   * YOLO26 is NMS-free (end-to-end head). Re-check `inference/service.py` output parsing
     (`boxes.xyxy`, `cls`, `conf`) and run `ai-service/tests/test_model_pipeline.py`.
   * Update the model name mentions in `docs/` and `README.md`. The backend test fake uses its own
     names, so no change is needed there.
3. **Training speed**: the stopped run used **CPU** at ~8 s/iteration (imgsz 320, about 10 min per
   epoch while the machine was overloaded). Options:
   * use `--device mps` on the M3 (verify it works with the new ultralytics);
   * close other workloads;
   * reduce the dataset or epochs for a first model;
   * or train on a free GPU notebook and copy `best.pt` into `ai-service/models/{rgb,thermal}/`.
4. **Evaluate**: run `python -m evaluation.evaluate --modality rgb|thermal`, which writes
   `models/*/metrics.json`. Then put the actual numbers in `docs/AI_MODEL.md`.
5. **Measure the sim-to-model gap**: run a full mission in the twin, then compare detections with the
   simulated ground truth (`solar_panels.sim_condition`). Report per-class agreement honestly. If
   recall is poor, align the generator with the Three.js capture appearance; the main gaps are
   cleaner captures and more muted blue cells (see `docs/SIMULATION_SPEC.md` §4).
6. **E2E**: with the AI service running on :8100, run `cd backend && .venv/bin/pytest tests/test_e2e_pipeline.py -s`.
   In the browser: full demo, then maintenance task, then PDF report.
7. **Docker**: `docker compose up -d --build` (the ai-service image installs CPU torch and needs
   the weights in `ai-service/models`).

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
