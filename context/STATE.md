# Project State

Last updated: Dec 18, 2026 (end of Day 19)

## Where we are

- **Current day:** Day 19 done (units, receiving into stock, Today Bajajs card, quick log → unit). Next: Day 20: clearing-agent access to one shipment (outside-party grant), activity feed on every record, Week 4 check + `context/week4/summary_weekfour.md`.
- **Week 4 plan (agreed):** 20 clearing-agent access, activity feed, Week 4 check + weekly summary. Both halves of "Done when" are met and tested: `e2e/week4-stock.spec.ts` (order → in stock by both paths) and `e2e/week4-conflicts.spec.ts`.
- **Branch:** `day19/units`, PR open against `main` (PRs up to #27 merged). The user merges; do not merge.
- **Latest summaries:** `context/week4/summary_day19.md`, `summary_day18.md`, `summary_day17.md`, `summary_day16.md`; `context/week3/summary_weekthree.md`.
- **Staging is live:** web on Cloudflare (deploys from `main`), API `obh-api-staging` on Render (manual deploy). After a merge with a migration: dbmate with `.env.staging`, then "Manual Deploy".

## Standing decisions (one line each)

- **Database:** PostgreSQL 17: Docker locally (port 54320), Render for staging and production.
- **Migrations:** dbmate, plain SQL in `db/migrations` (up and down). `pnpm db:check` = all up, all down, all up, then re-grants the dev users. It clears local data.
- **Database access:** `pg`, no ORM; `withUser(pool, userId, fn)` sets `app.user_id` and `app.source_type`.
- **Database users:** `obh_api` (RLS, no DELETE), `obh_auth`, `obh_worker` (allow-all); `scripts/dev-db-users.sql`.
- **Login:** Better Auth at `/api/v1/auth` (phone-number, bearer, admin); no self sign-up. `/me`: profile, memberships (role, `canSeeMoney`, permissions).
- **API docs:** Swagger at `/api/docs` when `API_DOCS_ENABLED=true`; schemas from shared Zod; every route needs `schema`.
- **Businesses/roles:** new business gets membership, modules, checklist, locations, categories, contact types; `STANDARD_ROLES`; invites/resets by phone (temporary password).
- **Escalations:** approval/problem/big_debtor/info; codes `ES-001`; decide needs `escalations.approve`.
- **Tasks:** open/in_progress/done/cancelled; overdue on the Addis Ababa date; the assignee changes only the status.
- **General space:** `businessId = general` for tasks, contacts, quick logs, lists; owner-only (plus a task's assignee); no files there.
- **Activity:** `recordActivity()` / `notify()` (`activity.ts`); notifications stored only until Week 5.
- **Module off = no new work:** `requireModule()` on every create/edit/decide (422 `module_off`, even the owner); reads allowed; screens offer only businesses with the module on.
- **Role scope** (API §13): `all`/`own`/`assigned`, enforced for tasks (`private.can_scoped()`); others use `private.can()`.
- **API input/errors:** `parse()` with shared Zod; `HttpError`; 42501 → 403, 23505 → 409; `{ error: { code, message, details } }`. Updates: `updateVersioned()` → 409 `VERSION_CONFLICT` with `details.current` (the `touch_row` trigger bumps version).
- **RLS:** members read; `private.can()` to create or edit (owner always); outside parties see only granted records; settings owner-only.
- **Money visibility (Day 11):** recording needs only `money.create`; without `can_see_money` a person sees only what they recorded. Read `escalation_v`, `note_v`, `unit_v`, `unit_movement_v` (rebuild when tables gain columns).
- **Money log:** `/businesses/{id}/money-entries`; amounts are strings; ETB/USD/CNY (foreign needs `fxRate`). Duplicate (CNF-6) → 409; `confirmDuplicate` saves.
- **Lists:** `/businesses/{id|general}/lists/{listKey}` (GET members; POST/PATCH owner); hidden = `is_active` false.
- **New tables need:** standard columns, the `touch_row` and `audit_row` triggers, RLS enabled, `worker_all` plus `app_api` policies. Codes from `private.next_code()`; phones E.164; ids UUID v7 (`profile.id` = `auth.user.id`).
- **Files (Day 12):** R2 on staging, SeaweedFS (`pnpm storage:up`) locally/CI; `upload-url` → browser PUT → `complete` inserts the row. JPEG/PNG/WebP/HEIC/PDF ≤ 20 MB.
- **Document access:** follows its record (`private.document_record_visible()`); change/archive = uploader or documents.edit.
- **Contacts (Day 13, docs updated):** `/businesses/{id|general}/contacts` (+ `/summary`); same phone in the space → 409 `DUPLICATE_SUSPECTED`; money entries carry `contactId`.
- **Quick log (Day 14, docs updated):** `note` rows with `is_quick_log`; `/quick-logs` (+ `/convert` into task, money entry, escalation, unit). Author or notes.edit until converted.
- **Notes (Day 15, docs updated):** `/notes`; follows its record (`private.note_record_visible()`); author or notes.edit change/archive; decision = `isDecision` + `decidedOn` + contact.
- **Pipelines (Day 16, docs updated):** `/pipelines` (members read, owner writes), `/stages` PUT replaces the list. `code_prefix`; ready-made Import from China (SH) and Local assembler (LA).
- **Shipments (Day 17, docs updated):** `/products` (units rights), `/purchase-orders` (PO-001; `pipelineId` starts a shipment), `/records` + `/stage-events` (pipelines rights). Current stage = furthest reached; final → done.
- **Conflicts (Day 18, docs updated):** `/stage-events/{id}/confirm|correct|cancel` (confirm others', correct/cancel own, owner any); `/change-pipeline` keeps code and history. CNF-3: `components/ConflictCompare.tsx`.
- **Live (Day 18, docs updated):** `/api/v1/live` (in-memory hub): first message `auth`, then `join`/`editing`; server sends `presence` and `changed`; 2 min idle. Web `useLiveRecord()`.
- **Units (Day 19, docs updated):** `/units` (+ `/bulk` ≤ 200 all-or-none, `/summary`, `/{id}/move`); units.create adds, units.edit changes/moves; numbers optional, upper-cased; chassis unique per business → 409 DUPLICATE naming lines. `unit_movement` = history; sold keeps buyer + price (hidden by `unit_movement_v`). Screens: Bajajs under More.
- **Receiving (Day 19, docs updated):** `/purchase-orders/{id}/receive` in parts (units.create + pipelines.edit); all arrived → order `received`, shipment `done`; 422 over_received / order_received / order_cancelled / quantity_product.
- **Expiry:** `expiringWithinDays` + "Expiring soon" on `/documents`; reminders in Week 5.
- **Web hosting:** a Cloudflare Worker (staging until launch); `VITE_API_URL` at build time (empty locally).
- **Staging:** Render `obh-api-staging` (auto-deploy off), Postgres `obh-staging` (expires after 30 days unless upgraded); README "Staging".
- **Web app:** React 18, React Router 7, TanStack Query, Tailwind 4, i18next (en/am, same keys); bearer token in localStorage.
- **UI (`design/ui-redesign.md`):** shadcn/ui; phone bar Today · Inbox · Add · Businesses · More; record pages: details · files · Notes · history; dark mode.
- **Business look:** `color` and `icon`, never status. Hold-to-approve above 500,000 ETB.
- **Confirmations:** never `window.confirm/alert/prompt`; use `useConfirm()` (`components/ConfirmDialog.tsx`, Radix AlertDialog): title, action-named button, "Go back".
- **TypeScript:** runs directly on Node ≥ 22.18; `.ts` imports; `erasableSyntaxOnly`.
- **Tests:** API files run one at a time. Test phones +2519140…+2519192… by area (see each test file's header; next free: +2519197…), dev seed +251911000001/2. Browser-test data is named `E2E …` and archived by `scripts/e2e-cleanup.sql`.
- **CI:** storage (SeaweedFS), db:check, dev users, typecheck, tests, web build, Playwright (Pixel 7) with the dev seed.
- **Git:** branch per day, named `dayN/<topic>`; commit and push at end of day; open a PR against `main`; the user merges.

## Conventions

- **Packages:** `@obh/web`, `@obh/api`, `@obh/worker`, `@obh/shared` (`/server` for Node-only). Routes under `/api/v1` (`apps/api/src/app.ts`) use `requireUser`, then `withUser(apiPool, …)`. Local setup: `README.md`.

## Open items

- **Day 19 PR** waits for the user to merge; then run the new migration on staging (dbmate with `.env.staging`) and redeploy; test the live label between two phones on staging.
- **Settings hardening (offered, not done):** trim spaces/line breaks from env settings in `config.ts` (a pasted line break in `S3_BUCKET` broke staging uploads on Day 13).
- **Contacts later:** General contact types UI (API ready); contacts on escalations/tasks; balances on the summary.
- **Documents later:** cleanup of unfinished uploads; expiry reminders (Week 5); files in General.
- **Quick log later:** the money form's contact list shows only the business's contacts (General contacts are accepted by the API but not offered).
- **Not yet built (UI):** cmdk switcher, TanStack Table, sonner (approved when needed), offline state; bundle 234 kB gzipped.
- **Money later:** daily closing and approval rules (P2), `/dashboard/money` (Week 5), location limits not enforced.
- **Later:** role scope for other modules; outside-party grants (Week 4); template checklist titles are English only.
- **Pipelines later:** required documents and "applies to sourcing" per stage (API only); stage alerts (Week 5); editing order lines on screen; ACT-3 notices of stage entries; order prices visible to all members with the module; `members.ts` pg warning.
- **Units later:** receiving quantity products (stock module); a full sale record (sales module); landed cost per unit (COST-1, P2); outside-party grants on units (Day 20).
- **Security:** inactivity sign-out; Better Auth rate limit on staging; self-editable profile fields.
- **Amharic review** of `am.json`; **staging smoke tests**; housekeeping (repo public, CI branch rule, unused Supabase project).
