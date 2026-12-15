# Day Summary — Day 2 (Week 1), Dec 15, 2026

## What I worked on today

First we finished the web hosting set up on Day 1's evening. The Cloudflare project turned out to be a Worker, not a Pages project. We fixed its build and deploy commands, switched the docs from Pages to Workers (approved), and the web app is now live at https://owners-business-helper.abelassefa1292.workers.dev. We also created the two R2 file buckets. Then Day 2 proper:
- an automatic checker on GitHub that tests every change;
- the database "staff badges" (roles) that decide what each part of the system may do;
- the first nine tables, which hold the owner's account, his businesses, locations, people, roles and access.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | Cloudflare R2 buckets `obh-documents-staging` and `obh-documents-prod` | Architecture §1 (File storage); Database Design "Shared building blocks" | ✅ Done |
| 2 | Web app hosted on a Cloudflare Worker (static assets), deployed and live | Architecture §1, §10; Roadmap Week 1 | ✅ Done |
| 3 | Docs: Cloudflare Pages → Cloudflare Workers (PR #3) | Architecture §1, §2, §10, §11; Roadmap Week 1 | ✅ Done |
| 4 | GitHub Actions CI: migrations up/down/up, type check, tests, web build | Architecture §10 "Pipeline", step 1 | ✅ Done (first run green) |
| 5 | Database roles `app_api`, `app_worker`, `app_auth` | Architecture §4 "Two layers of permission"; Database Design "No hard deletes" | ✅ Done |
| 6 | Core access tables: profile, account, template, business, location, role, role_permission, membership, access_grant | Database Design "Core and access tables"; Roadmap Week 1 migrations | ✅ Done |
| 7 | Version trigger, RLS switched on for every new table | Database Design "Standard columns", "Row-level security" | ✅ Done (policies Day 4) |
| 8 | Render staging | Roadmap Week 1 | ⏸ Moved to Week 2 (your choice) |

## Decisions made (with your input)

- **Web hosting on a Cloudflare Worker instead of Pages.** You approved this. A Worker is Cloudflare's recommended option for new sites, is free, and was already connected.
- **R2 bucket names** `obh-documents-staging` and `obh-documents-prod`, placed in Western Europe near Render's Frankfurt region.
- **Render later.** Render is set up in Week 2, and Week 1's "log in" check happens locally until then.
- **Week 1 split** (proposed; recorded in STATE.md only, not in the Roadmap):

| Day | Work |
| --- | --- |
| 2 | CI, roles, core tables |
| 3 | Remaining MVP tables and audit |
| 4 | RLS helpers and policies |
| 5 | Better Auth login, `/me`, layout, business switcher |

Decisions I made while writing the tables. Please check these, and say if you want any changed:
- **Phone numbers are stored in international format,** for example +251911234567. Any other format is rejected, so every number can be matched reliably at login.
- **`fiscal_year_start` is stored as month and day ("07-08").** The doc doesn't give a format. A year makes no sense for a value that repeats every year.
- **`role.account_id` may be empty, meaning a built-in role shared by every account,** the same pattern the doc uses for `template`. The doc doesn't say either way for roles.
- **`membership.status` has no fixed list yet,** because the doc gives no values. It defaults to "active".
- **`app_owner` is not created as a separate role.** Tables are owned by whichever user runs migrations, which plays that part.
- **Row-level security is switched on now, with no rules yet.** The API role therefore sees nothing until Day 4 adds the rules. That's the safe default the doc asks for ("a table without RLS is open").
- **Built-in protection:** a deliberately broken insert or update is rejected by the database itself. Examples: an unknown business status, a second membership for the same person in the same business, or a duplicate phone number.

## Design doc changes

- **Architecture** (approved): "Cloudflare Pages" → "Cloudflare Workers (static assets)" in the tech stack, system diagram, environments and cost table.
- **Roadmap** (approved): the Week 1 first bullet now says "Cloudflare Workers (static assets)".

Conflicts found and fixed (both approved by you later on Day 2):
1. **Permission actions differ between docs.** Database Design `role_permission` lists `action` as "view, create, edit, approve, delete". API Documentation §13 has a "settings" column as well. Database Design now reads "`action` (view, create, edit, approve, delete, settings)", and the migration's check list includes `settings`.
2. **Removing a permission needs DELETE, but the API role has none.** Database Design says "no RLS policy allows DELETE for the `app_api` role". Taking a permission away from a role means deleting a `role_permission` row. Database Design "No hard deletes" now adds: "The one exception is `role_permission` rows, which the API may delete when the owner removes a permission from a role (the change is still audited)." The migration grants DELETE on `role_permission` to `app_api` only.

## What each thing does, explained simply

**What I did:** I built an automatic inspector for every change, gave each part of the system its own staff badge, and built the first set of shelves in the filing cabinet.

**Why I did it:** Every feature after this stores data in these shelves, and the inspector stops mistakes before they reach the owner.

**Tools/files I touched:**
- **GitHub Actions** (GitHub's robot that runs checks on every change).
- **Cloudflare Worker** (a small program on Cloudflare's worldwide network; here it simply hands out our web pages).
- **R2 buckets** (locked online cupboards for receipts and PDFs).
- **Database roles** (named badges, each allowed into certain rooms of the database).
- **Migration** (a numbered instruction sheet that changes the database's shape).
- **Trigger** (a rule the database runs by itself whenever something happens).
- **Row-level security** (a guard who checks, row by row, whether you may see a record).

**How it helps the project:**
- **The GitHub inspector.** Whenever someone proposes a change, GitHub borrows a clean computer for a few minutes. It builds a brand-new empty database and applies all our instruction sheets. Then it takes them all back out and puts them in again, runs every test, and builds the website. Only if everything passes does it show a green tick. It's like a building inspector who checks every new floor before anyone moves in.
- **The three badges.**
  - The API's badge lets it read, add and change records, but never throw anything away. Nothing is ever deleted, only archived, like a shop that keeps every old receipt in a box.
  - The worker's badge is a back-office pass.
  - The login system's badge only opens the room where passwords are kept.
- **The nine tables** are shelves for:
  - the owner's group of businesses;
  - each business;
  - its showrooms and warehouses;
  - every person who can log in;
  - job titles and what each title may do;
  - who works in which business;
  - narrow passes for outsiders, like letting the clearing agent update one shipment only.
- **The version counter.** Every time a record changes, its version number goes up by one, automatically. Later, if two people edit the same record at once, the app notices the number has moved and warns them instead of silently overwriting. It's like two cooks checking the order ticket number before changing an order.
- **The guard is already standing at the door.** He has no list of names yet (that's Day 4), so right now he lets nobody from the API in. That's safer than an open door.

**Baby-version explanation:** Imagine you're building a house. Today I hired an inspector who checks every new wall before it's painted. I handed out key cards so the electrician can't open the safe. I also put up the first shelves in the storeroom, each with a label and a counter that ticks every time something on it is moved.

## What's blocked / waiting on you

- **Check the table decisions above:** phone format, fiscal year format, built-in roles, membership status.
- **Make sure the Cloudflare build for `main` uses the new deploy command.** I deployed production manually from my machine once, because the dashboard build only uploaded a preview.
- **Merge pull request #4** (Day 2) into `main`, when you decide. You asked me not to merge it.
- **Optional:** make the GitHub repo private, and add a branch rule that requires the CI check before merging.

## What I plan to do next

Day 3, mapped to Roadmap Week 1 "Database migrations for the MVP tables" and "audit trigger":
- contact, escalation, task, money_entry, note, document;
- the pipeline tables, unit, activity and notification;
- `audit_log`, `sequence_counter` and the audit trigger.

Mapped to PRD: the data foundations for escalations, tasks, money log, quick log, documents and pipelines.

## Files changed today

- `apps/web/wrangler.jsonc`: Cloudflare Worker config for the web app (PR #2).
- `Docs/Owner_Business_Helper_Architecture.md`, `Docs/Owners_Business_Helper_Roadmap.md`: Pages → Workers (PR #3).
- `.github/workflows/ci.yml`: CI workflow.
- `scripts/check-migrations.sh`, `package.json`: `pnpm db:check` (all migrations up, all down, up again).
- `db/migrations/20261215010000_create_app_roles.sql`: roles `app_api`, `app_worker`, `app_auth`, with default privileges.
- `db/migrations/20261215020000_create_core_access_tables.sql`: the nine core tables, `private.touch_row()` trigger, RLS enabled.
- `apps/api/test/db/core-tables.test.ts`: seven database tests.
- `Docs/Owners_Business_Helper_Database_Design.md`: "settings" action; `role_permission` DELETE exception (approved).
- `context/STATE.md`, `context/week1/summary_daytwo.md`: state and this summary.
