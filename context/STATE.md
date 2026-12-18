# Project State

Last updated: Dec 18, 2026 (end of Day 20, end of Week 4)

## Where we are

- **Current day:** Day 20 done; Week 4 is complete ("Done when" met and tested). Next: Week 5, Day 21 (Owner dashboard, notifications, languages): read the Week 5 roadmap section and `context/week4/summary_weekfour.md` first.
- **Branch:** `day20/outside-access`, PR open against `main` (PRs up to #28 merged). The user merges; do not merge.
- **Latest summaries:** `context/week4/summary_weekfour.md`, `summary_day20.md`, `summary_day19.md`.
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
- **Live (Day 18, docs updated):** `/api/v1/live` (in-memory hub): `auth` first, then `join`/`editing`; server sends `presence` and `changed`. Web `useLiveRecord()`.
- **Units (Day 19, docs updated):** `/units` (+ `/bulk` ≤ 200 all-or-none, `/summary`, `/{id}/move`); numbers optional, upper-cased, chassis unique per business; `unit_movement` = history; sale price hidden by `unit_movement_v`.
- **Receiving (Day 19, docs updated):** `/purchase-orders/{id}/receive` in parts (units.create + pipelines.edit); all arrived → order `received`, shipment `done`.
- **Outside access (Day 20, docs updated):** `/records/{id}/access` (owner only): picks a contact with a phone, creates an "Outside party" membership (built-in role, no rights; `membership.contact_id` set) and a grant `view, record_stage, add_files` on that record; new login → temporary password shown once; 409 `ALREADY_MEMBER` for full members; DELETE revokes (history kept). `private.grant_allows(type, id, action)`. Outside parties read no notes. Web: `isOutsideOnly(me)` → "Shipments shared with you" home, menus Today + More.
- **Activity source (Day 20, docs updated):** items carry `source {type, contact}`; an outside party's own entries are `outside_direct`; filter `actorType=outside`. `RecordHistory` on money entries and contacts. Stage recorded/corrected by anyone but the owner → stored owner notice (shown in Week 5).
- **Expiry:** `expiringWithinDays` + "Expiring soon" on `/documents`; reminders in Week 5.
- **Staging:** Render `obh-api-staging` (auto-deploy off), Postgres `obh-staging` (expires after 30 days unless upgraded); README "Staging".
- **Web app:** React 18, React Router 7, TanStack Query, Tailwind 4, i18next (en/am, same keys); bearer token in localStorage.
- **UI (`design/ui-redesign.md`):** shadcn/ui; phone bar Today · Inbox · Add · Businesses · More; record pages: details · files · Notes · history; dark mode.
- **Business look:** `color` and `icon`, never status. Hold-to-approve above 500,000 ETB.
- **Confirmations:** never `window.confirm/alert/prompt`; use `useConfirm()` (`components/ConfirmDialog.tsx`, Radix AlertDialog): title, action-named button, "Go back".
- **TypeScript:** runs directly on Node ≥ 22.18; `.ts` imports; `erasableSyntaxOnly`.
- **Tests:** API files run one at a time. Test phones +2519140…+2519192… by area (see each test file's header; next free: +2519200…; e2e agents use 09173…), dev seed +251911000001/2. Browser-test data is named `E2E …` and archived by `scripts/e2e-cleanup.sql`.
- **CI:** storage (SeaweedFS), db:check, dev users, typecheck, tests, web build, Playwright (Pixel 7) with the dev seed.
- **Git:** branch per day, named `dayN/<topic>`; commit and push at end of day; open a PR against `main`; the user merges.

## Conventions

- **Packages:** `@obh/web`, `@obh/api`, `@obh/worker`, `@obh/shared` (`/server` for Node-only). Routes under `/api/v1` (`apps/api/src/app.ts`) use `requireUser`, then `withUser(apiPool, …)`. Local setup: `README.md`.

## Open items

- **Day 20 PR** waits for the user to merge; then run migration `20261227000000` on staging and redeploy; test on two phones: the live label and the agent recording a stage.
- **Week 5 needs:** show stored notifications (in-app, live) and send them by Telegram; stage alerts (`maxDays`); expiry reminders.
- **Outside parties later:** §5 members/grants endpoints (not built; access is given from the record page); grants on units; agents can't see contact names on a shipment (contacts RLS).
- **Settings hardening (offered, not done):** trim spaces/line breaks from env settings in `config.ts`.
- **Contacts later:** General contact types UI (API ready); contacts on escalations/tasks; balances on the summary.
- **Documents later:** cleanup of unfinished uploads; files in General.
- **Quick log later:** the money form's contact list shows only the business's contacts.
- **Not yet built (UI):** cmdk switcher, TanStack Table, sonner (approved when needed), offline state; bundle 236 kB gzipped.
- **Money later:** daily closing and approval rules (P2), `/dashboard/money` (Week 5), location limits not enforced.
- **Later:** role scope for other modules; template checklist titles are English only.
- **Pipelines later:** required documents and "applies to sourcing" per stage (API only); editing order lines on screen; order prices visible to all members with the module; `members.ts` pg warning.
- **Units later:** quantity products (stock module); a full sale record (sales module); landed cost per unit (COST-1, P2).
- **Security:** inactivity sign-out; Better Auth rate limit on staging; self-editable profile fields.
- **Amharic review** of `am.json`; old e2e test titles saying "his" (offered to change to "their"); **staging smoke tests**; housekeeping (repo public, CI branch rule, unused Supabase project).
