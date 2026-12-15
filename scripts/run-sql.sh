#!/usr/bin/env bash
# Runs a SQL file against the local database as the owner user (DATABASE_URL in .env).
# Uses psql when installed (CI runners have it), otherwise psql inside the local Docker container.
set -euo pipefail
cd "$(dirname "$0")/.."
file="$1"
if command -v psql >/dev/null 2>&1; then
  url=$(grep '^DATABASE_URL=' .env | cut -d= -f2-)
  psql "$url" -q -v ON_ERROR_STOP=1 -f "$file"
else
  docker exec -i obh-postgres-dev psql -q -v ON_ERROR_STOP=1 -U obh -d obh_dev < "$file"
fi
