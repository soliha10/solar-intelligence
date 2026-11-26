# Convenience commands. See README.md for the equivalent raw commands.
COMPOSE = docker compose
PY = backend/.venv/bin/python

.PHONY: up down logs build migrate seed seed-reset test test-backend test-frontend dev-backend dev-frontend samples

up:            ## Build and start db, backend, frontend (http://localhost:8080)
	$(COMPOSE) up -d --build
down:          ## Stop all containers (data volume is kept)
	$(COMPOSE) down
logs:
	$(COMPOSE) logs -f backend frontend
migrate:       ## Apply database migrations inside the backend container
	$(COMPOSE) exec backend alembic upgrade head
seed:          ## Seed demo data (no-op if users exist)
	$(COMPOSE) exec backend python -m app.seed
seed-reset:    ## Wipe application data and re-seed demo data
	$(COMPOSE) exec backend python -m app.seed --reset
test: test-backend test-frontend
test-backend:  ## Run pytest inside the backend container
	$(COMPOSE) exec backend pytest
test-frontend: ## Run vitest locally
	cd frontend && npm test

# --- Local (non-Docker) development ---
dev-backend:
	cd backend && .venv/bin/alembic upgrade head && .venv/bin/uvicorn app.main:app --reload --port 8000
dev-frontend:
	cd frontend && npm run dev
samples:       ## Regenerate synthetic sample images into ./samples
	cd backend && .venv/bin/python -m scripts.generate_samples
