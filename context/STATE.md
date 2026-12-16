# Project State

Last updated: Dec 16, 2026 (end of Day 8, Week 2)

## Where we are

- **Current day:** Day 8 done (escalations API with decisions, activity feed, inbox, raise and detail screens). Next: Day 9, one-tap decision buttons on the phone, then tasks.
- **Week 2 plan (agreed):** Day 9: one-tap decisions on the phone, then tasks. Day 10: task views (my tasks, overdue) and Render staging. The user has no Render account yet, so give step-by-step instructions.
- **Branch:** `day8/escalations`, PR open against `main`. The user merges; do not merge. Day 7 (PR #12) is in `main`. Always branch from `main` and target `main`.
- **Latest summaries:** `context/week2/summary_dayeight.md` (Days 6–7: `summary_daysix.md`, `summary_dayseven.md`); last week: `context/week1/summary_weekone.md`.
- **Live web app** (no API yet): https://owners-business-helper.abelassefa1292.workers.dev. It deploys from `main` (build `pnpm --filter @obh/web build`, deploy `npx wrangler deploy --config apps/web/wrangler.jsonc`). Cloudflare preview builds are off; the GitHub `check` job is the PR gate.

## Standing decisions (one line each)

- **Database:** plain PostgreSQL 17: Docker locally (port 54320), Render Postgres for staging (free) and production (paid).
- **Migrations:** dbmate, plain SQL in `db/migrations` (up and down). `pnpm db:check` = all up, all down, all up, then re-grants the dev users. It clears local data.
- **Database access:** `pg`, no ORM. `withUser(pool, userId, fn)` runs a transaction with `app.user_id` and `app.source_type` set.
- **Database users:** `obh_api` (`app_api`, RLS, no DELETE except `role_permission`), `obh_auth` (auth schema only), `obh_worker` (allow-all policies). Local passwords are in `scripts/dev-db-users.sql`.
- **Login:** Better Auth 1.7.30 at `/api/v1/auth` with the phone-number, bearer and admin plugins. No self sign-up; password min 8; telemetry off; SMS codes refuse until a provider exists.
- **Auth tables:** snake_case via field mapping; ids UUID v7 (`@obh/shared/server`); `profile.id` = `auth.user.id`. `createUserWithProfile()` (apps/api/src/users.ts) uses placeholder email `<digits>@phone.users.invalid` and sets the phone via `internalAdapter.updateUser`.
- **Temporary passwords:** the owner hands them out until SMS exists. `profile.must_change_password` is cleared only by the user's own `/change-password` (database hook).
- **`/me`:** profile, `mustChangePassword`, account, memberships (role, `canSeeMoney`, permissions `["*"]` or `module.action`).
- **API docs:** Swagger at `/api/docs` (JSON `/api/docs/json` for Postman) when `API_DOCS_ENABLED=true`. Schemas come from shared Zod (`toJsonSchema()`); auth endpoints are hand-written in `openapi.ts`. Every new route needs `schema` (tags, summary, response).
- **Templates:** Import and sales, Distribution, Structured organization, Blank (ids `01930000-0000-7000-8000-00000000000{1..4}`); `config` holds description, sector, modules, checklist.
- **Modules (MVP):** escalations, tasks, money, contacts, documents, notes, calendar, reports, pipelines, units (`MODULES` in shared). Every business has a `business_module` row for each; no template = escalations, tasks, notes.
- **New business:** starts `registering` unless `alreadyOperating`; the owner switches it to active. Creating it adds the owner's membership (Owner role; created if missing), modules, checklist and locations.
- **Business settings:** only the owner changes businesses, modules, locations and checklist; members read them.
- **Standard roles** (created per account by `GET /roles` for the owner): Manager, Staff, Board member, Assistant, Accountant, with defaults in `STANDARD_ROLES` (`apps/api/src/routes/members.ts`). Standard roles keep their names; the Owner role is never listed, assigned or edited. `PATCH /roles` replaces the whole permission list.
- **Invites:** `POST /businesses/{id}/members` normalizes the phone, creates the login if new (temporary password like `h7kq-m3xz-9tdp`, shown once, with a "Copy message"), or adds an existing login (`temporaryPassword: null`). A removed member is added back on the same membership row.
- **Password reset by the owner:** only for people whose every active membership is in his account, and never for an account owner. It signs them out everywhere and sets `must_change_password`.
- **Worker pool in the API:** used only for finding a login by phone and the reset check (they look past one owner's businesses). `buildApp({ workerPool })` turns on the member routes.
- **Escalations:** types approval, problem, big_debtor, info; priority `normal`/`high`/`urgent` (shared with tasks; checked in the API, not the DB); codes `ES-001`. Lists sort urgent first, then newest. Approve, reject and convert need `escalations.approve` (the owner always has it); comment is for deciders and the raiser; a decided item gets 422 `escalation_not_open`. The raiser may edit or withdraw while open (RLS migration `20261216000000`).
- **Activity and notifications:** `recordActivity()` / `notify()` in `apps/api/src/activity.ts`. Every escalation step is an activity row (the comment text is the summary). Notification rows are only stored (to the owner on raise, the raiser on a decision, the assignee on a task); Week 5 shows and sends them.
- **Lists:** `page()` in `routes/common.ts`; the cursor is the next offset.
- **Module off = no new work:** call `requireModule(db, businessId, module)` on every create, edit or decide (422 `BUSINESS_RULE`, `details.rule: 'module_off'`, even for the owner). Reads stay allowed. A missing `business_module` row counts as on. The screens offer only businesses with the module on.
- **Role scope** (`all`/`own`/`assigned`) is stored, but `private.can()` doesn't check it yet. Enforce it with tasks (Day 9).
- **Input and errors in the API:** handlers validate with the shared Zod schemas (`parse()` in `apps/api/src/http.ts`); Fastify's own validator and serializer are switched off. Throw `HttpError`; Postgres 42501 → 403, 23505 → 409.
- **Updates:** `updateVersioned()` (in `routes/common.ts`, with `checkAccess`, `ownedAccountId`) gives 409 `VERSION_CONFLICT` with `details.current`.
- **Errors:** `{ error: { code, message, details } }`. Better Auth endpoints use their own format.
- **RLS:** full members read; `private.can()` is needed to create or edit (the owner is always allowed); outside parties (`membership.contact_id`) see only granted records; settings are owner-only; the General space is owner-only (plus a task's assignee).
- **Money:** `money_entry` needs `can_see_money`. Read `escalation_v`, `note_v` and `unit_v`; rebuild them when their tables gain columns.
- **New tables need:** standard columns, the `touch_row` and `audit_row` triggers, RLS enabled, `worker_all` plus `app_api` policies.
- **Formats:** phone in E.164 (`normalizeEthiopianPhone`); codes from `private.next_code()` (SH-001); `fiscal_year_start` as MM-DD.
- **Audit:** `private.audit_log` is partitioned monthly (13 months plus a default). A worker job will add months later.
- **Files:** Cloudflare R2 buckets `obh-documents-staging` and `obh-documents-prod`. Keys come with the documents feature.
- **Web hosting:** Cloudflare Worker `owners-business-helper` (`apps/web/wrangler.jsonc`), not Pages.
- **Web app:** React 18, React Router 7 (v8 needs React 19), TanStack Query, Tailwind 4, i18next (en/am). Session token in localStorage, sent as a bearer token.
- **TypeScript:** runs directly on Node ≥ 22.18; `.ts` import extensions; `erasableSyntaxOnly` (no enums, no constructor parameter properties). The root package is `"type": "module"`.
- **Tests:** API files run one at a time. Test phones: DB +25191799…, auth +2519178/9…, business +2519176/7…, members +2519173/4/5…, escalations +2519167/8/9…, dev seed +251911000001/2. Browser tests name throwaway data `E2E …` (people on 09172…), and the global setup archives it.
- **CI:** db:check, dev users, typecheck, tests, web build, Playwright (Pixel 7) with the dev seed.
- **Git:** branch per day, named `dayN/<topic>`; commit and push at end of day; open a PR against `main`; the user merges.

## Conventions

- **Workspace packages:** `@obh/web`, `@obh/api`, `@obh/worker`, `@obh/shared` (`@obh/shared/server` for Node-only helpers).
- **API routes:** under `/api/v1` in `apps/api/src/app.ts`. Protected routes use the `requireUser` preHandler, then `withUser(apiPool, …)`.
- **Local setup:** the steps and sample logins are in `README.md`.

## Open items

- **Day 8 PR** is waiting for the user to merge.
- **Escalation attachments** (ESC-1) wait for documents and R2 in Week 3. Approval rules (ESC-3) are P2.
- **Amounts:** people without money visibility can enter an amount but not read it back.
- **Outside-party grants** (`/members/{id}/grants`, clearing agent) wait for Week 4 pipelines.
- **Checklist titles** from templates are stored in English; translating them is not decided yet.
- **A brand-new owner with no business** sees no "Add business" button: the web app treats "owner" as holding `*` in some business. Revisit when accounts can be created.
- **Render staging (Day 10):** API and Postgres; the roles migration (check `CREATE ROLE` is allowed); strong DB passwords; `BETTER_AUTH_SECRET`; `API_DOCS_ENABLED=true`; CORS plus exposing `set-auth-token` for the web Worker.
- **Security:** sign-out after inactivity on shared computers; confirm Better Auth's rate limit on staging; limit the profile fields a user may update themselves.
- **Task status values** are to be decided on Day 9 (priority is settled: normal/high/urgent).
- **A native-speaker review** of `apps/web/src/locales/am.json`.
- **Housekeeping:** the repo is public (the user may make it private); a branch rule requiring CI; delete the unused Supabase project.
