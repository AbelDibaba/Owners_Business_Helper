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

## Checks

```sh
pnpm typecheck
pnpm test          # unit, API and database tests (needs the database)
pnpm test:e2e      # browser tests; starts the API and web app, seeds sample data
pnpm db:check      # applies, rolls back and re-applies every migration
```

`pnpm db:check` rebuilds the local database from empty, which clears local data. Run the seed again afterwards.
GitHub Actions runs all of these on every pull request.
