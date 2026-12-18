# Project State

Last updated: Dec 18, 2026 (end of Day 15, Week 3 done)

## Where we are

- **Current day:** Day 15 done (notes and decisions); Week 3 complete. Next: Week 4 (days 16–20) EV pipelines, units, simultaneous entries; propose the day split first.
- **Branch:** `day15/notes`, PR open against `main` (PRs up to #23 merged). The user merges; do not merge.
- **Latest summaries:** `context/week3/summary_weekthree.md` (links days 11–15), `summary_day15.md`.
- **Staging is live:** web https://owners-business-helper.abelassefa1292.workers.dev (Cloudflare, deploys from `main`), API `obh-api-staging` on Render (manual deploy). After a merge with a migration: run dbmate with `.env.staging`, then "Manual Deploy" on Render (until the CI secrets exist).

## Standing decisions (one line each)

- **Database:** PostgreSQL 17: Docker locally (port 54320), Render for staging and production.
- **Migrations:** dbmate, plain SQL in `db/migrations` (up and down). `pnpm db:check` = all up, all down, all up, then re-grants the dev users. It clears local data.
- **Database access:** `pg`, no ORM; `withUser(pool, userId, fn)` sets `app.user_id` and `app.source_type`.
- **Database users:** `obh_api` (RLS, no DELETE), `obh_auth`, `obh_worker` (allow-all); `scripts/dev-db-users.sql`.
- **Login:** Better Auth 1.7.30 at `/api/v1/auth` (phone-number, bearer, admin); no self sign-up or SMS yet. `/me`: profile, `mustChangePassword`, account (`isOwner`), memberships (role, `canSeeMoney`, permissions `["*"]` or `module.action`).
- **API docs:** Swagger at `/api/docs` when `API_DOCS_ENABLED=true`; schemas from shared Zod; every route needs `schema`.
- **Businesses/roles:** new business gets membership, modules, checklist, locations, categories, contact types; `STANDARD_ROLES`; invites/resets by phone (temporary password).
- **Escalations:** types approval/problem/big_debtor/info; priority normal/high/urgent; codes `ES-001`; decide needs `escalations.approve`; decided → 422 `escalation_not_open`; raiser may edit/withdraw while open; Comment needs a note.
- **Tasks:** open/in_progress/done/cancelled; overdue on the Addis Ababa date; the assignee changes only the status; notify assignee and creator.
- **General space:** `businessId = general` for tasks, contacts, quick logs, lists; owner-only (plus a task's assignee); no files there.
- **Activity:** `recordActivity()` / `notify()` (`activity.ts`); notifications stored only until Week 5.
- **Module off = no new work:** `requireModule()` on every create/edit/decide (422 `module_off`, even the owner); reads allowed; screens offer only businesses with the module on.
- **Role scope** (API §13): `all`/`own`/`assigned`, enforced for tasks (`private.can_scoped()`); others use `private.can()`.
- **API input/errors:** `parse()` with shared Zod; `HttpError`; 42501 → 403, 23505 → 409; `{ error: { code, message, details } }`. Updates: `updateVersioned()` → 409 `VERSION_CONFLICT` with `details.current` (the `touch_row` trigger bumps version).
- **RLS:** members read; `private.can()` to create or edit (owner always); outside parties see only granted records; settings owner-only.
- **Money visibility (Day 11, docs updated):** recording needs only `money.create`; without `can_see_money` a person sees only the entries they recorded (and their own totals), never the business's. Correct/archive: `can_see_money` + `money.edit`. Read `escalation_v`, `note_v`, `unit_v` (rebuild when their tables gain columns).
- **Money log:** `/businesses/{id}/money-entries`; amounts are strings; ETB/USD/CNY (foreign needs `fxRate`). Duplicate (CNF-6) → 409 `matches`/`hiddenMatches` (`private.money_duplicates()`); `confirmDuplicate` saves. Activity has no amounts.
- **Lists:** `/businesses/{id|general}/lists/{listKey}` (GET members; POST/PATCH owner); money categories `money_category_in/out` (from the template), `contact_type` (one starter list). Hidden = `is_active` false.
- **New tables need:** standard columns, the `touch_row` and `audit_row` triggers, RLS enabled, `worker_all` plus `app_api` policies. Codes from `private.next_code()`; phones E.164; ids UUID v7 (`profile.id` = `auth.user.id`).
- **Files (Day 12):** R2 on staging, SeaweedFS (`pnpm storage:up`) locally/CI; AWS S3 SDK; `S3_*` settings. `upload-url` → browser PUT → `complete` (`uploadToken`) inserts the row. JPEG/PNG/WebP/HEIC/PDF ≤ 20 MB.
- **Document access:** follows its record (`private.document_record_visible()`); attach = documents.create or the record module's create right; change/archive = uploader or documents.edit. Record types: business, money_entry, escalation, task, contact, quick_log.
- **Contacts (Day 13, docs updated):** `/businesses/{id|general}/contacts` (+ `/summary`); per business or the owner's General space. Types = `contact_type` list (`seedContactTypes()`; General seeded on first GET). Phones +251…; same phone in the space → 409 `DUPLICATE_SUSPECTED`. Create contacts.create, edit/archive contacts.edit. Summary = visible money with the contact. Money entries carry `contactId`.
- **Quick log (Day 14, docs updated):** `note` rows with `is_quick_log`; `/businesses/{id|general}/quick-logs` (POST, GET one, PATCH edit/`archived`, POST `/convert`) and `GET /quick-logs?unconverted=&businessId=`. Write: notes.create + Notes module (General: owner). Amount (via `note_v`): money visibility or author. Change/archive/convert: author or notes.edit until converted (then 422 `quick_log_converted`). Convert `{ recordType, businessId?, data }` reuses `createTaskIn()`/`createMoneyEntryIn()`/`raiseEscalationIn()` in one transaction, then `private.move_quick_log_files()`. Photos: business quick logs only.
- **Notes (Day 15, docs updated):** `/businesses/{id|general}/notes` (GET list `recordType`+`recordId`/`isDecision`/`contactId`, POST, GET one, PATCH, DELETE archive); quick logs excluded. Record types money_entry, task, escalation, contact, or none (business-level). Follows its record via `private.note_record_visible()` in the note RLS. Write: notes.create + Notes module; change/archive: author or notes.edit (General: owner). Decision = `isDecision` + `decidedOn` (default today Addis) + contact "with whom". Activity on the record's feed. Escalation decisions are not copied into the log.
- **Expiry:** `expiringWithinDays` filter + "Expiring soon" (60 days) on `/documents`; reminder job (pg-boss) in Week 5.
- **Web hosting:** a Cloudflare Worker (staging until launch); `VITE_API_URL` at build time (empty locally).
- **Staging:** Render (Frankfurt, free) `obh-api-staging` (auto-deploy off), Postgres `obh-staging` (expires after 30 days unless upgraded); README "Staging". CORS: only `WEB_ORIGIN`, exposes `set-auth-token`.
- **Web app:** React 18, React Router 7, TanStack Query, Tailwind 4, i18next (en/am, same keys); bearer token in localStorage.
- **UI (`design/ui-redesign.md`):** shadcn/ui in `components/ui/` (tokens in `index.css`). Phone bottom bar Today · Inbox · Add · Businesses · More; laptop sidebar. Add sheet = Quick log, Money, Task, Escalation; Quick log, Decisions, Contacts, Documents under More; Today shows "N quick logs waiting". Record pages: details · files · Notes · history. Dark mode switch (`obh.theme`).
- **Business look:** `color` and `icon`, never status. Hold-to-approve above 500,000 ETB.
- **Confirmations:** never `window.confirm/alert/prompt`; use `useConfirm()` (`components/ConfirmDialog.tsx`, Radix AlertDialog): title, action-named button, "Go back".
- **TypeScript:** runs directly on Node ≥ 22.18; `.ts` imports; `erasableSyntaxOnly`.
- **Tests:** API files run one at a time. Test phones: DB +25191799…, auth +2519178/9…, business +2519176/7…, members +2519173/4/5…, escalations +2519167/8/9…, tasks +2519160…6…, money +2519150…4…, documents +2519145…9…, contacts +2519140…3…, quick log +2519180…3…, notes +2519184…7…, dev seed +251911000001/2. Browser-test data is named `E2E …` and archived by `scripts/e2e-cleanup.sql`; `e2e/week3-done.spec.ts` times the Week 3 goal.
- **CI:** storage (SeaweedFS), db:check, dev users, typecheck, tests, web build, Playwright (Pixel 7) with the dev seed.
- **Git:** branch per day, named `dayN/<topic>`; commit and push at end of day; open a PR against `main`; the user merges.

## Conventions

- **Packages:** `@obh/web`, `@obh/api`, `@obh/worker`, `@obh/shared` (`/server` for Node-only). Routes under `/api/v1` (`apps/api/src/app.ts`) use `requireUser`, then `withUser(apiPool, …)`. Local setup: `README.md`.

## Open items

- **Day 15 PR** waits for the user to merge; then migrate staging (Day 14 + 15 migrations) and redeploy; then the user checks the Week 3 "Done when" by hand on staging. CI secrets `STAGING_DATABASE_URL` and `RENDER_STAGING_DEPLOY_HOOK_URL` would automate that.
- **Settings hardening (offered, not done):** trim spaces/line breaks from env settings in `config.ts` (a pasted line break in `S3_BUCKET` broke staging uploads on Day 13).
- **Contacts later:** editing the General space's contact types in the app (API ready); contacts on escalations/tasks (needs columns); balances and agreements on the summary (receivables, partners).
- **Documents later:** cleanup of never-completed uploads; expiry reminders (Week 5); attachments on more records; files in the General space (needs a business today).
- **Quick log later:** convert into units (Week 4); the money form's contact list shows only the business's contacts (General contacts are accepted by the API but not offered).
- **Not yet built (UI):** cmdk switcher, TanStack Table, sonner (approved when needed), offline state; bundle 208 kB gzipped.
- **Money later:** daily closing and approval rules (P2), `/dashboard/money` (Week 5), location limits not enforced.
- **Later:** role scope for other modules; outside-party grants (Week 4); template checklist titles are English only.
- **Security:** inactivity sign-out; Better Auth rate limit on staging; self-editable profile fields.
- **Amharic review** of `am.json`; **staging smoke tests**; housekeeping (repo public, CI branch rule, unused Supabase project).
