#!/bin/sh
set -e
echo "Applying database migrations…"
alembic upgrade head
if [ "${SEED_DEMO_DATA:-false}" = "true" ]; then
  echo "Seeding demo data (skipped automatically if users already exist)…"
  python -m app.seed
fi
exec "$@"
