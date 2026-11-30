# legacy/

The former server-side setup of SMART SOLAR, kept for reference. It is **not needed** to run the
MVP: `npm run dev` serves everything from the browser (see the root README).

| Path | What it was |
|---|---|
| `services/api/` | FastAPI + SQLAlchemy + Alembic backend on PostgreSQL/PostGIS: REST `/api/v1`, WebSockets, demo seed, 60 s scenario, ReportLab PDF, pytest suite. `packages/mock-server` is its TypeScript port |
| `docker-compose.yml`, `.dockerignore`, `.env.example` | db (PostGIS), ai-service, api, dashboard (:8080) and drone-sim (:8081) containers |
| `apps/*/Dockerfile`, `apps/*/nginx.conf` | Images of the two web apps behind nginx |
| `services/ai/Dockerfile` | Image of the YOLO26 inference service (`services/ai/inference`) |
| `Makefile` | The former docker / backend targets |
| `e2e/` | Two-browser Playwright E2E scripts that drove the real API and AI service (`fake_ai.py` was their AI test double) |

## Running the old stack (optional)

The Python virtual environment moved together with `services/api`, and virtual environments are
not relocatable, so recreate it first:

```bash
cd legacy/services/api
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r requirements-dev.txt
docker compose -f ../../docker-compose.yml --env-file ../../../.env up -d db   # the old secrets stay in the root .env
.venv/bin/alembic upgrade head && .venv/bin/python -m app.seed
.venv/bin/uvicorn app.main:app --port 8000
```

The fixtures path in `app/core/config.py` (`mock_data_root`) and the services/ai build context in
`docker-compose.yml` were relative to the old locations; adjust them (for example
`MOCK_DATA_ROOT=../../../data/mock`) if you run the old stack from here. The current web apps no
longer talk to an HTTP API: to point them at this backend again, remove the axios adapter in
`packages/twin-core/src/services/http.ts` and restore the WebSocket `connect()` in
`packages/twin-core/src/hooks/useTwinSocket.ts` (see git history).
