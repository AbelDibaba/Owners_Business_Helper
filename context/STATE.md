# Project State

Last updated: Dec 16, 2026 (end of Day 10 and Week 2)

## Where we are

- **Current day:** Week 2 done (Day 10: task views, CORS, `/me` isOwner, staging scripts and deploy job). Next: Render staging setup by the user (README "Staging"), check Week 2 "Done when" on staging, then Week 3 (Days 11–15): money, quick log, contacts, documents.
- **Branch:** `day10/task-views-staging`, PR open against `main`. The user merges; do not merge. Day 9 (PR #14) is in `main`. Always branch from `main` and target `main`.
- **Latest summaries:** `context/week2/summary_weektwo.md` (week) and `summary_dayten.md`; Week 1: `context/week1/summary_weekone.md`.
- **Live web app = staging** (API not connected until Render is set up): https://owners-business-helper.abelassefa1292.workers.dev. Deploys from `main` via Cloudflare (`wrangler deploy --config apps/web/wrangler.jsonc`); preview builds off; GitHub `check` is the PR gate.

## Standing decisions (one line each)

- **Database:** PostgreSQL 17: Docker locally (port 54320), Render for staging (free) and production (paid).
- **Migrations:** dbmate, plain SQL in `db/migrations` (up and down). `pnpm db:check` = all up, all down, all up, then re-grants the dev users. It clears local data.
- **Database access:** `pg`, no ORM. `withUser(pool, userId, fn)` runs a transaction with `app.user_id` and `app.source_type` set.
- **Database users:** `obh_api` (`app_api`, RLS, no DELETE except `role_permission`), `obh_auth` (auth only), `obh_worker` (allow-all). Local passwords: `scripts/dev-db-users.sql`.
- **Login:** Better Auth 1.7.30 at `/api/v1/auth` with the phone-number, bearer and admin plugins. No self sign-up; password min 8; telemetry off; SMS codes refuse until a provider exists.
- **Auth tables:** snake_case via field mapping; ids UUID v7 (`@obh/shared/server`); `profile.id` = `auth.user.id`. `createUserWithProfile()` (`apps/api/src/users.ts`) uses a placeholder email.
- **Temporary passwords:** owner-issued until SMS exists; `must_change_password` clears only on the user's own `/change-password`.
- **`/me`:** profile, `mustChangePassword`, account (with `isOwner`; the web's `isOwner()` uses it), memberships (role, `canSeeMoney`, permissions `["*"]` or `module.action`).
- **API docs:** Swagger at `/api/docs` (JSON at `/api/docs/json`) when `API_DOCS_ENABLED=true`; schemas from shared Zod (`toJsonSchema()`, `'input'` for query strings); auth hand-written in `openapi.ts`. Every route needs `schema`.
- **New business:** starts `registering` unless `alreadyOperating`; the owner switches it to active. Creating it adds the owner's membership, modules, checklist and locations.
- **Standard roles** (created per account by `GET /roles` for the owner): Manager, Staff, Board member, Assistant, Accountant, (`STANDARD_ROLES`); the Owner role is never listed or edited.
- **Invites:** by phone; a new login gets a temporary password (`h7kq-m3xz-9tdp`, shown once, "Copy message"); an existing login gets `temporaryPassword: null`. A removed member returns on the same membership row.
- **Owner password reset:** only for people wholly inside his account, never an owner; signs them out everywhere.
- **Worker pool in the API:** only for finding a login by phone and the reset check. `buildApp({ workerPool })` turns on the member routes.
- **Escalations:** types approval, problem, big_debtor, info; priority `normal`/`high`/`urgent` (shared with tasks; API-checked); codes `ES-001`; urgent first, then newest. Approve, reject, convert need `escalations.approve` (owner always); comment: deciders and the raiser; decided → 422 `escalation_not_open`. The raiser may edit or withdraw while open.
- **One-tap decisions (web):** optional note above the buttons; Approve and Reject act on the first tap; Comment needs the note; "Make a task" opens a short form. No undo.
- **Tasks:** status `open`/`in_progress`/`done`/`cancelled`; overdue is computed (Addis Ababa date); `due=` filters unfinished only. The assignee may change only the status (unless tasks.edit in scope); complete twice → 422 `task_not_open`; archive: owner, creator, or edit-all. Notify assignee on assign, creator on done.
- **General space:** `businessId = general` for tasks (and their activity): the owner creates; the assignee may be anyone active in his account; RLS shows General tasks to the account owner and the assignee.
- **Activity and notifications:** `recordActivity()` / `notify()` in `apps/api/src/activity.ts` (General: `businessId: null` plus `accountId`). Every escalation and task step is an activity row. Notifications are only stored; Week 5 shows and sends them.
- **Module off = no new work:** call `requireModule(db, businessId, module)` on every create, edit or decide (422 `BUSINESS_RULE`, `details.rule: 'module_off'`, even for the owner). Reads stay allowed; a missing row counts as on. Screens offer only businesses with the module on.
- **Role scope** (API §13): `all` every record, `own` created by or assigned to me, `assigned` assigned to me. Enforced for tasks via `private.can_scoped(business, module, action, created_by, assignee)` in RLS and the API; other modules use `private.can()` until they are built. Task activity is visible only to people who can see the task.
- **Input and errors in the API:** `parse()` with shared Zod (`apps/api/src/http.ts`); Fastify's validator and serializer are off. Throw `HttpError`; Postgres 42501 → 403, 23505 → 409.
- **Updates:** `updateVersioned()` (in `routes/common.ts`, with `checkAccess`, `ownedAccountId`) gives 409 `VERSION_CONFLICT` with `details.current`.
- **Errors:** `{ error: { code, message, details } }` (Better Auth has its own).
- **RLS:** full members read; `private.can()` is needed to create or edit (the owner is always allowed); outside parties (`membership.contact_id`) see only granted records; settings are owner-only; the General space is owner-only (plus a task's assignee).
- **Money:** `money_entry` needs `can_see_money`. Read `escalation_v`, `note_v` and `unit_v`; rebuild them when their tables gain columns.
- **New tables need:** standard columns, the `touch_row` and `audit_row` triggers, RLS enabled, `worker_all` plus `app_api` policies.
- **Files:** R2 buckets `obh-documents-staging` / `-prod` (keys come with documents). Codes from `private.next_code()`; phones E.164.
- **Web hosting:** a Cloudflare Worker, not Pages; the current Worker is staging until launch. The web reads `VITE_API_URL` at build time (empty locally: Vite proxy).
- **Staging:** Render (Frankfurt, free) web service `obh-api-staging` (build `npx --yes pnpm@12.14.0 install --frozen-lockfile`, start `node apps/api/src/index.ts`, auto-deploy off) and Postgres `obh-staging` (free: deleted after 30 days unless upgraded). `scripts/setup-staging-db.sh` migrates, creates the app users with random passwords, writes `.env.staging`; `create-owner:staging` makes the owner. CI job `deploy-staging` (push to `main`): dbmate on `STAGING_DATABASE_URL`, then the Render deploy hook; skipped until those secrets exist.
- **CORS:** `@fastify/cors`, only `WEB_ORIGIN`; exposes `set-auth-token`. The API uses `PORT` when `API_PORT` is unset.
- **Web app:** React 18, React Router 7 (v8 needs React 19), TanStack Query, Tailwind 4, i18next (en/am). Session token in localStorage, sent as a bearer token.
- **UI (Dec 17, `design/ui-redesign.md`):** shadcn/ui pieces in `apps/web/src/components/ui/` (Radix, vaul, lucide; colours only via tokens in `index.css`). Phone: bottom bar Today · Inbox · Add · Businesses · More; laptop: sidebar. Add sheet = Task, Escalation. Dark mode is a manual switch saved on the device (`obh.theme`), light default.
- **Business look:** `business.color` (8-colour palette, default slate) and `icon` (default building), picked by the creator; never shows status. Hold-to-approve for ETB amounts above `settings.holdToConfirmAbove` (default 500,000). Offline: saved data read-only (not built yet).
- **Confirmations:** never `window.confirm/alert/prompt`; use `useConfirm()` (`components/ConfirmDialog.tsx`, Radix AlertDialog): title, action-named button, "Go back".
- **In the app, refresh `/me` with awaited `invalidateQueries`;** `removeQueries` only on sign-in and change-password.
- **TypeScript:** runs directly on Node ≥ 22.18; `.ts` import extensions; `erasableSyntaxOnly` (no enums or parameter properties).
- **Tests:** API files run one at a time. Test phones: DB +25191799…, auth +2519178/9…, business +2519176/7…, members +2519173/4/5…, escalations +2519167/8/9…, tasks +2519160…6…, dev seed +251911000001/2. Browser-test data is named `E2E …` and archived by the global setup.
- **CI:** db:check, dev users, typecheck, tests, web build, Playwright (Pixel 7) with the dev seed.
- **Git:** branch per day, named `dayN/<topic>`; commit and push at end of day; open a PR against `main`; the user merges.

## Conventions

- **Packages:** `@obh/web`, `@obh/api`, `@obh/worker`, `@obh/shared` (`/server` for Node-only). Routes under `/api/v1` (`apps/api/src/app.ts`) use `requireUser`, then `withUser(apiPool, …)`. Local setup: `README.md`.

## Open items

- **PR #17** (design spec) and the **shadcn/ui PR** (`feat/shadcn-ui`) wait for the user to merge. Not yet built: Command-list switcher (cmdk), TanStack Table and sonner (approved when needed), offline read-only state; bundle is 180 kB gzipped.
- **Render setup** (user): account, database, web service, GitHub secrets, Cloudflare `VITE_API_URL`; then sign in on staging and try the Week 2 "Done when". Unconfirmed: whether Render's DB user has CREATEROLE (the setup script checks and stops if not).
- **Smoke tests on staging** after deploy (Architecture §10 step 2).
- **Escalation attachments** (ESC-1) wait for documents and R2 in Week 3. Approval rules (ESC-3) are P2.
- **Role scope for other modules** (escalations, notes, …) when each is built.
- **Outside-party grants** (`/members/{id}/grants`, clearing agent) wait for Week 4 pipelines.
- **Checklist titles** from templates are English only (translation not decided).
- **Security:** inactivity sign-out; confirm Better Auth's rate limit on staging; limit self-editable profile fields.
- **A native-speaker review** of `apps/web/src/locales/am.json`.
- **Housekeeping:** the repo is public (the user may make it private); a branch rule requiring CI; delete the unused Supabase project.
