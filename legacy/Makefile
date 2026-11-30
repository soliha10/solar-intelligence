# LEGACY: commands of the former Docker + FastAPI setup (paths as they were before the move to legacy/).
# Run from the repository root with: make -f legacy/Makefile <target>, after restoring the old layout.
COMPOSE = docker compose
PY = services/api/.venv/bin/python

.PHONY: up down logs build migrate seed seed-reset test test-backend test-frontend test-e2e dev-backend dev-dashboard dev-drone-sim samples mock-data

up:            ## Build and start db, api, dashboard (:8080), drone-sim (:8081)
	$(COMPOSE) up -d --build
down:          ## Stop all containers (data volume is kept)
	$(COMPOSE) down
logs:
	$(COMPOSE) logs -f backend dashboard drone-sim
migrate:       ## Apply database migrations inside the backend container
	$(COMPOSE) exec backend alembic upgrade head
seed:          ## Seed demo data (no-op if users exist)
	$(COMPOSE) exec backend python -m app.seed
seed-reset:    ## Wipe application data and re-seed demo data
	$(COMPOSE) exec backend python -m app.seed --reset
test: test-backend test-frontend
test-backend:  ## Run pytest inside the backend container
	$(COMPOSE) exec backend pytest
test-frontend: ## Run vitest locally (dashboard + drone-sim + packages)
	npm test
test-e2e:      ## Dashboard -> drone-sim -> API -> AI (test double) -> both apps, two browser contexts
	npm run test:e2e

# --- Local (non-Docker) development ---
dev-backend:
	cd services/api && .venv/bin/alembic upgrade head && .venv/bin/uvicorn app.main:app --reload --port 8000
dev-dashboard:  ## http://localhost:5173
	npm run dev:dashboard
dev-drone-sim:  ## http://localhost:5174
	npm run dev:drone-sim
mock-data:     ## Regenerate the deterministic DEMO fixtures in data/mock (services/mock)
	cd services/mock && python3 -m solar_mock

samples:       ## Regenerate synthetic sample images into ./samples
	cd services/api && .venv/bin/python -m scripts.generate_samples
