# Day Summary — Day 8 (Week 2), Dec 16, 2026

## What I worked on today

Day 8 is about escalations: the things people send to the owner for a decision. Any member whose role allows it can now raise one from their phone: a loan to approve, a broken generator, a big debtor, or just information. It can carry an amount and a priority, and it gets a readable code like ES-001. All escalations across the owner's businesses appear in one inbox, urgent first. Each escalation has its own page with its full history. The server side of decisions is also done: approve, reject, comment and "make it a task", with the sender told about it (stored now, shown in Week 5). The one-tap decision buttons on the phone come on Day 9.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | Escalations API: list with filters and pages, raise, view, edit, withdraw | API Documentation §6; PRD ESC-1 | ✅ Done |
| 2 | Decision API: approve, reject, comment, convert to task (creates a task row) | API Documentation §6 "Escalation decision"; PRD ESC-2 | ✅ Done |
| 3 | Activity feed API, with every escalation step recorded | API Documentation §10; PRD ACT-1 | ✅ Done (escalations) |
| 4 | Notifications stored for owner, raiser and task assignee | PRD ESC-2 "the sender is notified" | 🟡 Stored; shown in Week 5 |
| 5 | Database rule: the raiser may edit or withdraw while open | Database Design "Row-level security" | ✅ Done |
| 6 | Web: inbox across businesses, raise form, escalation page with history, withdraw | PRD ESC-1, ACT-1 | ✅ Done |
| 7 | Tests: 10 API tests, OpenAPI check, 1 browser test | Roadmap Week 2 "Done when" | ✅ Done |
| 7a | A switched-off module blocks new work (escalations, and tasks made from them) | PRD BUS-2 "switch modules on or off" | ✅ Done |
| 8 | Decision buttons on the phone | PRD ESC-2 | ⏭ Day 9 (as planned) |
| 9 | Attachments on escalations | PRD ESC-1 | ⏸ Week 3 (documents) |

## Decisions made (with your input)

- **Priority** is normal, high or urgent, with "normal" as the default, chosen as simple and matching the dashboard's "urgent". Tasks will use the same three.
- **Notifications** are saved now and shown in Week 5, chosen so that nothing is lost and Week 5 only has to show and send them.
- **Comments and history** go in the activity feed, chosen so every step (raised, commented, approved) is kept with who and when. This is the start of ACT-1.
- **Day 8 scope:** the full API (decisions included) plus the raise, inbox and detail screens. The one-tap buttons come on Day 9, and attachments in Week 3.
- **Endpoint shapes and rules,** as approved:
  - approve, reject and convert need the "escalations: Approve" permission, which the owner always has;
  - comments are for deciders and the raiser;
  - deciding twice gets "already decided" (422);
  - the raiser can edit or withdraw while the escalation is open.

- **A switched-off module blocks new work** (decided after the PR was opened, then added to it). When a module is off for a business, nobody can raise, edit or decide in it, not even the owner until he switches it back on. The API answers "422 BUSINESS_RULE module_off". Existing records stay readable, like an archived business. The raise form only offers businesses with Escalations switched on. A business made before Day 6 (with no module rows) counts as switched on. Chosen so "off" really means off, while history is never lost.

My own choices, following the docs:
- **The raiser's own edits:** the approved rule lets the raiser edit their own open escalation, but the security rules from Day 4 would have blocked staff from doing that. I added a small database change that allows it only while the escalation is open and undecided, so a raiser can never approve their own request.
- **History order:** activity entries record the exact clock time, so several steps saved together keep their order.
- **Hidden amounts:** someone without money visibility can still type an amount when raising (for example, "approve a 250,000 ETB loan"), but can't read amounts back.

## Design doc changes

None. The work follows API Documentation §6 and §10 as written. The new database rule fits the Database Design's security section: it allows the raiser's edits without opening anything else.

## What each thing does, explained simply

**What I did:** Staff can now send a "please decide" note to the owner from their phone, and the owner sees all of them in one list, most urgent first.

**Why I did it:** The Week 2 goal ends with "approve an escalation from his phone". Today builds everything except the approve buttons themselves.

**Tools/files I touched:**
- **The database:** one new rule, so that only the sender can change their note while it waits.
- **The API** (the program on the server the app talks to): new addresses to send, list, open, change, withdraw and decide escalations, and to read the history.
- **The web app:** an "Escalations" menu item, a send form, the inbox and a page for each escalation.
- **Playwright** (a robot that clicks through the app to check it works) for one new check.

**How it helps the project:** This is the heart of the app for the owner. Decisions that used to arrive as phone calls now arrive in one organised list, each with an amount, a priority and a full history.

**Baby-version explanation:**

- **Imagine an office with an in-tray on the owner's desk.** An *escalation* is a note a worker drops in the tray: "Please approve a 250,000 birr loan", "The generator broke", "Shop X owes us a lot". Each note gets a number stamped on it (ES-001, ES-002…) so everyone can talk about "note 31".
- **Priority** is the colour of the note: red for urgent goes on top, yellow for high, white for normal.
- **The inbox** is the in-tray itself, but it collects notes from all three businesses into one tray.
- **The history** is the back of the note, where everyone writes in turn: "Abebe sent it, 9:00", "Owner commented: check the guarantors", "Owner approved, 11:30". Nothing written there is ever erased.
- **Approve, reject, comment or make it a task** are the stamps the owner can put on the note. "Make it a task" is like turning the note into a job card for someone. The stamps are ready on the server; tomorrow I put the stamp buttons on his phone screen.
- **Notifications** are like a pigeonhole for each worker. When the owner stamps a note, a slip goes into the sender's pigeonhole. Right now the slips pile up neatly; in Week 5 we add the little bell (and Telegram) that tells them a slip is waiting.
- **Switching a module off** is like locking a drawer: nobody can put new notes in it, but the old notes inside can still be read through the glass.
- **The raiser's edit rule** is like saying a worker may fix a spelling mistake on their own note while it's still in the tray, but may never stamp it "approved" themselves.

## What's blocked / waiting on you

- Merging the Day 8 pull request.
- The new Amharic text (escalation types, statuses and history words) needs a native-speaker check.

## What I plan to do next

- **Day 9:** the one-tap decision buttons on the phone (approve, reject, comment, make a task), then tasks: create, assign, due dates, complete.
  - Roadmap: Week 2, third and fourth bullets.
  - PRD: ESC-2, TSK-1.
  - API: §6 "Escalation decision" and "Tasks".

## Files changed today

- **Database:** `db/migrations/20261216000000_escalation_raiser_update.sql`, which lets the raiser edit or withdraw their own open escalation.
- **Shared package:** `packages/shared/src/escalations.ts`, with the types, statuses, priorities, request and response shapes, and the activity shape. `index.ts` exports it.
- **API (`apps/api`):**
  - `src/routes/escalations.ts`:
    - escalation list, raise, view, edit and withdraw;
    - decisions;
    - the activity feed.
  - `src/activity.ts`: `recordActivity()` and `notify()`.
  - `src/routes/common.ts`: `page()` for lists; `requireModule()` (switched-off module → 422 `module_off`).
  - `src/app.ts`, `src/openapi.ts`: wiring, and the "Escalations" and "Activity" groups.
  - `test/escalations.test.ts`: 10 tests, including the switched-off module. `test/openapi.test.ts`: checks the new paths.
- **Web (`apps/web/src`):**
  - `features/escalations/InboxPage.tsx`, `RaiseEscalationPage.tsx`, `EscalationPage.tsx`, `common.tsx`: the inbox, the send form, the escalation page with its history, and badges and money formatting.
  - `app/App.tsx`, `app/AppLayout.tsx`: the routes and the "Escalations" menu item.
  - `lib/api.ts`: the escalation and activity calls.
  - `locales/en.json`, `locales/am.json`: the new labels.
- **Browser tests:**
  - `e2e/escalations.spec.ts`: an urgent escalation goes to the top of the inbox and shows its history.
  - `scripts/e2e-cleanup.sql`: also withdraws "E2E" escalations.
- **Project file:** `context/STATE.md`.

Checks run: migrations up, down and up again (10 applied); typecheck; 104 unit and API tests; web build; 7 browser tests. All passed.
