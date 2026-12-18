# Project State

Last updated: Dec 17, 2026 (end of Day 13)

## Where we are

- **Current day:** Day 13 done (contacts). Next: Day 14 quick log + convert (API §6 "Quick log"). Week 3: 11 money · 12 documents · 13 contacts · 14 quick log + convert · 15 notes and decisions, then the "Done when".
- **Branch:** `day13/contacts`, PR open against `main` (PRs #20, #21 are merged). The user merges; do not merge. Branch from `main`, target `main`.
- **Latest summaries:** `context/week3/summary_day13.md` (also `summary_day11.md`, `summary_day12.md`); Week 2: `context/week2/summary_weektwo.md`.
- **Staging is live:** web https://owners-business-helper.abelassefa1292.workers.dev (Cloudflare, deploys from `main`), API `obh-api-staging` on Render (manual deploy). After a merge with a migration: run dbmate with `.env.staging`, then "Manual Deploy" on Render (until the CI secrets exist).

## Standing decisions (one line each)

- **Database:** PostgreSQL 17: Docker locally (port 54320), Render for staging and production.
- **Migrations:** dbmate, plain SQL in `db/migrations` (up and down). `pnpm db:check` = all up, all down, all up, then re-grants the dev users. It clears local data.
- **Database access:** `pg`, no ORM; `withUser(pool, userId, fn)` sets `app.user_id` and `app.source_type`.
- **Database users:** `obh_api` (`app_api`, RLS, no DELETE except `role_permission`), `obh_auth` (auth only), `obh_worker` (allow-all). Local passwords: `scripts/dev-db-users.sql`.
- **Login:** Better Auth 1.7.30 at `/api/v1/auth` (phone-number, bearer, admin plugins); no self sign-up; no SMS provider yet.
- **`/me`:** profile, `mustChangePassword`, account (`isOwner`), memberships (role, `canSeeMoney`, permissions `["*"]` or `module.action`).
- **API docs:** Swagger at `/api/docs` when `API_DOCS_ENABLED=true`; schemas from shared Zod; every route needs `schema`.
- **New business:** starts `registering` unless `alreadyOperating`; creating it adds the owner's membership, modules, checklist, locations and money categories.
- **Standard roles:** Manager, Staff, Board member, Assistant, Accountant (`STANDARD_ROLES`); the Owner role is never listed or edited.
- **Invites and resets:** by phone; new logins get a one-time temporary password; the owner resets others' passwords (signs them out).
- **Escalations:** types approval, problem, big_debtor, info; priority normal/high/urgent; codes `ES-001`; decide needs `escalations.approve` (owner always); decided → 422 `escalation_not_open`; the raiser may edit or withdraw while open. One-tap Approve/Reject (hold above the limit); Comment needs a note. Approval rules (ESC-3) are P2.
- **Tasks:** status open/in_progress/done/cancelled; overdue computed on the Addis Ababa date; the assignee may change only the status; archive: owner, creator or edit-all; notify assignee and creator.
- **General space:** `businessId = general` for tasks; owner-only plus each task's assignee.
- **Activity and notifications:** `recordActivity()` / `notify()` (`apps/api/src/activity.ts`); every step is an activity row; notifications are stored only until Week 5.
- **Module off = no new work:** `requireModule()` on every create/edit/decide (422 `module_off`, even the owner); reads allowed; screens offer only businesses with the module on.
- **Role scope** (API §13): `all` / `own` / `assigned`; enforced for tasks via `private.can_scoped()`; other modules use `private.can()` until built. Task and money-entry activity follow their record.
- **API input/errors:** `parse()` with shared Zod; throw `HttpError`; Postgres 42501 → 403, 23505 → 409; errors are `{ error: { code, message, details } }`.
- **Updates:** `updateVersioned()` (`routes/common.ts`) → 409 `VERSION_CONFLICT` with `details.current`.
- **RLS:** members read; `private.can()` to create or edit (owner always); outside parties see only granted records; settings owner-only.
- **Money visibility (Day 11, docs updated):** recording needs only `money.create`; without `can_see_money` a person sees only the entries they recorded (and their own totals), never the business's. Correct/archive: `can_see_money` + `money.edit`. Read `escalation_v`, `note_v`, `unit_v` (rebuild when their tables gain columns).
- **Money log:** `/businesses/{id}/money-entries`; amounts are strings; ETB/USD/CNY (foreign needs `fxRate`; server stores `amount_etb`). Duplicate (CNF-6): same business, date, direction, amount, currency (+ related record) → 409 with `matches`/`hiddenMatches` via `private.money_duplicates()`; `confirmDuplicate` saves. Activity has no amounts.
- **Lists:** `/businesses/{id|general}/lists/{listKey}` (GET members; POST/PATCH owner); money categories `money_category_in/out` (from the template), `contact_type` (one starter list). Hidden = `is_active` false.
- **New tables need:** standard columns, the `touch_row` and `audit_row` triggers, RLS enabled, `worker_all` plus `app_api` policies. Codes from `private.next_code()`; phones E.164; ids UUID v7 (`profile.id` = `auth.user.id`).
- **Files (Day 12, docs updated):** R2 buckets `obh-documents-staging` / `-prod`; SeaweedFS (`chrislusf/seaweedfs:4.58`, `pnpm storage:up`, port 8333) locally and in CI. AWS S3 SDK; settings `S3_ENDPOINT/REGION/ACCESS_KEY_ID/SECRET_ACCESS_KEY/BUCKET` (optional: without them uploads answer 500). Key `{account}/{business}/{recordType}/{recordId}/{documentId}-{file}`.
- **Upload flow:** `upload-url` → browser PUT (signed, 15 min) → `complete` with `uploadToken` (HMAC, 1 h) checks storage, then inserts the row. Downloads 5 min. JPEG/PNG/WebP/HEIC/PDF ≤ 20 MB; photos shrunk to 1600 px.
- **Document access:** follows its record (money entry, task via `private.document_record_visible()`); attach = documents.create or the record module's create right (business files: documents.create); change/archive = uploader or documents.edit; record's module must be on. Record types: business, money_entry, escalation, task, contact. Activity `document_added/removed` goes on the record's feed.
- **Contacts (Day 13, docs updated):** `/businesses/{id|general}/contacts` (+ `/summary`); per business or the owner's General space. Types = `contact_type` list (starter list on the Blank template, `seedContactTypes()` in `starter-lists.ts`; General seeded on first GET). Ethiopian phones stored +251…, others as typed. Same phone/alt phone in the space → 409 `DUPLICATE_SUSPECTED` (`matches`), `confirmDuplicate` saves. Create needs contacts.create, edit/archive contacts.edit (General: owner). Summary = visible money entries with the contact (totals ETB, latest 20). Money entries carry `contactId` ("Paid to / Received from"). Files on business contacts.
- **Expiry:** `expiringWithinDays` filter + "Expiring soon" (60 days) on `/documents`; reminder job (pg-boss) in Week 5.
- **Web hosting:** a Cloudflare Worker (staging until launch); `VITE_API_URL` at build time (empty locally).
- **Staging:** Render (Frankfurt, free) `obh-api-staging` (auto-deploy off) and Postgres `obh-staging` (expires after 30 days unless upgraded). Setup: README "Staging".
- **CORS:** `@fastify/cors`, only `WEB_ORIGIN`; exposes `set-auth-token`.
- **Web app:** React 18, React Router 7 (v8 needs React 19), TanStack Query, Tailwind 4, i18next (en/am). Session token in localStorage, sent as a bearer token.
- **UI (`design/ui-redesign.md`):** shadcn/ui in `components/ui/` (tokens in `index.css`). Phone bottom bar Today · Inbox · Add · Businesses · More; laptop sidebar. Add sheet = Money, Task, Escalation; Contacts and Documents under More. Dark mode switch (`obh.theme`).
- **Business look:** `color` (8 colours) and `icon`, never status. Hold-to-approve above `settings.holdToConfirmAbove` (500,000 ETB).
- **Confirmations:** never `window.confirm/alert/prompt`; use `useConfirm()` (`components/ConfirmDialog.tsx`, Radix AlertDialog): title, action-named button, "Go back".
- **`/me` refresh:** awaited `invalidateQueries`; `removeQueries` only on sign-in and change-password.
- **TypeScript:** runs directly on Node ≥ 22.18; `.ts` imports; `erasableSyntaxOnly`.
- **Tests:** API files run one at a time. Test phones: DB +25191799…, auth +2519178/9…, business +2519176/7…, members +2519173/4/5…, escalations +2519167/8/9…, tasks +2519160…6…, money +2519150…4…, documents +2519145…9…, contacts +2519140…3…, dev seed +251911000001/2. Browser-test data is named `E2E …` (money: note; documents: title; contacts: name) and archived by `scripts/e2e-cleanup.sql`.
- **CI:** storage (SeaweedFS), db:check, dev users, typecheck, tests, web build, Playwright (Pixel 7) with the dev seed.
- **Git:** branch per day, named `dayN/<topic>`; commit and push at end of day; open a PR against `main`; the user merges.

## Conventions

- **Packages:** `@obh/web`, `@obh/api`, `@obh/worker`, `@obh/shared` (`/server` for Node-only). Routes under `/api/v1` (`apps/api/src/app.ts`) use `requireUser`, then `withUser(apiPool, …)`. Local setup: `README.md`.

## Open items

- **Day 13 PR** waits for the user to merge; then migrate staging and redeploy the API. CI secrets `STAGING_DATABASE_URL` and `RENDER_STAGING_DEPLOY_HOOK_URL` would automate that.
- **Settings hardening (offered, not done):** trim spaces/line breaks from env settings in `config.ts` (a pasted line break in `S3_BUCKET` broke staging uploads on Day 13).
- **Contacts later:** editing the General space's contact types in the app (API ready); contacts on escalations/tasks (needs columns); balances and agreements on the summary (receivables, partners).
- **Documents later:** cleanup of never-completed uploads; expiry reminders (Week 5); attachments on more records as they are built; files in the General space (needs a business today).
- **Not yet built (UI):** Command-list switcher (cmdk), TanStack Table for laptop lists and sonner toasts (approved when needed), offline read-only state; bundle 195 kB gzipped (Vite warns > 500 kB raw).
- **Money later:** daily closing (MNY-2, P2), approval rules / `APPROVAL_REQUIRED` (P2), `/dashboard/money` (Week 5), location limits from `membership.location_ids` are not enforced yet.
- **Role scope for other modules** (escalations, notes, …) when each is built.
- **Outside-party grants** (`/members/{id}/grants`, clearing agent) wait for Week 4 pipelines.
- **Checklist titles** from templates are English only (translation not decided).
- **Security:** inactivity sign-out; confirm Better Auth's rate limit on staging; limit self-editable profile fields.
- **A native-speaker review** of `apps/web/src/locales/am.json`.
- **Smoke tests on staging** after deploy. **Housekeeping:** the repo is public (the user may make it private); a branch rule requiring CI; delete the unused Supabase project.
