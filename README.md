# Solar Intelligence Platform — Simulated Drone Inspection & 3D Digital Twin (MVP)

A simulated autonomous drone flies over a procedurally generated **Three.js digital twin** of a
solar plant. It captures **synthetic RGB and thermal images** rendered from the 3D scene and sends
them to an **independent AI service** running YOLO models trained on synthetic data. Detections
flow to the backend and PostgreSQL, are pushed over **WebSocket** to the twin (panels recolour and
markers appear live), and then feed **maintenance tasks** and **PDF inspection reports**.

> **Everything is simulated or synthetic, and labelled as such in the UI, API and PDF.**
> - There is no drone hardware; the drone is a browser simulation.
> - The datasets are procedurally generated.
> - The models are trained and evaluated on synthetic images only.
> - Thermal images map *simulated* temperatures; they are not radiometric measurements.
> - Hidden microcracks are out of scope.
>
> Real-world validation is required before any operational use.

```
Simulated drone → synthetic camera capture → AI detection → FastAPI → PostgreSQL
              → WebSocket → Three.js twin update → maintenance task → PDF report
```

## Services

| Service | Tech | Port (dev / Docker) |
|---|---|---|
| frontend | React 18, TS, Vite 6, Tailwind 4, Three.js 0.170, React Three Fiber 8, Drei 9, Zustand 5, TanStack Query, Recharts | 5173 / **8080** |
| backend | FastAPI, SQLAlchemy 2, Alembic, PostGIS, WebSocket | 8000 / 8000 (`BACKEND_HOST_PORT`) |
| ai-service | FastAPI, PyTorch, Ultralytics YOLOv8n, OpenCV, Albumentations | 8100 / 8100 |
| db | PostgreSQL 16 + PostGIS 3.4 | 5433 |

## Quick start (Docker)

```bash
cp .env.example .env    # set POSTGRES_PASSWORD, JWT_SECRET_KEY, FILE_URL_SIGNING_KEY
# The AI weights must exist first (ai-service/models/{rgb,thermal}/best.pt) — see "AI pipeline".
docker compose up -d --build
```

Open **http://localhost:8080** → sign in → **3D Digital Twin** → **Start inspection — all rows**.

### Demo accounts (development only)

Password = `SEED_DEMO_PASSWORD` in `.env` (default `SolarDemo!2026`). **Change before any deployment.**

| Role | Email | Can |
|---|---|---|
| Administrator | `admin@solar-intelligence.demo` | everything, **Reset demo** |
| Plant manager | `manager@solar-intelligence.demo` | plants, missions, tasks, reports |
| Drone operator | `pilot@solar-intelligence.demo` | plan & fly missions |
| Diagnostic engineer | `engineer@solar-intelligence.demo` | review defects, create tasks, reports |
| O&M specialist | `om@solar-intelligence.demo` | work on assigned tasks |

## Local development

```bash
docker compose up -d db

# backend
cd backend && uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r requirements-dev.txt
.venv/bin/alembic upgrade head && .venv/bin/python -m app.seed
.venv/bin/uvicorn app.main:app --reload --port 8000

# ai-service (separate venv; heavy deps)
cd ai-service && uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r requirements-dev.txt
.venv/bin/uvicorn inference.app:app --port 8100

# frontend
cd frontend && npm install && npm run dev          # http://localhost:5173 (proxies /api + WS → :8000)
```

## AI pipeline (synthetic data only)

```bash
cd ai-service
.venv/bin/python -m dataset_generator.generate --seed 42 --out ../data/synthetic   # RGB + thermal, YOLO labels
.venv/bin/python -m training.train --modality rgb
.venv/bin/python -m training.train --modality thermal
.venv/bin/python -m evaluation.evaluate --modality rgb
.venv/bin/python -m evaluation.evaluate --modality thermal
```

* Classes: RGB `soiling`, `partial_shading`, `surface_damage`; thermal `hotspot`. "Normal" = images
  with empty labels.
* The same seed reproduces the same dataset. Metrics are computed from real validation runs;
  see **[docs/AI_MODEL.md](docs/AI_MODEL.md)** and the AI Diagnostics page.
* Optional high-fidelity generator: `simulation/blender/generate_dataset.py` (Blender 4.x; not
  installed on the dev machine; see `simulation/scripts/run_blender.sh`).
* Ultralytics is **AGPL-3.0**: fine for this open-source MVP, but review the licence before
  commercial use.

## Demo scenario

1. Sign in as `pilot@…` (or admin) → **3D Digital Twin** (Demo Site A, 6 × 12 panels).
2. **Start inspection — all rows** (or choose rows / altitude / speed).
3. Watch the drone take off, fly the serpentine route, hover over every panel and capture
   RGB + thermal frames. See the **Captures** tab.
4. Each capture goes to the AI service. Panels recolour (**Inspection** mode) and defect markers appear
   as `capture.processed` / `panel.updated` events arrive.
5. Click a panel → details, defects, history → **Create maintenance task**.
6. Pause / Resume / Return to home / Stop / Restart work at any time. The backend status drives
   the simulator.
7. **Drone Missions** → mission → **Generate PDF report**.
8. Admin: **Reset demo** restores the deterministic starting state (same seed ⇒ same panel
   conditions ⇒ same images ⇒ same detections).

## Tests

| Suite | Command |
|---|---|
| Backend (auth, plants, panels, missions, captures, WS, reports, maintenance, E2E with real AI if running) | `cd backend && .venv/bin/pytest` |
| AI (dataset, annotations, training start-up, inference format, evaluation) | `cd ai-service && .venv/bin/pytest` |
| Frontend (navigation, mission controls, panel selection/details, WS store updates, forms, controller) | `cd frontend && npm test` |

## Documentation

* [docs/SIMULATION_SPEC.md](docs/SIMULATION_SPEC.md): shared geometry, rendering, AI and event contract
* [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): components and end-to-end flow
* [docs/API.md](docs/API.md): REST and WebSocket endpoints
* [docs/AI_MODEL.md](docs/AI_MODEL.md): dataset, training, **actual** evaluation results, limitations
* [docs/DRONE_INTEGRATION.md](docs/DRONE_INTEGRATION.md): simulator architecture, PX4/MAVLink plan
* [docs/DATABASE.md](docs/DATABASE.md) · [docs/PROGRESS.md](docs/PROGRESS.md)
