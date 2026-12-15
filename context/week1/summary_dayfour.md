# Day Summary — Day 4 (Week 1), Dec 15, 2026

## What I worked on today

Day 4 added row-level security, the database's own guard on every table. The guard now decides, row by row, who may see and change what:
- the owner sees everything;
- staff see only the businesses they belong to;
- the clearing agent sees only the shipments he was granted;
- people without money access never see money.

It is the "second line of defence" from the Architecture doc: even if the API had a bug, the database would still refuse. We also found that Day 3 had not reached `main` and opened a pull request to fix that.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | Found Day 3 missing from `main` (PR #5 merged into the already-merged Day 2 branch); opened PR #6 to bring it in | Git workflow (CLAUDE.md) | ✅ Done (waiting for your merge) |
| 2 | Ten helper functions: `is_account_owner`, `is_business_owner`, `is_member`, `has_membership`, `is_account_member`, `has_grant`, `can`, `can_see_money`, `shares_business_with`, `membership_business` | Database Design "Row-level security"; Roadmap Week 1 "helper functions" | ✅ Done |
| 3 | Policies on all 23 tables for the API role, plus an allow-all policy for the worker | Database Design "Row-level security", "No hard deletes"; API §13 | ✅ Done |
| 4 | Money hiding: money entries need money access; `escalation_v`, `note_v`, `unit_v` blank out amounts | Database Design "Money visibility"; PRD USR-2; API §13 "money" | ✅ Done |
| 5 | Outside parties limited to granted records | API §13 "Outside parties"; Database Design `access_grant` | ✅ Done |
| 6 | 14 security tests acting as owner, manager, clearing agent, stranger and nobody (35 tests in total) | CLAUDE.md "no skipping tests" | ✅ Done |
| 7 | API test files run one after another (shared local database) | Testing reliability | ✅ Done |

## Decisions made (with your input)

- **Day 4 branches from Day 3 but targets `main`,** so a merge order like Day 3's can't strand work again.

Decisions I made while turning the docs into rules. Please check them:
- **Who counts as an outside party:** a membership with a `contact_id` (for example the clearing agent). Outside parties see only records in their grants. Full members see their whole business.
- **The owner holds every permission automatically.** `private.can()` says yes for the account owner, without needing permission rows. This matches "the Owner role carries every permission" and can't break if a permission row is missing.
- **Reading follows membership; adding and changing follows the role.** Any full member can read a business's records, as the Database Design RLS rule says. Adding or changing needs the matching role permission, such as escalations/create.
- **The "own" and "assigned" scopes, and the action list on a grant, are checked by the API, not the database.** The database's job is the business and record boundary.
- **Money entries are hidden completely without money access**, following API §13 ("money: view: users with canSeeMoney"). On escalations, notes and units, only the amount columns are blanked, through views named `escalation_v`, `note_v` and `unit_v`.
- **Settings are owner-only:** business, location, membership, role, role permissions, grants, lists, templates and pipeline definitions. This matches API §13 "settings: Owner".
- **The owner's General space is visible to the owner only.** A General task is also visible to the person it's assigned to.
- **The worker gets an allow-all rule on each table** instead of the special "bypass" privilege. The effect is the same, and it doesn't need superuser rights, which Render may not give.
- **If the API forgets to say who the user is, nobody sees anything.** That's the safe failure.
- **New profiles are not created through the API role.** Inviting a user is an admin operation, as the Architecture doc says.

## Design doc changes

- None.

## What each thing does, explained simply

**What I did:** I put a guard on every shelf of the filing cabinet who checks each person's badge before handing over any file.

**Why I did it:** So the clearing agent can never read the owner's money, and a manager in one business can never see another business. That holds even if there's a mistake in the app's own code.

**Tools/files I touched:**
- **Row-level security** (a guard who checks, row by row, whether you may see a record).
- **Policy** (one written rule the guard follows, such as "managers see only their own business").
- **Helper function** (a small reusable question the guard can ask, such as "is this person a member here?").
- **View** (a window onto a table that can blank out some columns, like a photocopy with the prices blacked out).

**How it helps the project:**
- **Each business is a separate room.** A manager of the EV business who asks for "all escalations" only gets the EV ones. The soft-drinks ones simply don't exist for him, like hotel key cards that open only your own floor.
- **The clearing agent gets a pass for one shipment.** He can see shipment SH-001 and record "arrived at Modjo" on it. He can't see SH-002, the escalations or the tasks. It's like a delivery driver who may enter the loading bay but not the office.
- **Money is behind a second lock.** Someone without money access sees an escalation's title but an empty amount, and sees no money entries at all. When the owner turns money access on for them, the amounts appear. It's like a payslip envelope only certain people may open.
- **Permissions by job title.** A manager can add escalations only if his job title allows it. Remove that right, and the database refuses the new escalation.
- **Nothing is thrown away.** Even the owner can't delete an escalation through the app. Only permission rows can be removed, as you approved on Day 2.
- **The back office.** The worker, which sends reminders for all businesses, can see everything it needs.

**Baby-version explanation:** Imagine you're building a house. Today I put locks on every room and gave each person keys only to their own rooms. The owner has a master key. The visiting plumber gets a key to just the bathroom. And the safe has a second lock that only some people can open.

## What's blocked / waiting on you

- **Merge pull request #6 (Day 3 into `main`) first, then the Day 4 pull request.** The Day 4 pull request will show Day 3's changes too until #6 is merged; after that it shows only Day 4.
- **Check the decisions above,** especially money entries being fully hidden, and the owner-only settings.

## What I plan to do next

Day 5, mapped to Roadmap Week 1 "Login (phone + password, Better Auth), `/me`, app layout, business switcher":
- Better Auth tables in the `auth` schema, with UUID ids and the `profile.id` link;
- phone + password login and the forced password change;
- the API using the `app_api` role and setting the current user on every request;
- `GET /me`, the app layout and the business switcher.

This also covers the Week 1 open item: testing Better Auth's admin API for creating a phone + temporary-password user.

Mapped to PRD: Security requirement (login, server-side permissions), USR-1, USR-2.

## Files changed today

- `db/migrations/20261215060000_create_rls_helpers_and_policies.sql`: helper functions, policies on all tables, worker policies, money views.
- `apps/api/test/db/rls.test.ts`: 14 security tests.
- `apps/api/vitest.config.ts`, `apps/api/tsconfig.json`: run API test files one at a time.
- `context/week1/summary_dayfour.md`, `context/STATE.md`: this summary and the project state.
