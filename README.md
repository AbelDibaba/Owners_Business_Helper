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
cp .env.example .env      # local settings; never commit .env
pnpm db:up                # PostgreSQL 17 in Docker on port 54320
pnpm db:migrate           # apply migrations
pnpm dev:api              # http://localhost:3000/api/v1/health
pnpm dev:web              # http://localhost:5173
pnpm test                 # needs the database running
```
