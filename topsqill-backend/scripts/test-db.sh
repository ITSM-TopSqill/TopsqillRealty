#!/usr/bin/env bash
# Starts a throwaway PostGIS database in Docker (port 55433) and runs the real-database tests.
set -euo pipefail
NAME=topsqill-testdb
if ! docker ps --format '{{.Names}}' | grep -qx "$NAME"; then
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker run -d --name "$NAME" -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=topsqill_test -p 55433:5432 postgis/postgis:16-3.4 >/dev/null
  until docker exec "$NAME" pg_isready -U test >/dev/null 2>&1; do sleep 1; done
  sleep 3
fi
TEST_DATABASE_URL=postgres://test:test@localhost:55433/topsqill_test npx vitest run -c vitest.db.config.ts "$@"
