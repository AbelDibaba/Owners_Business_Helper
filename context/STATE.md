# Project State

Last updated: Dec 18, 2026 (end of Day 16)

## Where we are

- **Current day:** Day 16 done (pipelines and stages). Next: Day 17: bajaj models, purchase orders, shipments (pipeline records, SH/LA codes), recording stages.
- **Week 4 plan (agreed):** 16 pipelines; 17 models, POs, shipments, stages; 18 conflict screen (confirm/correct/cancel), change pipeline, live "someone is updating" (@fastify/websocket approved, presence in memory); 19 units (single/bulk add, move, sell), receive into stock; 20 clearing-agent access to one shipment, activity feed, Week 4 check + weekly summary. Done when: a batch goes order → in stock by either path; two people recording the same stage get the conflict screen.
- **Branch:** `day16/pipelines` (stacked on `day15/notes`; PR #24 still open, PRs up to #23 merged). The user merges; do not merge.
- **Latest summaries:** `context/week4/summary_day16.md`; `context/week3/summary_weekthree.md` (days 11–15).
- **Staging is live:** web https://owners-business-helper.abelassefa1292.workers.dev (Cloudflare, deploys from `main`), API `obh-api-staging` on Render (manual deploy). After a merge with a migration: run dbmate with `.env.staging`, then "Manual Deploy" on Render (until the CI secrets exist).

## Standing decisions (one line each)

- **Database:** PostgreSQL 17: Docker locally (port 54320), Render for staging and production.
- **Migrations:** dbmate, plain SQL in `db/migrations` (up and down). `pnpm db:check` = all up, all down, all up, then re-grants the dev users. It clears local data.
- **Database access:** `pg`, no ORM; `withUser(pool, userId, fn)` sets `app.user_id` and `app.source_type`.
- **Database users:** `obh_api` (RLS, no DELETE), `obh_auth`, `obh_worker` (allow-all); `scripts/dev-db-users.sql`.
- **Login:** Better Auth at `/api/v1/auth` (phone-number, bearer, admin); no self sign-up. `/me`: profile, `mustChangePassword`, account, memberships (role, `canSeeMoney`, permissions).
- **API docs:** Swagger at `/api/docs` when `API_DOCS_ENABLED=true`; schemas from shared Zod; every route needs `schema`.
- **Businesses/roles:** new business gets membership, modules, checklist, locations, categories, contact types; `STANDARD_ROLES`; invites/resets by phone (temporary password).
- **Escalations:** types approval/problem/big_debtor/info; codes `ES-001`; decide needs `escalations.approve`; decided → 422 `escalation_not_open`.
- **Tasks:** open/in_progress/done/cancelled; overdue on the Addis Ababa date; the assignee changes only the status; notify assignee and creator.
- **General space:** `businessId = general` for tasks, contacts, quick logs, lists; owner-only (plus a task's assignee); no files there.
- **Activity:** `recordActivity()` / `notify()` (`activity.ts`); notifications stored only until Week 5.
- **Module off = no new work:** `requireModule()` on every create/edit/decide (422 `module_off`, even the owner); reads allowed; screens offer only businesses with the module on.
- **Role scope** (API §13): `all`/`own`/`assigned`, enforced for tasks (`private.can_scoped()`); others use `private.can()`.
- **API input/errors:** `parse()` with shared Zod; `HttpError`; 42501 → 403, 23505 → 409; `{ error: { code, message, details } }`. Updates: `updateVersioned()` → 409 `VERSION_CONFLICT` with `details.current` (the `touch_row` trigger bumps version).
- **RLS:** members read; `private.can()` to create or edit (owner always); outside parties see only granted records; settings owner-only.
- **Money visibility (Day 11):** recording needs only `money.create`; without `can_see_money` a person sees only entries they recorded. Correct/archive: `can_see_money` + `money.edit`. Read `escalation_v`, `note_v`, `unit_v` (rebuild when their tables gain columns).
- **Money log:** `/businesses/{id}/money-entries`; amounts are strings; ETB/USD/CNY (foreign needs `fxRate`). Duplicate (CNF-6) → 409; `confirmDuplicate` saves.
- **Lists:** `/businesses/{id|general}/lists/{listKey}` (GET members; POST/PATCH owner); hidden = `is_active` false.
- **New tables need:** standard columns, the `touch_row` and `audit_row` triggers, RLS enabled, `worker_all` plus `app_api` policies. Codes from `private.next_code()`; phones E.164; ids UUID v7 (`profile.id` = `auth.user.id`).
- **Files (Day 12):** R2 on staging, SeaweedFS (`pnpm storage:up`) locally/CI; `upload-url` → browser PUT → `complete` inserts the row. JPEG/PNG/WebP/HEIC/PDF ≤ 20 MB.
- **Document access:** follows its record (`private.document_record_visible()`); change/archive = uploader or documents.edit.
- **Contacts (Day 13, docs updated):** `/businesses/{id|general}/contacts` (+ `/summary`); types = `contact_type` list; same phone in the space → 409 `DUPLICATE_SUSPECTED`; money entries carry `contactId`.
- **Quick log (Day 14, docs updated):** `note` rows with `is_quick_log`; `/businesses/{id|general}/quick-logs` (+ `/convert`) and `GET /quick-logs`. Amount visible with money visibility or to the author. Change/archive/convert: author or notes.edit until converted (422 `quick_log_converted`). Convert reuses `createTaskIn()`/`createMoneyEntryIn()`/`raiseEscalationIn()` in one transaction.
- **Notes (Day 15, docs updated):** `/businesses/{id|general}/notes`; quick logs excluded. Follows its record (`private.note_record_visible()`). Write: notes.create + Notes module; change/archive: author or notes.edit. Decision = `isDecision` + `decidedOn` (default today) + contact. Escalation decisions are not copied into the log.
- **Pipelines (Day 16, docs updated):** `/businesses/{id}/pipelines` (GET members, POST/PATCH owner; `includeArchived`), `/pipelines/{id}/stages` (GET, PUT replaces the list; omitted stages archived; stale → 409). `code_prefix` 1–4 letters. Ready-made `import_from_china` (SH, 9 stages) and `local_assembler` (LA, 3) live in the template config; `private.add_ready_made_pipeline()`; POST `{readyMade}` is idempotent. One stage name, any language. UI: name, order, alert days, optional, final (last is final by default).
- **Expiry:** `expiringWithinDays` filter + "Expiring soon" (60 days) on `/documents`; reminder job (pg-boss) in Week 5.
- **Web hosting:** a Cloudflare Worker (staging until launch); `VITE_API_URL` at build time (empty locally).
- **Staging:** Render `obh-api-staging` (auto-deploy off), Postgres `obh-staging` (expires after 30 days unless upgraded); README "Staging".
- **Web app:** React 18, React Router 7, TanStack Query, Tailwind 4, i18next (en/am, same keys); bearer token in localStorage.
- **UI (`design/ui-redesign.md`):** shadcn/ui in `components/ui/` (tokens in `index.css`). Phone bottom bar Today · Inbox · Add · Businesses · More; laptop sidebar. Add sheet = Quick log, Money, Task, Escalation; Quick log, Decisions, Contacts, Documents under More; Today shows "N quick logs waiting". Record pages: details · files · Notes · history. Dark mode switch (`obh.theme`).
- **Business look:** `color` and `icon`, never status. Hold-to-approve above 500,000 ETB.
- **Confirmations:** never `window.confirm/alert/prompt`; use `useConfirm()` (`components/ConfirmDialog.tsx`, Radix AlertDialog): title, action-named button, "Go back".
- **TypeScript:** runs directly on Node ≥ 22.18; `.ts` imports; `erasableSyntaxOnly`.
- **Tests:** API files run one at a time. Test phones: DB +25191799…, auth +2519178/9…, business +2519176/7…, members +2519173/4/5…, escalations +2519167/8/9…, tasks +2519160…6…, money +2519150…4…, documents +2519145…9…, contacts +2519140…3…, quick log +2519180…3…, notes +2519184…7…, pipelines +2519188/9…, dev seed +251911000001/2. Browser-test data is named `E2E …` and archived by `scripts/e2e-cleanup.sql`; `e2e/week3-done.spec.ts` times the Week 3 goal.
- **CI:** storage (SeaweedFS), db:check, dev users, typecheck, tests, web build, Playwright (Pixel 7) with the dev seed.
- **Git:** branch per day, named `dayN/<topic>`; commit and push at end of day; open a PR against `main`; the user merges.

## Conventions

- **Packages:** `@obh/web`, `@obh/api`, `@obh/worker`, `@obh/shared` (`/server` for Node-only). Routes under `/api/v1` (`apps/api/src/app.ts`) use `requireUser`, then `withUser(apiPool, …)`. Local setup: `README.md`.

## Open items

- **PR #24 (Day 15) then the Day 16 PR** wait for the user to merge (Day 16 is stacked on #24); then migrate staging (Days 14–16) and redeploy; then the user checks the Week 3 "Done when" by hand on staging. CI secrets `STAGING_DATABASE_URL` and `RENDER_STAGING_DEPLOY_HOOK_URL` would automate that.
- **Settings hardening (offered, not done):** trim spaces/line breaks from env settings in `config.ts` (a pasted line break in `S3_BUCKET` broke staging uploads on Day 13).
- **Contacts later:** editing the General space's contact types in the app (API ready); contacts on escalations/tasks (needs columns); balances and agreements on the summary (receivables, partners).
- **Documents later:** cleanup of never-completed uploads; expiry reminders (Week 5); attachments on more records; files in the General space (needs a business today).
- **Quick log later:** convert into units (Week 4); the money form's contact list shows only the business's contacts (General contacts are accepted by the API but not offered).
- **Not yet built (UI):** cmdk switcher, TanStack Table, sonner (approved when needed), offline state; bundle 211 kB gzipped.
- **Money later:** daily closing and approval rules (P2), `/dashboard/money` (Week 5), location limits not enforced.
- **Later:** role scope for other modules; outside-party grants (Week 4); template checklist titles are English only.
- **Pipelines later:** required documents and "applies to sourcing" per stage (API only, no UI); stage alerts (Week 5); `members.ts` runs queries in parallel on one client (pg deprecation warning).
- **Security:** inactivity sign-out; Better Auth rate limit on staging; self-editable profile fields.
- **Amharic review** of `am.json`; **staging smoke tests**; housekeeping (repo public, CI branch rule, unused Supabase project).
