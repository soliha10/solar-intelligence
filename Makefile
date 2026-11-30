# Convenience commands. See README.md. No Docker, no Python at runtime: the backend runs in the
# browser (packages/mock-server). The former docker / backend targets are in legacy/Makefile.

.PHONY: dev build preview typecheck test mock-data

dev:           ## http://localhost:5180 (dashboard) and http://localhost:5180/sim/ (drone simulator)
	npm run dev
build:         ## Production build into dist/
	npm run build
preview:       ## Serve dist/ on :5180
	npm run preview
typecheck:
	npm run typecheck
test:          ## vitest: mock backend, dashboard + twin-core, drone simulator (one after another)
	npm test
mock-data:     ## Regenerate the deterministic DEMO fixtures in data/mock (offline tool, Python stdlib)
	cd services/mock && python3 -m solar_mock
