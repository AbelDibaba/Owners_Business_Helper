# Day Summary — Day 7 (Week 2), Dec 16, 2026

## What I worked on today

Day 7 is about people. The owner can now invite someone by phone into one of his businesses and choose their role and whether they can see money. He can also limit them to certain locations. When the person is new, the app makes a temporary password that is shown once, with a "Copy message" button so the owner can send it by hand. The person signs in, chooses their own password, and sees only that business. The owner can also change a member, remove them, and give them a new temporary password. A new Roles page lets him tick what each role may do and add custom roles. Before starting, we sorted out the failing Cloudflare check on pull requests: only Cloudflare's preview builds failed, and you turned them off.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | Cloudflare preview check explained; previews turned off by you | Architecture "Web hosting" | ✅ Done |
| 2 | Standard roles per account, custom roles, permission editing | API Documentation §5 `/roles`; PRD USR-1 | ✅ Done |
| 3 | Members list, invite by phone with temporary password, change, remove | API Documentation §5; PRD USR-1, USR-2 | ✅ Done |
| 4 | Owner resets a member's password | API Documentation §5 reset-password; §2 | ✅ Done |
| 5 | Web: "People" section on each business; Roles page; header link for the owner | PRD USR-1, USR-2 | ✅ Done |
| 6 | Tests: 12 API tests for members and roles, OpenAPI check, 2 browser tests | Roadmap Week 2 "Done when" | ✅ Done |
| 7 | Outside-party grants (clearing agent) | API Documentation §5 grants | ⏸ Waits for Week 4 pipelines |

## Decisions made (with your input)

- **Standard roles:** my proposal, accepted. Every account gets these, and the owner can change them later:
  - **Manager:** view, add and edit escalations, tasks, contacts, notes, documents, calendar, reports, pipelines and units; view and add money.
  - **Staff:** view and edit tasks assigned to them; view and add escalations, money, units and notes.
  - **Board member:** view reports, notes, calendar and documents.
  - **Assistant:** view, add and edit calendar, contacts, documents, notes and tasks.
  - **Accountant:** view, add and edit money; view reports and documents.
  - Money amounts stay hidden unless the member's "Can see money" is ticked.
- **Whose password the owner may reset:** only people fully inside his account, chosen so that no owner can take over the login of someone who also works for another owner. The owner's own password can never be reset this way.
- **Temporary password:** 12 characters, like `h7kq-m3xz-9tdp`, with no look-alike characters. It is shown once, with "Copy message", chosen as a balance of safety and ease of passing on by hand.
- **Day 7 scope:** members and role editing (custom roles included). Outside-party grants wait for Week 4.
- **Endpoint shapes** for `/roles`, members, invite and reset-password, as approved.

My own choices, following the docs:
- Standard roles keep their names; custom roles can be renamed. The Owner role is never shown, assigned or changed.
- Inviting someone who already has a login just adds them (no new password). Inviting a removed member brings them back.
- Finding a login by phone and the reset safety check use the worker database connection. That's because a person's other memberships are hidden from the owner by the security rules.

## Design doc changes

None. The work follows API Documentation §5 as written; `validUntil` on invites is the doc's "expiry".

## What each thing does, explained simply

**What I did:** The owner can now add people to a business from his phone, decide what each person may do, and give them a first password to sign in with.

**Why I did it:** The Week 2 goal includes "invite one manager", and every later feature (escalations, tasks) needs people besides the owner.

**Tools/files I touched:**
- **The API** (the program on the server the app talks to): new addresses for roles and members.
- **The web app:** a "People" box on each business page and a new "Roles" page.
- **Better Auth** (the ready-made login library that keeps passwords safe) to create logins and replace passwords.
- **Playwright** (a robot that clicks through the app in a browser to check it works) for two new checks.

**How it helps the project:** People besides the owner can now get into the app, safely and with only the access he gives them. Escalations (Day 8) need someone to send them.

**Baby-version explanation:**

- **Imagine you're running a shop.** Today I built the staff office.
- **Inviting someone** is like the owner writing a new worker's name and phone number in the staff book and handing them a temporary key. The key works once. The first time they open the door, they must cut their own key and throw the temporary one away.
- **"Copy message"** writes the note for the owner ("here is the shop address, your phone, your temporary key") so he can paste it into Telegram or SMS himself.
- **Roles** are like job badges: "Manager", "Staff", "Accountant". Each badge says which doors it opens (view, add, edit, approve). The Roles page lets the owner change what a badge opens, or make a new badge, like "Storekeeper".
- **"Can see money"** is a separate envelope. A cashier can drop money into the box (record a sale) without being allowed to read the total in the safe.
- **Locations** are like saying "this worker only works at the Piassa shop".
- **Resetting a password** is like the owner changing the worker's lock and handing over a new temporary key. Anyone still inside with the old key is walked out. The owner can only do this for workers who work only for him. If someone also works for another owner, he can't change their lock, so no owner can lock someone out of another owner's shop.
- **Removing someone** takes their badge back, but their name stays in the history book.

## What's blocked / waiting on you

- Merging the Day 7 pull request.
- The new Amharic text (people, roles, the copy message) needs a native-speaker check.
- **Role "scope"** ("only tasks assigned to them" for Staff) is saved, but only takes effect when tasks are built on Day 9.

## What I plan to do next

- **Day 8:** escalations: raise one, the owner's inbox, and the API for decisions.
  - Roadmap: Week 2, third bullet.
  - PRD: ESC-1, ESC-2.
  - API: §6 "Escalation decision".

## Files changed today

- **Shared package:** `packages/shared/src/members.ts`, the shapes for roles, permissions, members, invites and resets. `index.ts` exports it.
- **API (`apps/api`):**
  - `src/routes/members.ts`:
    - the standard roles;
    - `/roles` (list, create, change);
    - members (list, invite, change, remove);
    - reset-password.
  - `src/routes/common.ts`: shared helpers moved out of `businesses.ts` (access check, versioned update, owner's account, OpenAPI pieces).
  - `src/routes/businesses.ts`: now uses `common.ts`.
  - `src/users.ts`: `generateTemporaryPassword()` and `resetToTemporaryPassword()`.
  - `src/app.ts`, `src/index.ts`: the worker connection is passed in, which turns on the member routes.
  - `src/openapi.ts`: "Members" and "Roles" groups.
  - `test/members.test.ts`: 12 tests.
  - `test/openapi.test.ts`: checks the new paths.
- **Web (`apps/web/src`):**
  - `features/businesses/MembersSection.tsx`: People list, invite form, the one-time password box with "Copy message", edit, reset and remove.
  - `features/roles/RolesPage.tsx`: permission switches per role, and adding a custom role.
  - `features/businesses/BusinessSettingsPage.tsx`, `app/App.tsx`, `app/AppLayout.tsx`: the People section, the `/roles` route and the owner's "Roles" menu link.
  - `lib/api.ts`: role and member calls.
  - `locales/en.json`, `locales/am.json`: the new labels.
- **Browser tests:**
  - `e2e/members.spec.ts`: the owner invites a SACCO officer, who signs in and changes the password; the owner changes a role.
  - `scripts/e2e-cleanup.sql`: also removes access of invited "E2E" people.
- **Project file:** `context/STATE.md`.

Checks run: migrations up, down and up again; typecheck; 94 unit and API tests; web build; 6 browser tests. All passed.
