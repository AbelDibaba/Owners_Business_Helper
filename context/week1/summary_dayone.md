# Day Summary — Day 1 (Week 1), Dec 15, 2026

## What I worked on today

Day 1 had two halves. In the first half we checked our access (GitHub, Supabase) and then made a big design change: we dropped Supabase and moved to plain PostgreSQL, with Better Auth for login and Cloudflare R2 for files. All design docs were updated with your approval. In the second half we built the empty skeleton of the project. That means one code repository holding the web app, the API, the worker and shared code, plus a local database in Docker, the first database migration, and a health check that proves the API can reach the database.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | Checked GitHub and Supabase access | Roadmap: Week 1 setup | ✅ Done |
| 2 | Fixed doc names, paths and week numbers in CLAUDE.md | CLAUDE.md | ✅ Done |
| 3 | Moved the design from Supabase to plain PostgreSQL in all docs | Architecture, Database Design, API, Roadmap | ✅ Done |
| 4 | Chose Better Auth for login, with owner-issued temporary passwords until SMS | Architecture §1, §9; Database Design; API §2; Roadmap | ✅ Done |
| 5 | Git repository, `main` branch with the docs, Day 1 branch | Roadmap: Week 1 "Repository" | ✅ Done |
| 6 | pnpm monorepo: `apps/web`, `apps/api`, `apps/worker`, `packages/shared` | Architecture §1 (Repository layout), §3, §4 | ✅ Done |
| 7 | Local PostgreSQL 17 in Docker | Architecture §10 (Local environment); Database Design "Environments" | ✅ Done |
| 8 | dbmate set up; first migration (schemas `private` and `auth`, `pg_trgm`) | Architecture §5; Database Design "Approach and conventions", "Platform services" | ✅ Done |
| 9 | `GET /api/v1/health`, with tests | API §12 (Webhooks and server-to-server, `/health`) | ✅ Done |
| 10 | Render, Cloudflare Pages, GitHub Actions pipeline | Roadmap: Week 1 | ⏳ Not started |
| 11 | MVP table migrations, RLS, audit trigger, login, `/me`, layout | Roadmap: Week 1 | ⏳ Not started |

## Decisions made (with your input)

- **Local database instead of a cloud dev project.** Dev runs on local Docker; staging and production are hosted. Chosen because it is free, fast and keeps dev separate from real data.
- **Supabase dropped; plain PostgreSQL.** Chosen because it avoids lock-in and a costly migration later. The parts that replace it:
  - **Hosting:** PostgreSQL 17 in Docker locally; Render Postgres for staging and production. Chosen because the API is already on Render.
  - **Migrations:** dbmate with plain SQL files in `db/migrations`. Chosen over Prisma because RLS policies, helper functions, triggers, money views and roles are all plain SQL, which Prisma's schema cannot describe.
  - **Database access:** `pg` (node-postgres) with plain SQL, no ORM. Changed from `postgres.js` so there is only one PostgreSQL library, the same one Better Auth uses.
  - **Files:** Cloudflare R2, private bucket, signed links.
  - **Live updates:** WebSocket from the API (@fastify/websocket), fed by PostgreSQL LISTEN/NOTIFY.
  - **Security:** keep row-level security. The API sets the current user at the start of each transaction.
- **Login: Better Auth**, with the phone-number, bearer and admin plugins. Phone + password at MVP; UUID ids (you confirmed Better Auth supports them).
- **No SMS provider yet:** the owner gives each new user a temporary password by hand, and the user must change it at first login. The owner also resets forgotten passwords. SMS codes come when the provider is ready.
- **Telegram is not used for login.** The bot stays in Week 5.
- **Branch from `main`** for Day 1 (`day1/monorepo-and-local-postgres`).

Decisions I made today that you should check:
- The local database uses **port 54320**, because another project's PostgreSQL already uses 5432 on this Mac.
- **No extra TypeScript runner.** Node 22.18 and newer run `.ts` files directly, so no tsx or ts-node dependency was added.
- **Health check response when the database is down.** The API doc shows only the "ok" example. I made it return HTTP 503 with `{ "status": "degraded", "db": "down" }`, so the uptime monitor raises an alert. This adds to the API contract and needs your approval (see below).

## Design doc changes

All approved by you in this session:

- **CLAUDE.md:** doc file names corrected to the real files in `Docs/`. The no-edit rule now lists PRD, Roadmap, Architecture, Database Design and API Documentation. Week numbers corrected to Week 2 = Days 6–10 and Week 3 = Days 11–15. The context folder renamed to lowercase `context`.
- **Roadmap:**
  - Week 1 first bullet: now "PostgreSQL in Docker for development and Render Postgres for staging and production, dbmate migrations".
  - "Login:" note: adds owner-issued temporary passwords until SMS.
  - Week 1 login: "Login (phone + password, Better Auth)".
  - Week 2: "Invite members by phone with an owner-issued temporary password".
  - Conflict rules: presence over the API's WebSocket.
  - Risk table: "Database and API response time from Ethiopia".
- **Architecture:**
  - Intro and §1 tech stack: rows for Database, Migrations, Login (Better Auth), File storage (R2) and Live updates (WebSocket); Database access is now `pg`.
  - §2 diagram and "who talks to what": updated.
  - §3 web `lib/` and §4 plugins and request flow: Better Auth session check; transaction per request setting the user.
  - Roles: `app_api`, `app_worker` and `app_auth`.
  - §5: `db/migrations` with dbmate.
  - §6: presence and live feed over WebSocket.
  - §8 diagram and §9 security: Better Auth, temporary passwords, database sessions.
  - §10 environments and backups.
  - §11 cost: Render Postgres and R2; total about USD 30–60.
  - §13 decisions: Plain PostgreSQL and Better Auth rows; No ORM reason.
  - §14 open items.
- **Database Design:**
  - Platform, Schemas (`public`, `auth`, `private`), Tenancy (`private.current_user_id()`) and Keys rows.
  - `profile` row: same id as `auth.user`; adds `must_change_password`.
  - Better Auth tables row.
  - R2 file storage paragraph.
  - RLS helpers, uniqueness, roles (`app_api`, `app_worker`, `app_owner`) and backups.
  - "Supabase setup" renamed to "Platform services" and rewritten; Environments; Region.
- **API Documentation:**
  - Authentication convention (bearer token from Better Auth).
  - §2: Better Auth endpoints at `/api/v1/auth`: sign-in with phone, sign-out, change password.
  - Invite returns `temporaryPassword`; new owner-only `reset-password` endpoint.
  - The Supabase SMS hook was removed.
  - Upload goes to R2; live updates over `/api/v1/live`.
- **PRD:** no change.

## What each thing does, explained simply

**What I did:** I set up the empty workshop where the app will be built, and connected it to its own private storeroom of information.

**Why I did it:** Every later feature needs a place to live and a place to keep its data, so this comes first.

**Tools/files I touched:**
- **Git** (a tool that saves every version of the project, like a photo album of every change) and **GitHub** (an online home for that album).
- **pnpm monorepo** (pnpm installs ready-made building blocks; a monorepo keeps several related projects in one folder).
- **PostgreSQL** (the database: a very organised filing cabinet for all the business information).
- **Docker** (a tool that runs programs in sealed boxes on your computer, so they don't interfere with anything else).
- **dbmate** (a tool that applies numbered instruction sheets that change the shape of the database).
- **Fastify** (the framework for the API, the waiter between the app screen and the filing cabinet).
- **React and Vite** (React builds the screens people see; Vite turns that code into a web page quickly).
- **Vitest and Supertest** (tools that automatically check the code still works).
- **Better Auth** (a ready-made, well-tested login system: the doorman who checks who you are).
- **Cloudflare R2** (an online locker for photos and PDFs such as receipts).

**How it helps the project:**
- **The single folder** holds four parts: the screens, the API, the worker for background jobs, and shared rules. It's like one building with four rooms that share one front door and one set of house rules, so nothing gets out of sync.
- **The local database runs in Docker on port 54320.** Think of it as a practice kitchen at home. You can burn things there without touching the restaurant's real kitchen (staging and production).
- **The first migration** created two private rooms in the filing cabinet. One is for internal records, and one is for the login system's records. It also switched on a "fast search" feature for names and serial numbers. A migration is like a numbered page in a renovation plan: page 1 says "build these two rooms". We tested taking the room back out and building it again, so mistakes can be undone.
- **The health check** is a special address, `/api/v1/health`. Anyone can ask "are you alive, and can you reach the filing cabinet?" It answers "ok", or "degraded" if the cabinet is unreachable. It's like a shop's "Open" sign that also turns red when the stockroom door is jammed.
- **The tests** check this answer automatically, both when the database works and when it doesn't. It's like a smoke alarm you test by holding a match to it.
- **Supabase was replaced** by separate, simpler parts that we own. That's like moving from a furnished rental flat to your own house. A bit more setting up now, but no painful move later.

**Baby-version explanation:** Imagine you're building a house. Today I poured the foundation and put up the empty frame for four rooms. I connected the water main (the database) and turned on a tap to prove water comes out (the health check). Before that, we changed the plans so we own the land instead of renting it, and wrote the changes into the blueprints.

## What's blocked / waiting on you

- **Approve the health check's "database down" answer.** Proposed API doc wording, section 12, `/health` row: "`{ "status": "ok", "db": "ok", "version": "1.4.2" }`; when the database cannot be reached, HTTP 503 with `{ "status": "degraded", "db": "down", "version": ... }`".
- **Merge the Day 1 branch into `main`?**
- **How to split the rest of Week 1 across Days 2–5.** The Roadmap lists Week 1 as one block, without separate days.
- **Render, Cloudflare and GitHub Actions accounts and settings,** needed before the deploy pipeline.
- **The repository is public.** It contains the PRD with details about the owner's businesses. Consider making it private.

## What I plan to do next

- **Mapped to Roadmap** (Week 1):
  - MVP table migrations (account, business, location, profile, role, membership, access_grant, ...).
  - Database roles, RLS helper functions and policies, and the audit trigger.
  - Better Auth login, `/me`, app layout and business switcher.
  - Render, Cloudflare Pages and GitHub Actions.
  - Test Better Auth's admin API for creating a phone + temporary-password user. This is an open item in Architecture §14.
- **Mapped to PRD:** USR-1 (invite users by phone, roles per business) foundations; security NFR (phone login, server-side permissions).

## Files changed today

- `CLAUDE.md`: corrected doc names, paths and week numbers.
- `Docs/*`: Supabase → plain PostgreSQL, Better Auth and R2 (see "Design doc changes").
- `.gitignore`, `.env.example`: ignore rules; local settings template (the real `.env` is not committed).
- `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tsconfig.base.json`: monorepo setup and scripts (`db:up`, `db:migrate`, `test`, ...).
- `docker-compose.yml`: local PostgreSQL 17 on port 54320.
- `db/migrations/20261215000000_create_schemas.sql`: schemas `private` and `auth`, extension `pg_trgm`.
- `packages/shared/src/health.ts` (+ test): shared health response schema (Zod).
- `apps/api/src/app.ts`, `db.ts`, `index.ts`: Fastify app with `GET /api/v1/health` and the connection pool.
- `apps/api/test/health.test.ts`: database-up and database-down tests.
- `apps/worker/src/index.ts`: worker placeholder (pg-boss comes with the first job).
- `apps/web/*`: React 18 + Vite page that shows the API and database status.
- `README.md`: local setup steps.
- `context/week1/summary_dayone.md`, `context/STATE.md`: this summary and the project state.
