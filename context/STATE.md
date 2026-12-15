# Project State

Last updated: Dec 15, 2026 (end of Day 1)

## Where we are

- **Current day:** Day 4 done (Week 1). Next: Day 5 (Better Auth login, `/me`, layout, business switcher). Day 5 ends Week 1, so also write `summary_weekone.md`.
- **Branches:** `main` has Days 1–2. PR #6 brings Day 3 (`day3/mvp-tables-and-audit`) into `main`, because PR #5 was merged into the already-merged Day 2 branch. The Day 4 PR (`day4/row-level-security`) targets `main` and is branched from Day 3. The user merges; do not merge. Target stacked PRs at `main`, never at another day's branch.
- **Latest summary:** `context/week1/summary_dayfour.md`.
- **Week 1 split** (proposed; not written into the Roadmap):

| Day | Work |
| --- | --- |
| 2 | CI, roles, core tables |
| 3 | Remaining MVP tables (contact, escalation, task, money_entry, note, document, pipeline tables, unit, activity, notification) plus audit_log, sequence_counter and the audit trigger |
| 4 | RLS helpers and policies, with isolation tests |
| 5 | Better Auth login, `/me`, layout, business switcher |

- **Render moved to Week 2.** Until then, Week 1's "done when" is checked locally.
- **Live web app:** https://owners-business-helper.abelassefa1292.workers.dev

## Standing decisions (one line each)

- No Supabase. Plain PostgreSQL 17: Docker locally (port 54320), Render Postgres for staging and production.
- Migrations: dbmate, plain SQL in `db/migrations` (up and down sections; schema dump off).
- Database access: `pg` (node-postgres) with plain SQL, no ORM; per-request transaction sets `app.user_id` for RLS.
- RLS stays: helpers in `private` read `private.current_user_id()`. Roles: `app_api` (RLS applies), `app_worker` (bypasses RLS), `app_auth` (`auth` schema only), `app_owner` (migrations).
- Login: Better Auth (phone-number, bearer and admin plugins), mounted at `/api/v1/auth`, UUID ids, tables in the `auth` schema.
- Better Auth needs an email per user, so phone-only users get an internal placeholder email.
- `profile.id` = `auth.user.id`; `profile.must_change_password` is used for temporary passwords.
- Until an SMS provider exists, the owner gives temporary passwords by hand and resets forgotten ones. SMS codes come later (R4).
- Telegram is not used for login. The Telegram bot stays in Week 5.
- Web hosting: Cloudflare Worker `owners-business-helper` serving static assets (`apps/web/wrangler.jsonc`), not Pages; deploy command `npx wrangler deploy --config apps/web/wrangler.jsonc`.
- Files: Cloudflare R2, signed URLs issued by the API. Buckets created Dec 15 (location hint weur): `obh-documents-staging`, `obh-documents-prod`. R2 access keys for the API are created later, with the documents feature.
- Live updates: WebSocket at `/api/v1/live` (@fastify/websocket) fed by PostgreSQL LISTEN/NOTIFY; presence kept in API memory.
- Stack as in Architecture §1: React 18 + Vite, Fastify, Zod, TanStack Query, Tailwind + shadcn/ui, pg-boss, Vitest + Supertest + Playwright.
- TypeScript runs directly on Node ≥ 22.18 (type stripping); no tsx. Imports use `.ts` extensions; `erasableSyntaxOnly` is on (no enums).
- CI: `.github/workflows/ci.yml` runs on every PR and push to `main`: `pnpm db:check` (all migrations up, all down, up), typecheck, tests, web build.
- Tables: standard columns on every table; `private.touch_row()` trigger raises `version` and `updated_at`; RLS enabled at creation; documented fixed lists as CHECK constraints.
- Phone stored as E.164 (`+251...`). `business.fiscal_year_start` is `MM-DD` text. `role.account_id` null = built-in role. `membership.status` has no CHECK (no values in the docs).
- `profile.id` → `auth.user.id` FK is added with the Better Auth tables (Day 5). `product_id`, `purchase_order_id` and `sale_id` FKs are added when those tables are built.
- General-space tables (`business_id` null allowed) carry `account_id`: contact, task, note, list_option, activity.
- Readable codes: `private.next_code(business_id, prefix)` gives SH-001 … SH-999, SH-1000 (security definer; app_api may execute).
- Money: amount ≥ 0; ETB fills `amount_etb` from amount and rejects fx_rate ≠ 1; foreign amounts are checked to within 0.01.
- Audit: `private.audit_row()` on 21 tables (not activity, notification or sequence_counter). It reads `app.user_id` and `app.source_type`; `private.audit_log` is partitioned monthly, with 13 months created plus a default partition. A worker job adds months later (Week 5).
- `role_permission.action` includes `settings`. `app_api` may DELETE only `role_permission` rows (approved exception to no hard deletes).
- The user merges pull requests themselves unless they ask me to.
- RLS: helper functions in `private` (security definer): `is_account_owner`, `is_business_owner`, `is_member` (full member, no `contact_id`), `has_membership` (any), `is_account_member`, `has_grant`, `can` (owner always true), `can_see_money`, `shares_business_with`, `membership_business`.
- Policies are `to app_api`: members read; role permission needed to create or edit; outside parties only on granted records; settings tables owner-only; General space owner-only (plus a task's assignee); no DELETE except `role_permission` (owner).
- Worker: an allow-all `worker_all` policy on every table (no BYPASSRLS). New tables need it, plus `app_api` policies.
- Money: `money_entry` rows need `can_see_money`; the app reads `escalation_v`, `note_v` and `unit_v` (amounts nulled). Rebuild a view when its table gains columns.
- The API must run each request as `app_api` with `app.user_id` set; with nothing set, nothing is visible. Tests use `set local role app_api` + `set_config`.
- API test files run one at a time (`apps/api/vitest.config.ts`).
- Branch per day, named `dayN/<topic>`; commit and push at end of day; ask before merging to `main`.

## Conventions

- Workspace packages: `@obh/web`, `@obh/api`, `@obh/worker`, `@obh/shared`.
- API routes are registered under the `/api/v1` prefix in `apps/api/src/app.ts`.
- API tests need the local database running (`pnpm db:up`).
- Local settings are in `.env` (copied from `.env.example`, never committed).

## Open items

- **Waiting for approval:** the `/health` "database down" response (HTTP 503, `{status: "degraded", db: "down"}`) needs an API doc update. Wording is in the Day 1 summary.
- **Waiting for approval:** merge Day 1 branch into `main`.
- The user should check the Cloudflare build for `main` uses deploy command `npx wrangler deploy --config apps/web/wrangler.jsonc`. Production was deployed manually once.
- `task.status` and `priority` columns have no CHECK lists (no values in the docs); ask the user if they want fixed lists.
- Check whether Render Postgres allows `CREATE ROLE` for the app roles before writing the roles and RLS migration.
- Test Better Auth's admin API for creating phone + temporary-password users (Architecture §14).
- Render, Cloudflare Pages and GitHub Actions setup needs the user's accounts.
- No linter configured yet (the CI plan mentions lint). Ask before adding ESLint.
- The GitHub repo is public and contains business details from the PRD. The user may want it private.
- The Supabase project `Owners_Business_Helper` is unused; the user can delete it.
