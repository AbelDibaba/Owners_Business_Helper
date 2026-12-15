#!/usr/bin/env bash
# Applies every migration, rolls all of them back, then applies them again.
# Proves each migration's "down" section works. Used locally and in CI.
set -euo pipefail
cd "$(dirname "$0")/.."
count=$(ls db/migrations/*.sql | wc -l | tr -d ' ')
pnpm exec dbmate --env-file .env up
for _ in $(seq "$count"); do pnpm exec dbmate --env-file .env rollback; done
pnpm exec dbmate --env-file .env up
pnpm exec dbmate --env-file .env status
bash scripts/run-sql.sh scripts/dev-db-users.sql
