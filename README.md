# Owner Business Helper

One app for the owner to run several businesses: escalations, tasks, money, documents and pipelines.
Design docs are in `Docs/`; working rules are in `CLAUDE.md`; current progress is in `context/STATE.md`.

## Layout

```
apps/web        React 18 + Vite web app (PWA later)
apps/api        Node.js + Fastify API at /api/v1
apps/worker     Background jobs (pg-boss, added with the first job)
packages/shared Zod schemas and types shared by web and API
db/migrations   SQL migrations, applied with dbmate
```

## Local setup

Needs Node 22.18 or newer, pnpm and Docker Desktop.

```sh
pnpm install
cp .env.example .env              # local settings; never commit .env
pnpm db:up                        # PostgreSQL 17 in Docker on port 54320
pnpm db:migrate                   # apply migrations
pnpm db:dev-users                 # local login users for the api, auth and worker roles
pnpm storage:up                   # file storage (SeaweedFS, stands in for R2) on port 8333, with its bucket
pnpm --filter @obh/api seed:dev   # sample owner, three businesses and a manager
pnpm dev:api                      # http://localhost:3000/api/v1/health
pnpm dev:web                      # http://localhost:5173
```

Sample logins (local only):

| Who | Phone | Password |
| --- | --- | --- |
| Owner | 0911 000 001 | owner-dev-pass |
| Manager (temporary password; must change it) | 0911 000 002 | manager-temp-pass |

Running the seed again puts the manager back on the temporary password.

## API reference and Postman

With `API_DOCS_ENABLED=true` (the default in `.env.example`), the running API serves:

- http://localhost:3000/api/docs: Swagger UI, for browsing and trying the endpoints.
- http://localhost:3000/api/docs/json: the OpenAPI 3.1 file.

To use it in Postman:
1. Choose **Import**, paste `http://localhost:3000/api/docs/json`, and import it as a collection.
2. Call `POST /api/v1/auth/sign-in/phone-number` with `{ "phoneNumber": "+251911000001", "password": "owner-dev-pass" }`.
3. Copy the `set-auth-token` response header into the collection's **Authorization** setting as a Bearer token.

Production runs with `API_DOCS_ENABLED=false`, so the reference is not public.

## Checks

```sh
pnpm typecheck
pnpm test          # unit, API and database tests (needs the database)
pnpm test:e2e      # browser tests; starts the API and web app, seeds sample data
pnpm db:check      # applies, rolls back and re-applies every migration
```

`pnpm db:check` rebuilds the local database from empty, which clears local data. Run the seed again afterwards.
GitHub Actions runs all of these on every pull request.

## Staging (Render + Cloudflare)

Staging = the Cloudflare Worker `owners-business-helper` (web, deploys from `main`) talking to the
Render web service `obh-api-staging` and the Render Postgres database `obh-staging` (Architecture §10).

One-time setup:

1. **Render database:** New → Postgres. Name `obh-staging`, database `obh_staging`, region
   Frankfurt, PostgreSQL 17, plan Free. A free database is deleted 30 days after creation unless
   upgraded (14 days' grace), so upgrade it before real data goes in.
2. **Render web service:** New → Web Service → this GitHub repo, branch `main`, region Frankfurt, plan Free.
   - Build command: `npx --yes pnpm@12.14.0 install --frozen-lockfile`
   - Start command: `node apps/api/src/index.ts`
   - Health check path: `/api/v1/health`
   - Settings → Build & Deploy → Auto-Deploy: **Off** (GitHub Actions deploys after migrating).
3. **Database users and settings:** with Docker running, from the repo root:
   `bash scripts/setup-staging-db.sh "<External Database URL>" https://<api>.onrender.com https://<worker>.workers.dev`.
   It migrates the database, creates the three app users with new passwords, writes `.env.staging`
   (git-ignored) and prints the settings to paste into the web service's Environment.
4. **GitHub secrets** (repo → Settings → Secrets and variables → Actions):
   `STAGING_DATABASE_URL` = the `DATABASE_URL` line of `.env.staging`;
   `RENDER_STAGING_DEPLOY_HOOK_URL` = Render web service → Settings → Deploy Hook.
5. **Cloudflare build variable:** Worker → Settings → Build → Variables: `VITE_API_URL` = `https://<api>.onrender.com`, then redeploy.
6. **File storage (documents and receipts):** Cloudflare → R2 → bucket `obh-documents-staging`:
   - Settings → CORS policy: allow origin `https://<worker>.workers.dev`, methods `PUT`, `GET`, `HEAD`,
     headers `*` (the browser uploads straight to the bucket with a signed link).
   - R2 → Manage API tokens → Create token with "Object Read & Write" on that bucket only.
   - Render web service → Environment: `S3_ENDPOINT` = `https://<account id>.r2.cloudflarestorage.com`,
     `S3_REGION` = `auto`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` = the token's keys,
     `S3_BUCKET` = `obh-documents-staging`. Without them the API runs, but uploads answer an error.
7. **The owner's login:** `pnpm --filter @obh/api create-owner:staging --phone 09… --name "…" --account "…"`
   prints a temporary password; he picks his own at first sign-in, then adds his businesses.
8. **Telegram bot (notifications):**
   - In Telegram, open **@BotFather** → `/newbot` → pick a name (e.g. "Owner Business Helper") and a
     username ending in `bot`. BotFather replies with the bot's **token**: keep it secret.
   - Render web service → Environment: `TELEGRAM_BOT_TOKEN` = the token, `TELEGRAM_BOT_USERNAME` = the
     username (without @), `TELEGRAM_WEBHOOK_SECRET` = a long random value of letters, digits, `_` and `-`
     (for example the output of `openssl rand -hex 32`). Save; Render restarts the API.
   - On start the API tells Telegram to send bot messages to `<BETTER_AUTH_URL>/api/v1/hooks/telegram`,
     and runs the delivery jobs (pg-boss) itself until the separate worker service is added.
   - Check: in the app, Notifications → Connect Telegram → open the bot → Start. The bot answers
     "Connected", and new notifications arrive in Telegram.
   - Locally: create a second bot for development, put its token and username in `.env` and leave
     `TELEGRAM_WEBHOOK_SECRET` empty: the API then polls Telegram instead.

After that, every merge to `main` runs CI, migrates staging and deploys the API; Cloudflare deploys the web app.
A free Render service sleeps after a while without visits, so the first request can take about a minute.
