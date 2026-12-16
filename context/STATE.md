# Project State

Last updated: Dec 15, 2026 (end of Day 6, Week 2)

## Where we are

- **Current day:** Day 6 done (businesses from templates, modules, locations, setup checklist). Next: Day 7, invites.
- **Week 2 plan (agreed):**
  - Day 6: businesses and templates;
  - Day 7: invite members by phone with a temporary password, roles, money visibility, reset password;
  - Day 8: escalations API and inbox;
  - Day 9: one-tap decisions on the phone, then tasks;
  - Day 10: task views (my tasks, overdue) and Render staging. The user has no Render account yet; give step-by-step instructions on Day 10.
- **Branch:** `day6/businesses-templates`, PR open against `main`. The user merges; do not merge. Everything up to the OpenAPI PR (#10) is in `main`. Always branch from `main` and target `main`.
- **Latest summaries:** `context/week2/summary_daysix.md`; last week: `context/week1/summary_weekone.md`.
- **Live web app** (no API behind it yet): https://owners-business-helper.abelassefa1292.workers.dev. The Cloudflare production deploy now works: build `pnpm --filter @obh/web build`, deploy `npx wrangler deploy --config apps/web/wrangler.jsonc`.

## Standing decisions (one line each)

- **Database:** no Supabase. Plain PostgreSQL 17: Docker locally (port 54320), Render Postgres for staging (free, rebuilt monthly) and production (paid).
- **Migrations:** dbmate, plain SQL in `db/migrations` (up and down). `pnpm db:check` = all up, all down, all up, then re-grants the dev users. It clears local data.
- **Database access:** `pg`, no ORM. `withUser(pool, userId, fn)` runs a transaction with `app.user_id` and `app.source_type` set.
- **Database users:** `obh_api` ∈ `app_api` (RLS applies, no DELETE except `role_permission`); `obh_auth` ∈ `app_auth` (auth schema only, search_path auth); `obh_worker` ∈ `app_worker` (allow-all policies). Local passwords are in `scripts/dev-db-users.sql`; staging and production need their own.
- **Login:** Better Auth 1.7.30 at `/api/v1/auth` with the phone-number, bearer and admin plugins. No self sign-up; password min 8; telemetry off; SMS codes refuse until a provider exists.
- **Auth tables:** `auth.user`, `session`, `account`, `verification` with snake_case columns via field mapping. Ids are UUID v7 from `@obh/shared/server`. `profile.id` = `auth.user.id` (FK).
- **Creating users:** `createUserWithProfile()` (apps/api/src/users.ts). Placeholder email `<digits>@phone.users.invalid`; the phone is set via `internalAdapter.updateUser` and marked verified.
- **Temporary passwords:** the owner hands them out until SMS exists. `profile.must_change_password` is cleared only by the user's own `/change-password` (database hook).
- **Telegram:** not used for login; the bot stays in Week 5.
- **`/me`:** profile, `mustChangePassword`, account (owned first), memberships with role, `canSeeMoney`, permissions (`["*"]` for the owner, else `module.action`).
- **API docs:** `@fastify/swagger` + `@fastify/swagger-ui` at `/api/docs` (JSON at `/api/docs/json`, for Postman), on only when `API_DOCS_ENABLED=true` (local and staging). Route schemas come from shared Zod via `toJsonSchema()`; the Better Auth endpoints are hand-written in `apps/api/src/openapi.ts`. Every new route needs `schema` (tags, summary, response).
- **Templates:** four built-in ones (PRD names): Import and sales (e.g. EV), Distribution (e.g. soft drinks), Structured organization (e.g. SACCO), Blank. Fixed ids `01930000-0000-7000-8000-00000000000{1..4}`; `config` holds description, sector, modules, checklist.
- **Modules (MVP):** escalations, tasks, money, contacts, documents, notes, calendar, reports, pipelines, units (`MODULES` in shared). Every business has a `business_module` row for each; no template = escalations, tasks, notes.
- **New business:** starts `registering` unless `alreadyOperating`; the owner switches it to active. Creating it adds the owner's membership (Owner role; created if missing), modules, checklist and locations.
- **Business settings:** only the owner changes businesses, modules, locations and checklist; members read them.
- **Input and errors in the API:** handlers validate with the shared Zod schemas (`parse()` in `apps/api/src/http.ts`); Fastify's own validator and serializer are switched off. Throw `HttpError`; Postgres 42501 → 403, 23505 → 409.
- **Updates:** `updateVersioned()` (in `routes/businesses.ts`) gives 409 `VERSION_CONFLICT` with `details.current`.
- **Errors:** `{ error: { code, message, details } }`. Better Auth endpoints use their own format.
- **RLS:** full members read; `private.can()` is needed to create or edit (the owner is always allowed); outside parties (`membership.contact_id`) see only granted records; settings are owner-only; the General space is owner-only (plus a task's assignee).
- **Money:** `money_entry` needs `can_see_money`. Read `escalation_v`, `note_v` and `unit_v`; rebuild them when their tables gain columns.
- **New tables need:** standard columns, the `touch_row` and `audit_row` triggers, RLS enabled, `worker_all` plus `app_api` policies.
- **Tables:** General-space tables carry `account_id`. Later-week FKs (`product_id`, `purchase_order_id`, `sale_id`) are added with those tables.
- **Formats:**
  - phone in E.164 (`normalizeEthiopianPhone` in shared);
  - codes from `private.next_code()`, e.g. SH-001;
  - `fiscal_year_start` as MM-DD;
  - `role_permission.action` includes `settings`.
- **Audit:** `private.audit_log` is partitioned monthly (13 months plus a default). A worker job will add months later.
- **Files:** Cloudflare R2 buckets `obh-documents-staging` and `obh-documents-prod`. Keys come with the documents feature.
- **Web hosting:** Cloudflare Worker `owners-business-helper` (`apps/web/wrangler.jsonc`), not Pages.
- **Web app:** React 18, React Router 7 (v8 needs React 19), TanStack Query, Tailwind 4, i18next (en/am). Session token in localStorage, sent as a bearer token.
- **Not yet used:** shadcn/ui and React Hook Form (add with the bigger forms).
- **TypeScript:** runs directly on Node ≥ 22.18; `.ts` import extensions; `erasableSyntaxOnly` (no enums, no constructor parameter properties). The root package is `"type": "module"`.
- **Tests:**
  - API test files run one at a time;
  - DB tests use phones +25191799…;
  - auth tests use random +2519178…/+2519179…;
  - business tests use random +2519176…/+2519177…;
  - browser tests name throwaway businesses `E2E …`; global setup archives leftovers;
  - the dev seed uses +251911000001/2.
- **CI:** db:check, dev users, typecheck, tests, web build, Playwright (Pixel 7) with the dev seed.
- **Git:** branch per day, named `dayN/<topic>`; commit and push at end of day; open a PR against `main`; the user merges.

## Conventions

- **Workspace packages:** `@obh/web`, `@obh/api`, `@obh/worker`, `@obh/shared` (`@obh/shared/server` for Node-only helpers).
- **API routes:** under `/api/v1` in `apps/api/src/app.ts`. Protected routes use the `requireUser` preHandler, then `withUser(apiPool, …)`.
- **Local setup:** the steps and sample logins are in `README.md`.

## Open items

- **Day 6 PR** is waiting for the user to merge.
- **Checklist titles** from templates are stored in English; translating them is not decided yet.
- **A brand-new owner with no business** sees no "Add business" button: the web app treats "owner" as holding `*` in some business. Revisit when accounts can be created.
- **Render staging (Week 2):**
  - API and Postgres;
  - roles migration on Render (check `CREATE ROLE` is allowed);
  - strong database user passwords;
  - `BETTER_AUTH_SECRET`;
  - `API_DOCS_ENABLED=true` on staging, `false` in production;
  - the web Worker calling the staging API (CORS, exposing the `set-auth-token` header).
- **Security:**
  - sign-out after inactivity on shared computers;
  - confirm Better Auth's rate limit on staging;
  - limit the profile fields a user may update themselves (column privileges).
- **Week 2 invites:** an owner-only endpoint using `createUserWithProfile` (worker pool), returning `temporaryPassword`, plus `reset-password`.
- **Fixed lists** for task status/priority and membership status, if the user wants them.
- **A native-speaker review** of `apps/web/src/locales/am.json`.
- **Housekeeping:** the repo is public (the user may make it private); a branch rule requiring CI; delete the unused Supabase project.
