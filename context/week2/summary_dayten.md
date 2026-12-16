# Day Summary — Day 10 (Week 2), Dec 16, 2026

## What I worked on today

Day 10 finishes the task views and prepares staging, the online test copy of the app.
- **Task views:** the Tasks page now has four tabs: Mine, Overdue (red, with a count), To do and Done. The Today page shows "My tasks" that are due today or overdue.
- **Connecting web and API:** the web app on Cloudflare can now talk to an API at a different address on Render. The API allows only that one website (CORS).
- **Staging tools:** a script prepares the staging database safely, a script creates the real owner's login, and GitHub now migrates the staging database and deploys the API after each merge.
- **A blocker fixed:** a brand-new owner, with no business yet, now gets the "Add business" button.

The Render account and services still have to be created by you; the step-by-step instructions are in the README and in my message.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | "Mine" and "Overdue" views on the Tasks page (plus To do and Done) | Roadmap Week 2 "my tasks and overdue"; PRD TSK-1 | ✅ Done |
| 2 | Today page card: my tasks due today and overdue | PRD "Due and overdue" (full Today screen in Week 5) | ✅ Done |
| 3 | CORS: only the web app's address may call the API; the login token header is readable | Architecture §9 "strict CORS" | ✅ Done |
| 4 | Web app reads the API address at build time (`VITE_API_URL`) | Architecture §10 | ✅ Done |
| 5 | `/me` says whether the user owns the account (`isOwner`); new owners can add their first business | API §2 | ✅ Done |
| 6 | Staging database setup script (migrations, app users, settings) | Architecture §4, §10 | ✅ Done (to be run by you) |
| 7 | Owner login script for staging | Roadmap Week 2 "Done when" | ✅ Done (to be run by you) |
| 8 | GitHub Action: migrate staging, then deploy the API to Render | Architecture §10 step 2 | ✅ Done (waits for the secrets) |
| 9 | Render and Cloudflare setup | Architecture §10 | ⏳ Waiting on you (instructions given) |
| 10 | Playwright smoke tests against staging after deploy | Architecture §10 step 2 | ⏸ Later (open item) |
| 11 | Week 2 summary | CLAUDE.md "Weekly Summary" | ✅ Done |

## Decisions made (with your input)

- **Task views:**
  - The Tasks page gets four tabs: Mine, Overdue, To do and Done. Staff start on Mine and the owner starts on To do. Overdue is red and shows a count.
  - Today gets a small "My tasks" card; Week 5 replaces it with the full Today screen.
  - Chosen so staff open the app straight onto their own work.
- **Web to API on staging: direct calls with CORS.** The web app calls the Render address directly. The API answers browsers only from the web app's address and lets it read the login token header. This matches the Architecture's "strict CORS" line.
- **CORS through `@fastify/cors`** (new dependency, approved): Fastify's official plugin, which handles the browser's "may I?" (preflight) requests correctly.
- **Migrations on staging through GitHub Actions:** after CI passes on `main`, a job migrates the staging database, then asks Render to deploy. Render's auto-deploy is off, so new code never runs before its database changes.
- **The current Cloudflare Worker is staging** until launch; a separate production Worker comes then.
- **`/me` gains `account.isOwner`.** The web app used to guess "owner" from owning a business, which failed for a brand-new owner on staging.

My own choices:
- **The API honours Render's `PORT` setting** (locally still `API_PORT`, default 3000).
- **The staging build uses a fixed pnpm version** (`npx pnpm@12.14.0`) and starts the API with plain `node`, avoiding Render's permissions for global tools.
- **The staging database script stops if Render's database user cannot create other users.** The security design needs separate users (Architecture §4), so it must not quietly fall back to the main user. This is the one thing I could not confirm in Render's documentation.
- **Free Render database expiry:** a free Render database is deleted 30 days after it is created, with 14 days' grace to upgrade. It has no backups. Fine for demos; upgrade before real data.

## Design doc changes

All approved today:

1. **Architecture §10 table, Staging row.**
   - Was: "| Staging | Cloudflare Workers preview version | Render staging services | Render Postgres (staging database) |"
   - Now: "| Staging | Cloudflare Worker `owners-business-helper` (deploys from `main`; a separate production Worker is added at launch) | Render staging API (the background worker is added when it has jobs) | Render Postgres (staging database) |"
   - Reason: previews are off, and the free plan has no free background workers.
2. **Architecture §10 Pipeline, step 1.**
   - Was: "1. On every pull request: type check, lint, unit and API tests, build; a Cloudflare preview of the web app."
   - Now: "1. On every pull request: type check, lint, unit and API tests, build, Playwright tests."
3. **API Documentation §2, `/me` example.**
   - Was: `"account": { "id": "0193...", "name": "Abebe Group" },`
   - Now: `"account": { "id": "0193...", "name": "Abebe Group", "isOwner": true },`

## What each thing does, explained simply

**What I did:** Everyone now sees their own jobs and the late ones at a glance. I also built everything needed to put the app online for testing, so it only needs switching on.

**Why I did it:** The roadmap asks for "my tasks" and "overdue" this week. The Week 2 goal is that the owner does all this from his phone, which means the app must be reachable on the internet, not only on my computer.

**Tools/files I touched:**
- **The web app:** the task tabs, the Today card, and the setting that says where the API lives.
- **The API** (the program on the server the app talks to): CORS (a rule that says which websites may talk to it), the port setting, and the new owner flag.
- **Render** (the company that will host the API and the database online): setup scripts and instructions.
- **GitHub Actions** (robots that run checks on every change): a new step that updates the online database and starts a deploy.

**How it helps the project:** Staff see their own list first and nothing late is hidden. Once you create the Render account and follow the steps, every approved change goes online automatically, in the right order.

**Baby-version explanation:**

- **The tabs** are like trays on a desk labelled "Mine", "Late", "To do" and "Done". The "Late" tray glows red and shows how many papers are in it.
- **The Today card** is a sticky note on the front door: "You have 2 late jobs and 1 due today."
- **Staging** is a dress rehearsal theatre. Before the real show (production), we put the whole play on a real stage so the owner can try it from his phone.
- **CORS** is the guest list at the API's door: only our own web app is on it, so other websites can't send requests in a visitor's name.
- **The database script** is like setting up a new branch office's safe. It gives three staff members their own keys (one for the API, one for logins, one for background jobs), each opening only their own drawers. It writes the keys down once, for you to put in Render.
- **The GitHub Action** is a careful foreman. Each time a change is approved, he rebuilds the shelves first (the database migrations), then lets the new stock in (the new code). That way the stock never arrives before its shelves.
- **The free database's 30-day limit** is like a free trial storage room: perfect for rehearsals, but move to a paid room before keeping anything real in it.

## What's blocked / waiting on you

- **Merging the Day 10 pull request.**
- **Creating the Render account and following the staging steps** (README "Staging", and my message).
- **A native-speaker check** of the new Amharic text (task tabs, Today card).

## What I plan to do next

- **Once staging is up:** check sign-in on staging together, then try the Week 2 "Done when" there: set up three businesses, invite a manager, and approve an escalation from the phone.
- **Week 3 (Days 11–15):** money, quick log, contacts and documents (Roadmap Week 3; PRD money, quick log, contacts and documents requirements).

## Files changed today

- **Docs (approved):** `Docs/Owner_Business_Helper_Architecture.md` (§10 Staging row, Pipeline step 1), `Docs/Owners_Business_Helper_API_Documentation.md` (§2 `/me` example).
- **API:**
  - `apps/api/src/app.ts`: CORS for `corsOrigin`.
  - `src/index.ts`: passes `WEB_ORIGIN`.
  - `src/config.ts`: `PORT`.
  - `src/me.ts`: `account.isOwner`.
  - `package.json`: `@fastify/cors` and the `create-owner:staging` script.
  - `scripts/create-owner.ts`: the owner's login and account, with a temporary password.
  - Tests: `test/cors.test.ts` (3 tests); `test/auth.test.ts` checks `isOwner`.
- **Shared:** `packages/shared/src/me.ts` (`isOwner`).
- **Web:**
  - `apps/web/src/features/tasks/TasksPage.tsx`: the four tabs, kept in the address (`?view=`).
  - `tasks/common.tsx`: `taskSpaces()` and `useTaskList()`.
  - `features/dashboard/TodayPage.tsx`: the My tasks card.
  - `features/businesses/common.ts`: `isOwner` from `/me`.
  - `lib/api.ts`: `VITE_API_URL`.
  - `locales/en.json`, `am.json`.
- **Staging:**
  - `scripts/setup-staging-db.sh`, `scripts/staging-db-users.sql`;
  - `.github/workflows/ci.yml`: the `deploy-staging` job; runs on `main` are never cancelled midway;
  - `README.md`: the "Staging" section.
- **Browser tests:** `e2e/tasks.spec.ts` gets a new test (an overdue task shows on Today, under Mine and under Overdue), and its links are matched exactly.
- **Summaries:** this file, `context/week2/summary_weektwo.md`, `context/STATE.md`.

Checks run: all passed.
- migrations up, down and up again;
- typecheck;
- 123 unit and API tests (19 shared, 104 API);
- web build;
- 11 browser tests.

The staging scripts were tried locally where possible: the user SQL ran with the local passwords, and the owner script ran once, refused a repeat, and the test owner was removed. They have not run against Render yet.
