# Day Summary — Day 5 (Week 1), Dec 15, 2026

## What I worked on today

Day 5 made the app usable for the first time:
- people sign in with a phone number and password;
- anyone on a temporary password from the owner must choose their own first;
- the app shows the businesses they belong to, with a switcher, and an Amharic/English toggle.

Behind it, the API now connects to the database with restricted users. Every request runs as the signed-in person, so the Day 4 security rules apply to real traffic. The Week 1 open item, creating a phone + temporary-password user with Better Auth, is solved. Browser tests now prove the whole flow and run on GitHub with every pull request.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | Better Auth tables `auth.user`, `auth.session`, `auth.account`, `auth.verification`; `profile.id` linked to `auth.user.id` | Database Design "Core and access tables"; Roadmap Week 1 | ✅ Done |
| 2 | Better Auth in the API: phone + password, bearer tokens, no self sign-up, SMS codes off | Architecture §1, §9; API §2 | ✅ Done |
| 3 | Creating a user with phone + temporary password (the Week 1 open item) | Architecture §14 open item; API §2 | ✅ Done |
| 4 | `mustChangePassword` cleared when the user changes their own password | API §2 | ✅ Done |
| 5 | Restricted database users for the API, Better Auth and the worker; each request runs as the user | Architecture §4 "Request flow", "Two layers of permission" | ✅ Done |
| 6 | `GET /api/v1/me` | API §2; PRD USR-1, USR-2 | ✅ Done |
| 7 | Web: sign-in, change password, layout, business switcher, Amharic/English | Roadmap Week 1 "Login, `/me`, app layout, business switcher"; Architecture §3 | ✅ Done |
| 8 | Sample data script (owner, three businesses, manager) | Roadmap Week 1 "done when" | ✅ Done |
| 9 | Tests: 9 login and `/me` API tests, 8 shared tests, 3 browser tests; browser tests in CI | Architecture §1 "Testing"; CLAUDE.md | ✅ Done |
| 10 | "Log in on staging" | Roadmap Week 1 "done when" | ⏸ Locally done; staging waits for Render (Week 2) |

## Decisions made (with your input)

- **Login setup** (approved on Day 1): Better Auth, phone + password, owner-issued temporary passwords, no Telegram for login.

Decisions I made today. Please check them:
- **Nobody can sign themselves up.** Users are created only by the owner (invites in Week 2), or by the sample-data script locally.
- **Passwords need at least 8 characters.** That's Better Auth's default.
- **Better Auth's usage reporting to its makers ("telemetry") is switched off.**
- **SMS code endpoints refuse with "not available yet"** until an SMS provider is chosen.
- **The sign-in phone must be in international form,** for example +251911234567. The web app converts what people type (0911 234 567, 911234567, …) before sending.
- **Placeholder email for phone-only users:** `<phone digits>@phone.users.invalid`. The `.invalid` ending can never be a real address.
- **The phone is marked verified when the owner creates the user,** because the owner typed it and hands over the password in person. Better Auth's create-user call ignores the phone field, so it's set right after.
- **The "must change password" flag is cleared only by the user's own password change,** never by an owner's reset.
- **New ids are time-ordered UUID v7,** made by our own 20-line function instead of adding a library.
- **Three local database users,** one per role: `obh_api`, `obh_auth` and `obh_worker`. Staging and production will get their own strong passwords.
- **`/me` details:**
  - permissions are written "module.action" (for example `tasks.view`), and the owner gets `["*"]`;
  - `mustChangePassword` is included;
  - `account` is the account the person owns, otherwise the one they work in.
- **React Router version 7,** because version 8 needs React 19 and the docs fix React 18.
- **shadcn/ui and React Hook Form are not used yet.** Today's three small forms don't need them; they'll come in with the bigger forms in Week 2.
- **Sign-in screen language.** It starts in English until the person's profile language is known. The toggle is remembered in the browser.
- **The session token is kept in the browser's local storage,** sent as a bearer token as the API doc says.
- **Browser tests run on a phone-sized screen (Pixel 7),** following "phone-first" in the Architecture doc.

## Design doc changes

- None made.

Proposed, waiting for your approval (API Documentation §2, "Example: `GET /me`"):
- **Current:** the example has no `mustChangePassword`, and permissions show only `["*"]`.
- **Proposed wording** to add under the example: "`mustChangePassword` (boolean) is true while an owner-issued temporary password is in use. `permissions` is `["*"]` for the owner; for anyone else it lists `module.action` strings from their role, for example `["escalations.view", "escalations.create"]`."

## What each thing does, explained simply

**What I did:** I built the front door of the app with a lock, a doorman who checks who you are, and a lobby that shows each person only their own businesses.

**Why I did it:** It's Week 1's finish line: a real person can sign in and see their businesses.

**Tools/files I touched:**
- **Better Auth** (a ready-made, well-tested login system: the doorman).
- **Bearer token** (a digital wristband the app shows on every request to prove who you are).
- **React Router** (decides which screen to show for each address).
- **TanStack Query** (fetches information from the server and remembers it briefly).
- **Tailwind CSS** (a quick way to style screens).
- **i18next** (switches every label between Amharic and English).
- **Playwright** (a robot that opens a real browser, types and clicks like a person, and checks the results).

**How it helps the project:**
- **Signing in.** You type your phone number and password. The doorman checks them and hands you a wristband, the token. Every later request shows the wristband instead of the password, like a festival wristband after showing ID at the gate. A wrong password and an unknown phone get exactly the same answer, so nobody can find out which numbers have accounts.
- **Temporary passwords.** The owner gives a new manager a temporary password by hand. The first time the manager signs in, the app insists on a new password that only they know, like a new bank card that forces you to choose your own PIN.
- **Each request as the person.** When the app asks for "my businesses", the database answers as that person, so the Day 4 locks apply. The owner sees three businesses, and the manager sees only Sanpolo EV and no money.
- **The switcher** narrows the screen to one business, like changing channels. **The language button** flips every label between English and Amharic.
- **The browser robot** signs in as the owner and the manager, clicks through, and checks the screens on a phone-sized window. GitHub now runs it on every change.
- **A bug the robot found.** After saving a new password, the app showed an old remembered answer and sent the manager back to the password page. I fixed it so the app always asks the server again after signing in or changing a password.

**Baby-version explanation:** Imagine you're building a house. Today I fitted the front door and gave it a doorman. Guests with a temporary key must cut their own key on the first visit. Once inside, each guest sees only the rooms they're allowed in, with a sign on the wall they can flip between Amharic and English.

## What's blocked / waiting on you

- **Approve the `/me` doc wording above,** or tell me what to change.
- **Check the Amharic labels.** I wrote them, and a native speaker should review them (`apps/web/src/locales/am.json`).
- **Render, in Week 2,** for the "log in on staging" part of Week 1's finish line.
- **Open security items:**
  - automatic sign-out after inactivity on shared computers (Architecture §9);
  - confirming Better Auth's login rate limit on staging;
  - limiting which profile fields a user may change about themselves.

## What I plan to do next

Week 2, mapped to Roadmap Week 2 "Businesses, people, escalations, tasks":
- Render staging (API and Postgres) and connecting the Cloudflare web app to it;
- creating businesses from templates;
- inviting members by phone with temporary passwords;
- escalations, tasks.

Mapped to PRD: USR-1, the escalation requirements, and the task requirements.

## Files changed today

- `db/migrations/20261215070000_create_auth_tables.sql`: Better Auth tables, `profile.id` → `auth.user.id`.
- `scripts/dev-db-users.sql`, `scripts/run-sql.sh`, `scripts/check-migrations.sh`: local login users (re-granted after `db:check`).
- `packages/shared/src/uuid.ts`, `phone.ts`, `me.ts`, `server.ts` (+ tests): UUID v7, phone normalization, `/me` schema.
- `apps/api/src/config.ts`, `db.ts`, `auth.ts`, `users.ts`, `me.ts`, `app.ts`, `index.ts`: settings, per-user transactions, Better Auth, user creation, `/me`, routes.
- `apps/api/scripts/seed-dev.ts`: sample data; resets the manager's temporary password on rerun.
- `apps/api/test/auth.test.ts`: 9 login and `/me` tests; database tests moved to their own phone range.
- `apps/web/src/**`: sign-in, change password, layout, switcher, Today placeholder, translations, API client.
- `playwright.config.ts`, `e2e/*`: browser tests; `.github/workflows/ci.yml`: browser tests in CI.
- `package.json` (root, api, web), `pnpm-lock.yaml`, `.env.example`, `README.md`, `tsconfig.json`: scripts, libraries and setup.
- `context/week1/summary_dayfive.md`, `context/week1/summary_weekone.md`, `context/STATE.md`.
