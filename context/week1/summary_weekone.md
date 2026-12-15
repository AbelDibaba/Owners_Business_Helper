# Week 1 Summary — Setup and foundations (Days 1–5), Dec 15, 2026

Roadmap Week 1 goal: repository, environments, pipeline, MVP database tables, row-level security and the audit trigger, then login, `/me`, app layout and business switcher.
**Done when:** a user can log in on staging and see their businesses. That works locally and is proven by browser tests on every pull request. The staging half waits for Render, which you moved to Week 2.

Daily detail: [Day 1](summary_dayone.md) · [Day 2](summary_daytwo.md) · [Day 3](summary_daythree.md) · [Day 4](summary_dayfour.md) · [Day 5](summary_dayfive.md)

## How the days chained together

| Day | Built | Took from the day before | Handed to the next |
| --- | --- | --- | --- |
| 1 | Plans changed from Supabase to plain PostgreSQL, Better Auth, Cloudflare R2 and WebSocket. Then the monorepo, local Postgres in Docker, dbmate, the health check, and Cloudflare hosting with two R2 buckets | — | A working skeleton and updated design docs |
| 2 | GitHub Actions checks; database roles for the API, worker and login system; the nine core access tables with version counters | The skeleton and dbmate | Tables for accounts, businesses, people, roles and access |
| 3 | The remaining MVP tables (contacts, escalations, tasks, money, documents, notes, pipelines, units, activity, notifications), readable codes, the money check, and the audit log | The core tables and roles | Every shelf the MVP needs, plus a camera on each |
| 4 | Row-level security: helper functions, rules on every table, money-hiding views, the outside-party limits | All tables and the `current_user_id()` hook from the audit log | A database that refuses what a person may not see or do |
| 5 | Better Auth login, temporary-password change, restricted database users, `/me`, the web app with switcher and languages, browser tests in CI | The security rules and the profile/membership tables | A usable sign-in, ready for Week 2's invites and features |

## Decisions this week

Approved by you:
- **Supabase dropped** for plain PostgreSQL: local Docker for development, Render Postgres for staging and production. There is no paid plan until production.
- **Migrations use dbmate with plain SQL,** not Prisma. Database access uses `pg` with no ORM.
- **Login is Better Auth** with phone + password. The owner hands out temporary passwords until an SMS provider exists, and Telegram is not used for login.
- **Files go in Cloudflare R2.** The web app is hosted on a Cloudflare Worker instead of Pages.
- **Render is set up in Week 2,** on the free plan for staging.
- **Permission actions include "settings".** The API may delete `role_permission` rows: that's the one exception to "no hard deletes".
- **You merge the pull requests.** Day 4 onwards targets `main` directly.

Made by me and listed in each day's summary for you to check. The main ones:
- **Ids and formats:** E.164 phone numbers, UUID v7 ids, codes like SH-001, `fiscal_year_start` stored as MM-DD.
- **Tenancy:** `account_id` on tables that can live in the owner's General space.
- **Security rules:**
  - full members read their business;
  - role permissions are needed to add or change records;
  - outside parties see only granted records;
  - settings are owner-only;
  - money entries are hidden without money access.
- **The worker sees everything through an allow-all rule** instead of the special bypass privilege.
- **`/me` permissions are written "module.action"** strings, with `["*"]` for the owner.

## Design doc changes this week

- **Day 1:** CLAUDE.md doc names and paths. Supabase → plain PostgreSQL, Better Auth, R2 and WebSocket across the Roadmap, Architecture, Database Design and API Documentation.
- **Day 2:** Cloudflare Pages → Cloudflare Workers (Architecture, Roadmap). The "settings" action and `role_permission` deletes (Database Design).
- **Waiting for approval:** `/me` wording for `mustChangePassword` and the permission format (API Documentation §2).

## Open items carried into Week 2

- **Render staging:** the API, Postgres (free plan, rebuilt monthly), database users with strong passwords, and connecting the web Worker to the staging API.
- **The Cloudflare build for `main`** should use `npx wrangler deploy --config apps/web/wrangler.jsonc`.
- **Security:**
  - sign-out after inactivity on shared computers;
  - confirm the login rate limit on staging;
  - limit which profile fields people may change about themselves;
  - check that Render allows creating database roles.
- **Fixed lists** for task status, priority and membership status, if you want them.
- **A native-speaker review** of the Amharic labels.
- **Housekeeping:** make the repo private; add a GitHub rule that requires the checks before merging; delete the unused Supabase project.

## The week explained simply

**What we did:** We designed the house, poured the foundation, put up every shelf, fitted locks on every room, and opened the front door with a doorman.

- **The plans:** we swapped a rented, all-in-one service (Supabase) for parts we own. That's like owning the land instead of renting it: a bit more setup, but no painful move later.
- **The workshop:** one folder holds the screens, the API, the background worker and shared rules. A robot inspector on GitHub checks every change before it's accepted.
- **The shelves:** the database now has a labelled place for everything:
  - businesses, people and roles;
  - escalations, tasks and money;
  - documents and notes;
  - shipments and their stages;
  - each bajaj.
  A camera (the audit log) records every change and who made it.
- **The locks:** each person's key opens only their own rooms. The owner has a master key. The clearing agent's key opens a single shipment. The money safe has its own second lock.
- **The front door:** a person signs in with phone and password. A newcomer with a temporary key must cut their own on the first visit. Inside, they see only their businesses, in Amharic or English.

**Baby version:** Imagine building a house. This week we drew the plans, poured the foundation, built every cupboard, put locks on every room, and hung the front door with a friendly doorman. Next week we start furnishing the rooms: businesses, invites, escalations and tasks.
