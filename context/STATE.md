# Project State

Last updated: Dec 15, 2026 (end of Day 1)

## Where we are

- **Current day:** Day 1 done (Week 1, "Setup and foundations"). Next: Day 2.
- **Branch:** `day1/monorepo-and-local-postgres` (waiting for merge approval into `main`).
- **Latest summary:** `context/week1/summary_dayone.md`.
- **The Roadmap has no per-day split for Week 1.** Ask the user how Days 2–5 divide the remaining Week 1 work.

## Standing decisions (one line each)

- No Supabase. Plain PostgreSQL 17: Docker locally (port 54320), Render Postgres for staging and production.
- Migrations: dbmate, plain SQL in `db/migrations` (up and down sections; schema dump off).
- Database access: `pg` (node-postgres) with plain SQL, no ORM; per-request transaction sets `app.user_id` for RLS.
- RLS stays: helpers in `private` read `private.current_user_id()`. Roles: `app_api` (RLS applies), `app_worker` (bypasses RLS), `app_auth` (`auth` schema only), `app_owner` (migrations).
- Login: Better Auth (phone-number, bearer and admin plugins), mounted at `/api/v1/auth`, UUID ids, tables in the `auth` schema.
- Better Auth needs an email per user, so phone-only users get an internal placeholder email.
- `profile.id` = `auth.user.id`; `profile.must_change_password` is used for temporary passwords.
- Until an SMS provider exists, the owner gives temporary passwords by hand and resets forgotten ones. SMS codes come later (R4).
- Telegram is not used for login. The Telegram bot stays in Week 5.
- Web hosting: Cloudflare Worker `owners-business-helper` serving static assets (`apps/web/wrangler.jsonc`), not Pages; deploy command `npx wrangler deploy --config apps/web/wrangler.jsonc`.
- Files: Cloudflare R2, signed URLs issued by the API. Buckets created Dec 15 (location hint weur): `obh-documents-staging`, `obh-documents-prod`. R2 access keys for the API are created later, with the documents feature.
- Live updates: WebSocket at `/api/v1/live` (@fastify/websocket) fed by PostgreSQL LISTEN/NOTIFY; presence kept in API memory.
- Stack as in Architecture §1: React 18 + Vite, Fastify, Zod, TanStack Query, Tailwind + shadcn/ui, pg-boss, Vitest + Supertest + Playwright.
- TypeScript runs directly on Node ≥ 22.18 (type stripping); no tsx. Imports use `.ts` extensions; `erasableSyntaxOnly` is on (no enums).
- Branch per day, named `dayN/<topic>`; commit and push at end of day; ask before merging to `main`.

## Conventions

- Workspace packages: `@obh/web`, `@obh/api`, `@obh/worker`, `@obh/shared`.
- API routes are registered under the `/api/v1` prefix in `apps/api/src/app.ts`.
- API tests need the local database running (`pnpm db:up`).
- Local settings are in `.env` (copied from `.env.example`, never committed).

## Open items

- **Waiting for approval:** the `/health` "database down" response (HTTP 503, `{status: "degraded", db: "down"}`) needs an API doc update. Wording is in the Day 1 summary.
- **Waiting for approval:** merge Day 1 branch into `main`.
- Split Days 2–5 of Week 1.
- Check whether Render Postgres allows `CREATE ROLE` for the app roles before writing the roles and RLS migration.
- Test Better Auth's admin API for creating phone + temporary-password users (Architecture §14).
- Render, Cloudflare Pages and GitHub Actions setup needs the user's accounts.
- No linter configured yet (the CI plan mentions lint). Ask before adding ESLint.
- The GitHub repo is public and contains business details from the PRD. The user may want it private.
- The Supabase project `Owners_Business_Helper` is unused; the user can delete it.
