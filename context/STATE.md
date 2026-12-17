# Project State

Last updated: Dec 17, 2026 (end of Day 11)

## Where we are

- **Current day:** Day 11 done (money log). Next: Day 12 documents (R2 upload, receipt photo on money entries and escalations, expiry dates). Week 3 plan (agreed Day 11): 11 money · 12 documents · 13 contacts · 14 quick log + convert · 15 notes and decisions, then the Week 3 "Done when".
- **Branch:** `day11/money-log`, PR open against `main`. The user merges; do not merge. PRs #17 (design) and #18 (shadcn/ui, confirm box) are in `main`. Always branch from `main` and target `main`.
- **Latest summaries:** `context/week3/summary_day11.md`; Week 2: `context/week2/summary_weektwo.md`.
- **Staging is live:** web https://owners-business-helper.abelassefa1292.workers.dev (Cloudflare, deploys from `main`), API `obh-api-staging` on Render (manual deploy). After a merge with a migration: run dbmate with `.env.staging`, then "Manual Deploy" on Render (until the CI secrets exist).

## Standing decisions (one line each)

- **Database:** PostgreSQL 17: Docker locally (port 54320), Render for staging (free) and production (paid).
- **Migrations:** dbmate, plain SQL in `db/migrations` (up and down). `pnpm db:check` = all up, all down, all up, then re-grants the dev users. It clears local data.
- **Database access:** `pg`, no ORM. `withUser(pool, userId, fn)` runs a transaction with `app.user_id` and `app.source_type` set.
- **Database users:** `obh_api` (`app_api`, RLS, no DELETE except `role_permission`), `obh_auth` (auth only), `obh_worker` (allow-all). Local passwords: `scripts/dev-db-users.sql`.
- **Login:** Better Auth 1.7.30 at `/api/v1/auth` (phone-number, bearer, admin plugins); no self sign-up; no SMS provider yet.
- **Auth tables:** ids UUID v7; `profile.id` = `auth.user.id`; `createUserWithProfile()` in `apps/api/src/users.ts`.
- **Temporary passwords:** owner-issued until SMS exists; cleared only by the user's own `/change-password`.
- **`/me`:** profile, `mustChangePassword`, account (`isOwner`), memberships (role, `canSeeMoney`, permissions `["*"]` or `module.action`).
- **API docs:** Swagger at `/api/docs` when `API_DOCS_ENABLED=true`; schemas from shared Zod (`toJsonSchema()`); every route needs `schema`.
- **New business:** starts `registering` unless `alreadyOperating`; creating it adds the owner's membership, modules, checklist, locations and money categories.
- **Standard roles:** Manager, Staff, Board member, Assistant, Accountant (`STANDARD_ROLES`); the Owner role is never listed or edited.
- **Invites:** by phone; a new login gets a one-time temporary password; an existing login gets `temporaryPassword: null`; a removed member returns on the same row.
- **Owner password reset:** only people inside his account, never an owner; signs them out.
- **Escalations:** types approval, problem, big_debtor, info; priority normal/high/urgent; codes `ES-001`; decide needs `escalations.approve` (owner always); decided → 422 `escalation_not_open`; the raiser may edit or withdraw while open.
- **One-tap decisions (web):** optional note; Approve/Reject on first tap (hold above the limit); Comment needs the note; no undo.
- **Tasks:** status open/in_progress/done/cancelled; overdue computed on the Addis Ababa date; the assignee may change only the status; archive: owner, creator or edit-all; notify assignee and creator.
- **General space:** `businessId = general` for tasks; owner-only plus each task's assignee.
- **Activity and notifications:** `recordActivity()` / `notify()` (`apps/api/src/activity.ts`); every step is an activity row; notifications are stored only until Week 5.
- **Module off = no new work:** `requireModule()` on every create/edit/decide (422 `module_off`, even the owner); reads allowed; screens offer only businesses with the module on.
- **Role scope** (API §13): `all` / `own` / `assigned`; enforced for tasks via `private.can_scoped()`; other modules use `private.can()` until built. Task and money-entry activity follow their record.
- **API input/errors:** `parse()` with shared Zod; throw `HttpError`; Postgres 42501 → 403, 23505 → 409; errors are `{ error: { code, message, details } }`.
- **Updates:** `updateVersioned()` (`routes/common.ts`) → 409 `VERSION_CONFLICT` with `details.current`.
- **RLS:** members read; `private.can()` to create or edit (owner always); outside parties see only granted records; settings owner-only.
- **Money visibility (Day 11, docs updated):** recording needs only `money.create`; without `can_see_money` a person sees only the entries they recorded (and their own totals), never the business's. Correct/archive: `can_see_money` + `money.edit`. Read `escalation_v`, `note_v` and `unit_v`; rebuild them when their tables gain columns.
- **Money log:** `/businesses/{id}/money-entries`; amounts are strings; currency ETB/USD/CNY, foreign needs `fxRate` (ETB per unit), server stores `amount_etb`. Duplicate (CNF-6): same business, date, direction, amount, currency (+ related record when given) → 409 `DUPLICATE_SUSPECTED` with `matches` (visible only) and `hiddenMatches`; `confirmDuplicate: true` saves. Check runs in `private.money_duplicates()` (past RLS). Activity has no amounts.
- **Lists:** `/businesses/{id}/lists/{listKey}` (GET members; POST/PATCH owner). Money categories are `money_category_in` / `money_category_out`, seeded from the template's `config.moneyCategories` (Blank's when none) on create, by the Day 11 migration and by the dev seed. Hidden = `is_active` false.
- **New tables need:** standard columns, the `touch_row` and `audit_row` triggers, RLS enabled, `worker_all` plus `app_api` policies.
- **Files:** R2 buckets `obh-documents-staging` / `-prod` (keys come with documents). Codes from `private.next_code()`; phones E.164.
- **Web hosting:** a Cloudflare Worker (staging until launch); `VITE_API_URL` at build time (empty locally).
- **Staging:** Render (Frankfurt, free) `obh-api-staging` (auto-deploy off) and Postgres `obh-staging` (free DB expires after 30 days). Setup: README "Staging", `scripts/setup-staging-db.sh` (writes `.env.staging`), `create-owner:staging`. CI `deploy-staging` runs once its two secrets exist.
- **CORS:** `@fastify/cors`, only `WEB_ORIGIN`; exposes `set-auth-token`. The API uses `PORT` when `API_PORT` is unset.
- **Web app:** React 18, React Router 7 (v8 needs React 19), TanStack Query, Tailwind 4, i18next (en/am). Session token in localStorage, sent as a bearer token.
- **UI (Dec 17, `design/ui-redesign.md`):** shadcn/ui pieces in `apps/web/src/components/ui/` (Radix, vaul, lucide; colours only via tokens in `index.css`). Phone: bottom bar Today · Inbox · Add · Businesses · More; laptop: sidebar. Add sheet = Money, Task, Escalation. Dark mode is a manual switch saved on the device (`obh.theme`), light default.
- **Business look:** `business.color` (8-colour palette, default slate) and `icon` (default building), picked by the creator; never shows status. Hold-to-approve for ETB amounts above `settings.holdToConfirmAbove` (default 500,000). Offline: saved data read-only (not built yet).
- **Confirmations:** never `window.confirm/alert/prompt`; use `useConfirm()` (`components/ConfirmDialog.tsx`, Radix AlertDialog): title, action-named button, "Go back".
- **In the app, refresh `/me` with awaited `invalidateQueries`;** `removeQueries` only on sign-in and change-password.
- **TypeScript:** runs directly on Node ≥ 22.18; `.ts` import extensions; `erasableSyntaxOnly` (no enums or parameter properties).
- **Tests:** API files run one at a time. Test phones: DB +25191799…, auth +2519178/9…, business +2519176/7…, members +2519173/4/5…, escalations +2519167/8/9…, tasks +2519160…6…, money +2519150…4…, dev seed +251911000001/2. Browser-test data is named `E2E …` (money: note) and archived by `scripts/e2e-cleanup.sql`.
- **CI:** db:check, dev users, typecheck, tests, web build, Playwright (Pixel 7) with the dev seed.
- **Git:** branch per day, named `dayN/<topic>`; commit and push at end of day; open a PR against `main`; the user merges.

## Conventions

- **Packages:** `@obh/web`, `@obh/api`, `@obh/worker`, `@obh/shared` (`/server` for Node-only). Routes under `/api/v1` (`apps/api/src/app.ts`) use `requireUser`, then `withUser(apiPool, …)`. Local setup: `README.md`.

## Open items

- **Day 11 PR** waits for the user to merge; then migrate staging and redeploy the API. CI secrets `STAGING_DATABASE_URL` and `RENDER_STAGING_DEPLOY_HOOK_URL` would automate that.
- **Not yet built (UI):** Command-list switcher (cmdk), TanStack Table for laptop lists and sonner toasts (approved when needed), offline read-only state; bundle 189 kB gzipped (Vite warns > 500 kB raw).
- **Money later:** daily closing (MNY-2, P2), approval rules / `APPROVAL_REQUIRED` (P2), `/dashboard/money` (Week 5), location limits from `membership.location_ids` are not enforced yet.
- **Smoke tests on staging** after deploy (Architecture §10 step 2).
- **Escalation attachments** (ESC-1) wait for documents and R2 in Week 3. Approval rules (ESC-3) are P2.
- **Role scope for other modules** (escalations, notes, …) when each is built.
- **Outside-party grants** (`/members/{id}/grants`, clearing agent) wait for Week 4 pipelines.
- **Checklist titles** from templates are English only (translation not decided).
- **Security:** inactivity sign-out; confirm Better Auth's rate limit on staging; limit self-editable profile fields.
- **A native-speaker review** of `apps/web/src/locales/am.json`.
- **Housekeeping:** the repo is public (the user may make it private); a branch rule requiring CI; delete the unused Supabase project.
