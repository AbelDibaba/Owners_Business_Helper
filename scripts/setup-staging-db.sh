#!/usr/bin/env bash
# One-time setup of the staging database on Render (Architecture §10; Day 10).
#   1. applies every migration,
#   2. creates the three app login users (obh_api, obh_auth, obh_worker) with new random passwords,
#   3. writes .env.staging (git-ignored) for running scripts from this computer against staging,
#   4. prints the settings to paste into the Render web service.
# Running it again sets new passwords: paste the new settings into Render afterwards.
#
# Usage:
#   bash scripts/setup-staging-db.sh "<Render External Database URL>" "<API address>" "<web app address>"
# e.g.
#   bash scripts/setup-staging-db.sh "postgresql://obh:...@dpg-xxxx-a.frankfurt-postgres.render.com/obh_staging" \
#     https://obh-api-staging.onrender.com https://owners-business-helper.<you>.workers.dev
#
# Needs Docker running (psql is used from the local database container) and openssl.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ $# -ne 3 ]; then
  sed -n '9,13p' "$0"
  exit 1
fi
external_url="$1"
api_url="${2%/}"
web_origin="${3%/}"

# Render's external connections need SSL.
case "$external_url" in *\?*) owner_url="$external_url&sslmode=require" ;; *) owner_url="$external_url?sslmode=require" ;; esac
# Render's internal address is the first part of the external host name (dpg-xxxx-a).
read -r host internal_host db_name <<<"$(node -e '
  const u = new URL(process.argv[1]);
  console.log(u.hostname, u.hostname.split(".")[0], u.pathname.slice(1));' "$external_url")"

psql_remote() { docker exec -i obh-postgres-dev psql "$owner_url" -q -v ON_ERROR_STOP=1 "$@"; }

echo "→ Checking the database user may create the app users (CREATEROLE)…"
can=$(psql_remote -tA -c "select rolcreaterole or rolsuper from pg_roles where rolname = current_user")
if [ "$can" != "t" ]; then
  echo "✗ This database user cannot create other users (no CREATEROLE). Stop here and tell Claude:"
  echo "  the app's security design needs separate database users (Architecture §4)."
  exit 1
fi

echo "→ Applying migrations…"
pnpm exec dbmate --url "$owner_url" --migrations-dir db/migrations --no-dump-schema up

echo "→ Creating the app users with new passwords…"
api_pw=$(openssl rand -hex 24)
auth_pw=$(openssl rand -hex 24)
worker_pw=$(openssl rand -hex 24)
psql_remote -v api_pw="$api_pw" -v auth_pw="$auth_pw" -v worker_pw="$worker_pw" < scripts/staging-db-users.sql
auth_secret=$(openssl rand -hex 32)

url() { echo "postgresql://$1:$2@$3/$db_name$4"; }
umask 077
cat > .env.staging <<EOF
# Staging settings for running scripts from this computer (git-ignored; never commit).
DATABASE_URL=$owner_url
API_DATABASE_URL=$(url obh_api "$api_pw" "$host" "?sslmode=require")
AUTH_DATABASE_URL=$(url obh_auth "$auth_pw" "$host" "?sslmode=require")
WORKER_DATABASE_URL=$(url obh_worker "$worker_pw" "$host" "?sslmode=require")
BETTER_AUTH_SECRET=$auth_secret
BETTER_AUTH_URL=$api_url
WEB_ORIGIN=$web_origin
EOF

cat <<EOF

✓ Done. Staging database ready; local settings saved in .env.staging (git-ignored).

Paste these into Render → obh-api-staging → Environment (they use Render's internal address):

API_DATABASE_URL=$(url obh_api "$api_pw" "$internal_host" "")
AUTH_DATABASE_URL=$(url obh_auth "$auth_pw" "$internal_host" "")
WORKER_DATABASE_URL=$(url obh_worker "$worker_pw" "$internal_host" "")
BETTER_AUTH_SECRET=$auth_secret
BETTER_AUTH_URL=$api_url
WEB_ORIGIN=$web_origin
API_DOCS_ENABLED=true
NODE_VERSION=22
COREPACK_ENABLE_DOWNLOAD_PROMPT=0

These passwords are shown only now (and kept in .env.staging). Do not paste them anywhere else.
EOF
