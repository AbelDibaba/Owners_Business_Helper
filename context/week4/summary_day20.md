## Day Summary — Day 20 (Week 4): the clearing agent's own access to one shipment, history on every record, Week 4 check

- What I worked on today
  - Today the clearing agent got a way in. On a shipment's page the owner now sees an **Outside access** card. You pick the agent from your contacts (they need a phone number) and press **Give access**. If the agent has no login yet, the app makes one and shows a **temporary password once**, for you to hand over. When the agent signs in, they choose their own password and land on **"Shipments shared with you"**. That list holds only the shipments you gave them, nothing else: no money, no contacts, no notes, no prices, no other records. On a shipment they can **record stages**, correct or cancel their own entries, and **add files** (for example a customs paper). Whatever they record is marked "**Agent name, directly**" in the history, and you get a notice "Kidus Clearing recorded At Modjo on SH-012". It is stored today and shown on screen in Week 5. When staff record a stage you also get a notice; your own entries never notify you. **Remove access** closes the door again: the agent no longer sees the shipment, and everything they entered stays. History now also says *how* news came in: "told by Kidus Clearing by phone" or "Kidus Clearing, directly". **Money entries and contacts** gained their own history, so every record page now has one. Week 4's check passes: 32 of 32 browser tests, including a new one where the agent records a stage from their own phone.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | Give access to one shipment from its page (owner only) | Roadmap Week 4 "Outside-party access"; PRD roles table (clearing agent), §13 outside parties; API §7 access (added today) | ✅ Done |
| 2 | New built-in role "Outside party" (no module rights) and a login with a temporary password | PRD USR-1, USR-2; API §5 | ✅ Done |
| 3 | What the agent may do: view, record stages, add files (grant actions checked one by one) | API §5 grants row (updated today); §13 | ✅ Done |
| 4 | The agent's home: "Shipments shared with you"; menus cut down to Today + More | PRD "Owner first" (others see only what they need) | ✅ Done |
| 5 | Remove access (kept in history) | API §7 access DELETE (added today) | ✅ Done |
| 6 | Source shown in history: by phone / directly | PRD ACT-1; API activity row (updated today) | ✅ Done |
| 7 | History on money entries and contacts (now on every record) | PRD ACT-1; Roadmap Week 4 "Activity feed on every record" | ✅ Done |
| 8 | Notices to the owner when someone else records a stage (stored) | PRD ACT-3, EV step 3 | ✅ Stored; shown in Week 5 |
| 9 | Week 4 check + weekly summary | Roadmap Week 4 "Done when" | ✅ Done |

## Decisions made (with your input)

- **Give access:** from the shipment page. The owner picks the agent's contact (a phone is needed). A new login gets a temporary password shown once. Behind the scenes this is an outside-party membership (new built-in "Outside party" role with no rights) plus a grant on that one shipment. Chosen because the owner is already on the shipment when the agent calls.
- **What the agent can do:** view, record stages, add files. They may also confirm others' entries and correct or cancel their own (the Day 18 rule). No notes, no prices, no other records.
- **When access ends:** when the owner removes it (no automatic end date).
- **Activity feed:** all four extras picked: show the source (by phone / directly), history on money entries, history on contacts, and stored owner notices (ACT-3).
- **Smaller choices, following existing patterns:**
  - a person who is already a full member of the business (or the owner) can't be made an outside party there → 409 `ALREADY_MEMBER`;
  - a contact without an Ethiopian mobile number → 400 with "This contact needs an Ethiopian mobile number first";
  - giving access twice returns the same access (no new password);
  - access to a second shipment reuses the same login;
  - an agent whose access was removed and is given access again keeps their own password;
  - outside parties read no notes on shipments or orders (the database rule was tightened);
  - the agent can't see the contact names behind "told by" (contacts stay private), so their history shows only names they can read.

### Design doc changes

All four approved by you today ("approve all four"), all in **Docs/Owners_Business_Helper_API_Documentation.md**:

- **`/me` row**: "| GET | `/me` | Current user's profile, memberships (business, role, permissions, `canSeeMoney`, `contactId` when the person is an outside party there) and settings |". Reason: the app needs to know who is an outside party to show the right home screen.
- **§5 grants row**: "| GET, POST | `/businesses/{businessId}/members/{membershipId}/grants` | Record-level access for outside parties: `{ recordType: "pipeline_record", recordId, actions: ["view","record_stage","add_files"] }` |". Reason: your choice that the agent may add files.
- **§7, two new rows after change-pipeline**:
  - "| GET, POST | `/businesses/{businessId}/records/{recordId}/access` | Outside parties who can reach this record, and giving access (owner only): `{ contactId }` invites the contact's phone as an outside party when needed (built-in "Outside party" role with no module rights; a new login's `temporaryPassword` is returned once) and grants `["view","record_stage","add_files"]` on this record |"
  - "| DELETE | `/businesses/{businessId}/records/{recordId}/access/{grantId}` | Remove that access (owner only; kept in history) |"
  - Reason: your choice to give access from the shipment page.
- **Activity row**: "| GET | `/businesses/{businessId}/activity` | Activity feed; filters `recordType`, `recordId`, `actorType=outside`, `from`. Each item has `source`: `type` (owner, staff, outside_by_phone, outside_direct) and `contact` (the outside party, if any) |". Reason: your choice to show the source.

## What each thing does, explained simply

- **What I did:** The clearing agent can now open the one shipment they work on and write its progress themselves, and every page shows who did what and how.
- **Why I did it:** Until today the agent phoned and someone else typed the news in. Now the agent can type it straight in, and the owner still controls the door.
- **Tools/files I touched:**
  - a migration (a saved set of instructions that tells the database how its tables should look);
  - the API (the part of the app on the server that answers the phone app's questions);
  - the screens, the Amharic and English text, and the tests.
- **How it helps the project:** It finishes Week 4. It also sets up Week 5's promise: "the owner gets a Telegram message when the clearing agent records a stage".
- **Baby-version explanation:**
  - Imagine your warehouse has a **logbook** for each shipment. Until today only your staff could write in it. When the clearing agent called, someone wrote "Kidus says it's at Modjo".
  - Today you can give the agent a **key to one room only**. The **grant** (a note saying "this person may open this one door") lists exactly what they may do: look, write the next stage, and pin papers to the wall. They can't open the cash box (prices), read the staff's sticky notes or walk into any other room.
  - The first time, the app cuts them a **temporary key** (the temporary password). You hand it over in person, and they swap it for their own the first time they use it.
  - Every line in the logbook now says **how** the news came in: "told by Kidus by phone" or "Kidus, directly". It's like a signature next to each line.
  - **Remove access** takes the key back. Whatever the agent wrote stays in the logbook.
  - When anyone other than you writes in the logbook, a **note lands in your pigeonhole** (the stored notice). Next week we add the bell that rings (in-app and Telegram).
  - Money entries and contacts got their own small **diary** too, so every folder in the office now has one.

## What's blocked / waiting on you

- Nothing blocked. Please review the new Amharic text (`access.*`, `activity.source.*`).
- After merging: run today's migration on staging, then "Manual Deploy" on Render (steps below).

## What I plan to do next

- mapped to Roadmap: Week 5, Day 21 (Owner dashboard, notifications, languages): start with the Today screen and showing the stored notifications.
- mapped to PRD: dashboard (Today), ACT-3 notifications, NOT-* (Telegram later in the week).
- Staging after merge: `pnpm exec dbmate --env-file .env.staging --migrations-dir db/migrations --no-dump-schema up`, then Manual Deploy.

## Checks run today

- Migrations: all 21 apply, undo and reapply (`20261227000000_outside_access.sql` is new).
- Typecheck clean (all packages).
- 19 shared tests and 221 API tests pass (9 new in `apps/api/test/access.test.ts`; two older tests updated for the new role and `contactId`).
- Browser tests: 32/32 pass (new: `e2e/week4-agent.spec.ts`).
- Locale keys match between English and Amharic. Web build: 236 kB gzipped (was 234 kB).

## Files changed today

- `db/migrations/20261227000000_outside_access.sql`:
  - `private.grant_allows()` (checks one action of a grant);
  - one active grant per person and record;
  - notes on shipments and orders hidden from outside parties.
- `packages/shared/src/access.ts` (new); `me.ts` (`contactId`), `escalations.ts` (activity `source`, `actorType`), `index.ts`.
- `apps/api/src/routes/access.ts` (new): list, give, remove.
- `apps/api/src/activity.ts`: an outside party's own entries are marked "directly".
- `apps/api/src/routes/shipments.ts`: grant actions checked; owner notices.
- `apps/api/src/routes/documents.ts`: `add_files` checked.
- `apps/api/src/routes/escalations.ts`: activity `source` and the outside filter.
- `apps/api/src/routes/members.ts`: the "Outside party" role.
- `apps/api/src/me.ts`, `app.ts`: wiring.
- `apps/api/test/access.test.ts` (new); `members.test.ts`, `auth.test.ts` updated.
- `apps/web/src/features/shipments/AccessSection.tsx`, `SharedShipments.tsx` (new).
- Changes to `ShipmentPage.tsx`, `TodayPage.tsx`, `AppLayout.tsx`, `MorePage.tsx`, `components/History.tsx` (`RecordHistory`, source line), `MoneyEntryPage.tsx`, `ContactPage.tsx`, `businesses/common.ts`, `documents/common.ts`, `lib/api.ts`, `en.json`/`am.json`.
- `e2e/week4-agent.spec.ts` (new).
- Docs: the four approved edits above; `context/week4/summary_weekfour.md` (new); `context/STATE.md` rewritten.
