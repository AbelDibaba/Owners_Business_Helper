# Project State

Last updated: Dec 19, 2026 (end of Day 24)

## Where we are

- **Current day:** Day 24 done (Telegram bot, notification settings). Next: Day 25: PWA, phone check, speed check (Today < 3 s on 3G), `summary_weekfive.md`.
- **Week 5 plan (agreed):** 21 Today · 22 business cards + Ethiopian dates · 23 in-app notifications + follow · 24 Telegram + preferences · 25 PWA, phone check, speed check, weekly summary.
- **Branch:** `day24/telegram`, PR open against `main` (PRs up to #33 merged). The user merges; do not merge.
- **Latest summaries:** `context/week5/summary_day24.md`, `summary_day23.md`; `context/week4/summary_weekfour.md`.
- **Staging is live:** web on Cloudflare (deploys from `main`), API on Render service `owners-business-helper` (owners-business-helper.onrender.com). CI migrates staging and calls the deploy hook after each merge (fixed by PR #31: secrets are trimmed).

## Standing decisions (one line each)

- **Database:** PostgreSQL 17: Docker locally (port 54320), Render for staging and production.
- **Migrations:** dbmate, plain SQL in `db/migrations` (up and down). `pnpm db:check` = all up, all down, all up, then re-grants the dev users. It clears local data.
- **Database access:** `pg`, no ORM; `withUser(pool, userId, fn)` sets `app.user_id` and `app.source_type`.
- **Database users:** `obh_api` (RLS, no DELETE), `obh_auth`, `obh_worker` (allow-all); `scripts/dev-db-users.sql`.
- **Login:** Better Auth at `/api/v1/auth` (phone-number, bearer, admin); no self sign-up. `/me`: profile, memberships (role, `canSeeMoney`, permissions).
- **API docs:** Swagger at `/api/docs` when `API_DOCS_ENABLED=true`; schemas from shared Zod; every route needs `schema`.
- **Businesses/roles:** new business gets its defaults; `STANDARD_ROLES`; invites/resets by phone (temporary password).
- **Escalations:** approval/problem/big_debtor/info; codes `ES-001`; decide needs `escalations.approve`.
- **Tasks:** open/in_progress/done/cancelled; overdue on the Addis Ababa date; the assignee changes only the status.
- **General space:** `businessId = general` for tasks, contacts, quick logs, lists; owner-only (plus a task's assignee); no files there.
- **Activity:** `recordActivity()` / `notify()` (`activity.ts`); every activity → `private.notify_followers()`; one notification per person per activity (targeted notice replaces the general one).
- **Module off = no new work:** `requireModule()` on every create/edit/decide (422 `module_off`, even the owner); reads allowed; screens offer only businesses with the module on.
- **Role scope** (API §13): `all`/`own`/`assigned`, enforced for tasks (`private.can_scoped()`); others use `private.can()`.
- **API input/errors:** `parse()` with shared Zod; `HttpError`; 42501 → 403, 23505 → 409; `updateVersioned()` → 409 `VERSION_CONFLICT`.
- **RLS:** members read; `private.can()` to create or edit (owner always); outside parties see only granted records; settings owner-only.
- **Money visibility (Day 11):** recording needs `money.create`; without `can_see_money` only own entries; read through the `_v` views.
- **Money log:** `/businesses/{id}/money-entries`; amounts strings; ETB/USD/CNY; duplicate → 409, `confirmDuplicate`.
- **Lists:** `/businesses/{id|general}/lists/{listKey}` (GET members; POST/PATCH owner); hidden = `is_active` false.
- **New tables need:** standard columns, the `touch_row` and `audit_row` triggers, RLS enabled, `worker_all` plus `app_api` policies. Codes from `private.next_code()`; phones E.164; ids UUID v7 (`profile.id` = `auth.user.id`).
- **Files (Day 12):** R2 staging, SeaweedFS local/CI; `upload-url` → PUT → `complete`; ≤ 20 MB.
- **Document access:** follows its record (`private.document_record_visible()`); change/archive = uploader or documents.edit.
- **Contacts (Day 13):** `/businesses/{id|general}/contacts` (+ `/summary`); same phone → 409 `DUPLICATE_SUSPECTED`.
- **Quick log (Day 14):** `note.is_quick_log`; `/quick-logs` (+ `/convert`).
- **Notes (Day 15):** `/notes`, follow their record; decision = `isDecision` + `decidedOn`.
- **Pipelines (Day 16):** `/pipelines` + `/stages` (PUT replaces); presets SH and LA.
- **Shipments (Day 17):** `/products`, `/purchase-orders` (PO-001), `/records` + `/stage-events`; current stage = furthest reached.
- **Conflicts (Day 18):** `/stage-events/{id}/confirm|correct|cancel`; `/change-pipeline`.
- **Live (Day 18):** `/api/v1/live` hub: `auth`, `join`/`editing`; `presence`, `changed`, `notification`.
- **Units (Day 19):** `/units` (+ `/bulk`, `/summary`, `/{id}/move`); `unit_movement` = history; sale price via `unit_movement_v`.
- **Receiving (Day 19):** `/purchase-orders/{id}/receive` in parts; all arrived → order received, shipment done.
- **Outside access (Day 20):** `/records/{id}/access` (owner): "Outside party" membership + grant; `private.grant_allows()`; web "Shipments shared with you".
- **Activity source (Day 20):** items carry `source {type, contact}`; `RecordHistory` on money entries and contacts.
- **Today (Day 21):** `/dashboard/today` (waiting, due, stage limits, expiring documents) and `/dashboard/money` (ETB; own entries without money visibility); `?locationId=`; "Where I am" in localStorage `obh.whereIAm`.
- **Business cards (Day 22):** `/dashboard/businesses`: common figures + EV extras (shipments per stage, open orders per currency, units); replaces "Your businesses".
- **Ethiopian dates (Day 22):** `@obh/shared` `ethiopian.ts` (no library); API `etDate`; web `lib/dates.ts` `useBothDays()` on important dates only (Today, due, money days, stages, expiry), both languages.
- **Notifications (Day 23, docs updated):** `/notifications` (+ `unreadCount`, activity joined), `/{id}/read`, `/read-all`; web bell + `/notifications`; live `{type:'notification'}` via `pg_notify('obh_notification')` → `listenForNotifications`; 60 s fallback poll.
- **Following (Day 23, docs updated):** `record_follower` (level all/outside_only/none, `automatic`); owner follows all without a row; creator and task assignee auto-follow; `/followers/{type}/{id}`; "Notify me about" under History. Per-business preferences (ACT-4) are P2.
- **Telegram (Day 24, docs updated):** `/me/telegram-link` (POST one-time code 15 min → `t.me/<bot>?start=`, DELETE), `/hooks/telegram` (secret header; `/start`, `/stop`); polling locally; `profile.telegram_*`; message in `profile.language` with Open link; one `telegram` notification row per delivery.
- **Settings (Day 24, docs updated):** `/notification-preferences`: Telegram on/off + quiet hours (Addis time, hold until end); general `notification_pref` row; per-business P2. `PATCH /me {language}`; the app saves its language.
- **Jobs (Day 24, docs updated):** pg-boss 12 (`apps/api/src/jobs/`, schema `pgboss` from the migration, `createSchema: false`), run inside the API on staging; `deliver-notification` (stately, 3 retries) + `telegram-sweep` every 5 min.
- **Expiry:** `expiringWithinDays` + "Expiring soon" on `/documents`; reminders in Week 5.
- **Staging:** Render `owners-business-helper` (free plan sleeps; short 502 normal), Postgres `obh-staging`; README "Staging".
- **Web app:** React 18, React Router 7, TanStack Query, Tailwind 4, i18next (en/am, same keys).
- **UI (`design/ui-redesign.md`):** shadcn/ui; phone bar Today · Inbox · Add · Businesses · More; dark mode.
- **Business look:** `color` and `icon`, never status. Hold-to-approve above 500,000 ETB.
- **Confirmations:** never `window.confirm/alert/prompt`; use `useConfirm()` (`components/ConfirmDialog.tsx`).
- **TypeScript:** runs directly on Node ≥ 22.18; `.ts` imports; `erasableSyntaxOnly`.
- **Tests:** API files run one at a time. Test phones +2519140…+2519192… by area (see each test file's header; next free: +2519208…; e2e agents use 09173…, bell invites 09174…), dev seed +251911000001/2. Browser-test data is named `E2E …` and archived by `scripts/e2e-cleanup.sql`.
- **CI:** db:check, dev users, typecheck, tests, web build, Playwright; after merge migrates staging + deploy hook.
- **Git:** branch per day, named `dayN/<topic>`; commit and push at end of day; open a PR against `main`; the user merges.

## Conventions

- **Packages:** `@obh/web`, `@obh/api`, `@obh/worker`, `@obh/shared` (`/server` for Node-only). Routes under `/api/v1` (`apps/api/src/app.ts`) use `requireUser`, then `withUser(apiPool, …)`. Local setup: `README.md`.

## Open items

- **Day 24 PR** waits for the user to merge (migration `20261229000000_telegram`). **User to create the bot** (README Staging step 8) and set `TELEGRAM_*` in Render.
- **Week 5 needs:** Day 25 PWA/phone/speed; free Render sleep delays held Telegram messages (worker at launch); stage alerts (`maxDays`); expiry reminders. Today lacks "missed reports"; drinks/SACCO card figures, dealer balances and warranty wait for their modules.
- **Outside parties later:** §5 members/grants endpoints; grants on units; agents can't see contact names on shipments.
- **Notifications later:** follow control on money entries/contacts screens; titles stored in English (fallback).
- **Settings hardening (offered):** trim line breaks from env settings in `config.ts` (CI secrets already trimmed).
- **Contacts later:** General contact types UI; contacts on escalations/tasks.
- **Documents later:** cleanup of unfinished uploads; files in General.
- **Not yet built (UI):** cmdk switcher, TanStack Table, sonner, offline state.
- **Money later:** daily closing and approval rules (P2), `/dashboard/money` (Week 5), location limits not enforced.
- **Later:** role scope for other modules.
- **Pipelines later:** required documents / sourcing per stage (API only); editing order lines on screen; `members.ts` and `/dashboard/today` pg warning (parallel queries on one client).
- **Units later:** quantity products (stock module); a full sale record (sales module); landed cost per unit (COST-1, P2).
- **Security:** inactivity sign-out; Better Auth rate limit on staging; self-editable profile fields.
- **Amharic review** of `am.json`; old e2e test titles saying "his" (offered to change to "their"); **staging smoke tests**; housekeeping (repo public, CI branch rule, unused Supabase project).
