# Project State

Last updated: Dec 16, 2026 (end of Day 9, Week 2)

## Where we are

- **Current day:** Day 9 done (one-tap decisions, tasks API and screens, role scope, General space). Next: Day 10, "my tasks" and "overdue" views, Render staging (the user has no Render account yet: give step-by-step instructions), then the Week 2 summary.
- **Branch:** `day9/decisions-tasks`, PR open against `main`. The user merges; do not merge. Day 8 (PR #13) is in `main`. Always branch from `main` and target `main`.
- **Latest summary:** `context/week2/summary_daynine.md` (Days 6–8 in the same folder); last week: `context/week1/summary_weekone.md`.
- **Live web app** (no API yet): https://owners-business-helper.abelassefa1292.workers.dev. Deploys from `main` via Cloudflare (`wrangler deploy --config apps/web/wrangler.jsonc`); preview builds off; GitHub `check` is the PR gate.

## Standing decisions (one line each)

- **Database:** PostgreSQL 17: Docker locally (port 54320), Render for staging (free) and production (paid).
- **Migrations:** dbmate, plain SQL in `db/migrations` (up and down). `pnpm db:check` = all up, all down, all up, then re-grants the dev users. It clears local data.
- **Database access:** `pg`, no ORM. `withUser(pool, userId, fn)` runs a transaction with `app.user_id` and `app.source_type` set.
- **Database users:** `obh_api` (`app_api`, RLS, no DELETE except `role_permission`), `obh_auth` (auth only), `obh_worker` (allow-all). Local passwords: `scripts/dev-db-users.sql`.
- **Login:** Better Auth 1.7.30 at `/api/v1/auth` with the phone-number, bearer and admin plugins. No self sign-up; password min 8; telemetry off; SMS codes refuse until a provider exists.
- **Auth tables:** snake_case via field mapping; ids UUID v7 (`@obh/shared/server`); `profile.id` = `auth.user.id`. `createUserWithProfile()` (`apps/api/src/users.ts`) uses a placeholder email.
- **Temporary passwords:** the owner hands them out until SMS exists. `profile.must_change_password` is cleared only by the user's own `/change-password` (database hook).
- **`/me`:** profile, `mustChangePassword`, account, memberships (role, `canSeeMoney`, permissions `["*"]` or `module.action`).
- **API docs:** Swagger at `/api/docs` (JSON at `/api/docs/json`) when `API_DOCS_ENABLED=true`; schemas from shared Zod (`toJsonSchema()`, `'input'` for query strings); auth hand-written in `openapi.ts`. Every route needs `schema`.
- **Templates:** Import and sales, Distribution, Structured organization, Blank (ids `01930000-…-00000000000{1..4}`).
- **Modules (MVP):** `MODULES` in shared; every business has a `business_module` row for each.
- **New business:** starts `registering` unless `alreadyOperating`; the owner switches it to active. Creating it adds the owner's membership, modules, checklist and locations.
- **Business settings:** only the owner changes businesses, modules, locations and checklist; members read them.
- **Standard roles** (created per account by `GET /roles` for the owner): Manager, Staff, Board member, Assistant, Accountant, (`STANDARD_ROLES` in `routes/members.ts`). The Owner role is never listed, assigned or edited. `PATCH /roles` replaces the whole permission list.
- **Invites:** by phone; a new login gets a temporary password (`h7kq-m3xz-9tdp`, shown once, "Copy message"); an existing login gets `temporaryPassword: null`. A removed member returns on the same membership row.
- **Password reset by the owner:** only for people whose every active membership is in his account, and never for an account owner. It signs them out everywhere and sets `must_change_password`.
- **Worker pool in the API:** only for finding a login by phone and the reset check. `buildApp({ workerPool })` turns on the member routes.
- **Escalations:** types approval, problem, big_debtor, info; priority `normal`/`high`/`urgent` (shared with tasks; API-checked); codes `ES-001`; urgent first, then newest. Approve, reject, convert need `escalations.approve` (owner always); comment: deciders and the raiser; decided → 422 `escalation_not_open`. The raiser may edit or withdraw while open.
- **One-tap decisions (web):** optional note above the buttons; Approve and Reject act on the first tap; Comment needs the note; "Make a task" opens a short form. No undo.
- **Tasks:** status `open`/`in_progress`/`done`/`cancelled`; overdue is computed (Addis Ababa date); `due=` filters unfinished only. The assignee may change only the status (unless tasks.edit in scope); complete twice → 422 `task_not_open`; archive: owner, creator, or edit-all. Notify assignee on assign, creator on done.
- **General space:** `businessId = general` for tasks (and their activity): the owner creates; the assignee may be anyone active in his account; RLS shows General tasks to the account owner and the assignee.
- **Activity and notifications:** `recordActivity()` / `notify()` in `apps/api/src/activity.ts` (General: `businessId: null` plus `accountId`). Every escalation and task step is an activity row. Notifications are only stored; Week 5 shows and sends them.
- **Lists:** `page()` in `routes/common.ts`; the cursor is the next offset.
- **Module off = no new work:** call `requireModule(db, businessId, module)` on every create, edit or decide (422 `BUSINESS_RULE`, `details.rule: 'module_off'`, even for the owner). Reads stay allowed; a missing row counts as on. Screens offer only businesses with the module on.
- **Role scope** (API §13): `all` every record, `own` created by or assigned to me, `assigned` assigned to me. Enforced for tasks via `private.can_scoped(business, module, action, created_by, assignee)` in RLS and the API; other modules use `private.can()` until they are built. Task activity is visible only to people who can see the task.
- **Input and errors in the API:** `parse()` with shared Zod (`apps/api/src/http.ts`); Fastify's validator and serializer are off. Throw `HttpError`; Postgres 42501 → 403, 23505 → 409.
- **Updates:** `updateVersioned()` (in `routes/common.ts`, with `checkAccess`, `ownedAccountId`) gives 409 `VERSION_CONFLICT` with `details.current`.
- **Errors:** `{ error: { code, message, details } }`. Better Auth endpoints use their own format.
- **RLS:** full members read; `private.can()` is needed to create or edit (the owner is always allowed); outside parties (`membership.contact_id`) see only granted records; settings are owner-only; the General space is owner-only (plus a task's assignee).
- **Money:** `money_entry` needs `can_see_money`. Read `escalation_v`, `note_v` and `unit_v`; rebuild them when their tables gain columns.
- **New tables need:** standard columns, the `touch_row` and `audit_row` triggers, RLS enabled, `worker_all` plus `app_api` policies.
- **Formats:** phone in E.164 (`normalizeEthiopianPhone`); codes from `private.next_code()` (SH-001); `fiscal_year_start` as MM-DD.
- **Audit:** `private.audit_log`, monthly partitions (a worker job adds months later).
- **Files:** Cloudflare R2 buckets `obh-documents-staging` and `obh-documents-prod`. Keys come with the documents feature.
- **Web hosting:** a Cloudflare Worker, not Pages.
- **Web app:** React 18, React Router 7 (v8 needs React 19), TanStack Query, Tailwind 4, i18next (en/am). Session token in localStorage, sent as a bearer token.
- **TypeScript:** runs directly on Node ≥ 22.18; `.ts` import extensions; `erasableSyntaxOnly` (no enums or parameter properties).
- **Tests:** API files run one at a time. Test phones: DB +25191799…, auth +2519178/9…, business +2519176/7…, members +2519173/4/5…, escalations +2519167/8/9…, tasks +2519160…6…, dev seed +251911000001/2. Browser-test data is named `E2E …` and archived by the global setup.
- **CI:** db:check, dev users, typecheck, tests, web build, Playwright (Pixel 7) with the dev seed.
- **Git:** branch per day, named `dayN/<topic>`; commit and push at end of day; open a PR against `main`; the user merges.

## Conventions

- **Packages:** `@obh/web`, `@obh/api`, `@obh/worker`, `@obh/shared` (`/server` for Node-only). Routes under `/api/v1` (`apps/api/src/app.ts`) use `requireUser`, then `withUser(apiPool, …)`. Local setup: `README.md`.

## Open items

- **Day 9 PR** is waiting for the user to merge.
- **Escalation attachments** (ESC-1) wait for documents and R2 in Week 3. Approval rules (ESC-3) are P2.
- **Role scope for other modules** (escalations, notes, …) when each is built.
- **Outside-party grants** (`/members/{id}/grants`, clearing agent) wait for Week 4 pipelines.
- **Checklist titles** from templates are English only (translation not decided).
- **A brand-new owner with no business** sees no "Add business" button (web treats "owner" as holding `*` somewhere).
- **Render staging (Day 10):** API and Postgres; check `CREATE ROLE` is allowed for the roles migration; strong DB passwords; `BETTER_AUTH_SECRET`; `API_DOCS_ENABLED=true`; CORS exposing `set-auth-token`.
- **Security:** inactivity sign-out; confirm Better Auth's rate limit on staging; limit self-editable profile fields.
- **A native-speaker review** of `apps/web/src/locales/am.json`.
- **Housekeeping:** the repo is public (the user may make it private); a branch rule requiring CI; delete the unused Supabase project.
