# @si/contracts

Shared contracts between `apps/dashboard`, `apps/drone-sim` and the in-browser backend `packages/mock-server` (formerly `services/api`, now in `legacy/`).

- `src/api.ts`, `src/twin.ts`: TypeScript types of REST payloads and WebSocket events (`TwinEvent`).
- `src/twin.ts` -> `CHANNELS`, `EVENT_CHANNELS`: which channel carries which event.
- `schema/events.schema.json`: JSON Schema of the event envelope (formerly validated by
  `legacy/services/api/tests/test_contracts.py`).

Data flow (mission):

1. Dashboard `POST /missions` -> backend emits `mission.assigned` on `drone-sim` and `plants/{id}`.
2. drone-sim starts the mission, flies it, posts `telemetry` (1 Hz) and `captures` at every INSPECT waypoint.
3. Backend runs the (simulated) detector, emits `capture.processed`, `defect.created`, `task.created`, `panel.updated`.
4. Both apps update live from these events.
