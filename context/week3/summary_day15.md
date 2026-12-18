## Day Summary — Day 15 (Week 3): Notes and decisions, and the Week 3 check

- What I worked on today
  - Today's focus was notes and decisions. Anyone allowed can now write a note on a money entry, a task, an escalation or a contact. A note can also be marked as a decision ("what was agreed, with whom, and when"). A new Decisions page (under More and in the sidebar) is the decision log for each business and for your private General space, and you can filter it by contact. A note follows its record: people who can't open a money entry can't read the notes on it either. I also checked the Week 3 "Done when" with a timed browser test. For each of the three businesses, recording money with a receipt photo took about one second of the 30-second budget.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | Notes on money entries, tasks, escalations and contacts | Roadmap Week 3 "Notes and decisions on any record"; API §6 "Notes"; Database Design `note` | ✅ Done |
| 2 | Decisions: what was agreed, with whom, when | PRD NOT-1 | ✅ Done |
| 3 | A note follows its record (who sees it) | API §13 notes paragraph (added today) | ✅ Done |
| 4 | Change or archive: author or notes.edit | API §13 notes paragraph | ✅ Done |
| 5 | Decision log page, per business and General, contact filter | PRD NOT-1 "linked to a business or contact"; API "Business scope" (`general` for notes) | ✅ Done |
| 6 | Notes show in each record's history | PRD ACT-1 | ✅ Done |
| 7 | Week 3 "Done when" check | Roadmap Week 3 | ✅ Done (automated; please also try it by hand on your phone) |

## Decisions made (with your input)

- **Who sees a note:** it **follows its record**, like files on Day 12. A note on a money entry or task is visible only to people who can see that record. Notes on the business itself are visible to its members, and General notes only to you. Chosen because otherwise a note on a money entry would leak money details to staff.
- **Screens:** a "Notes" section (write a note, or tick "This is a decision") on money entry, escalation, task and contact pages. A **Decisions page** under More lists the decision log, lets you filter by contact, and lets you record a business-level decision. On a contact's page you see notes written on them and decisions made with them.
- **Who changes notes:** the author, or anyone with notes.edit (managers, you). It's the same rule as quick logs. Changes show in the record's history.
- **Escalation decisions are kept separate:** approving or rejecting an escalation doesn't add a decision note automatically. You can still add one by hand on the escalation.
- **Smaller choices, following existing patterns:**
  - a decision with no date gets today's date (Addis Ababa time), and un-ticking "decision" clears the date;
  - "with whom" may be a contact of the business or one of your General contacts;
  - quick logs are notes in the database, but they stay out of the notes lists.

### Design doc changes

- **Docs/Owners_Business_Helper_API_Documentation.md, §13 "Permissions summary"**, new paragraph after "Attachments: …": "Notes and decisions follow their record the same way: a note on a money entry, task, escalation or contact is visible only to users who can see that record, and notes on the business itself (or in the General space) to its members (the owner). Writing one needs the notes create right; its author, or a user with the notes edit right, may change or archive it. Quick logs are notes too but are listed separately (see §6 "Quick log"); the `/notes` list leaves them out." Reason: your answer on who sees notes and who changes them.

## What each thing does, explained simply

- **What I did:** I added sticky notes to every record, and a book of decisions for each business.
- **Why I did it:** agreements made by phone or in person ("Tesfaye carries crates for 900 a trip from January") are easily forgotten or argued about later. The PRD asks for a decision log that says what was agreed, with whom and when.
- **Tools/files I touched:** the database (the app's filing cabinet), the API (the back office that answers the screens) and the web screens. No new tools were added.
- **How it helps the project:** every record can now carry the "why" next to the "what", and you have one place to look up what was agreed with a supplier or driver.
- **Baby-version explanation:**
  - Imagine every folder in the office (a receipt, a job card, a "please decide" note, a supplier's card) now has a **pad of sticky notes** on its cover. Anyone allowed can stick a note on it: "paid late because the bank was closed".
  - **A sticky note stays with its folder.** If Abebe isn't allowed to open the cash folder, he can't read the sticky notes on it either. That's the same rule as the receipts we stapled on Day 12.
  - **A decision** is a special sticky note with a stamp: "AGREED, 18 Dec, with Tesfaye". All the stamped notes are also copied into the **Decision book** on the owner's shelf. He can open the book at one business, or look up "everything agreed with Tesfaye".
  - **Fixing a note:** the person who wrote it can fix or remove it, and so can a manager. Each change is written in the folder's diary (history).
  - **The Week 3 test:** we timed someone recording a day's sales with a receipt photo in each of the three shops. A robot did it in about a second each, well inside the 30 seconds we promised. A real person will be slower, so please try it on your phone once staging is updated.

## What's blocked / waiting on you

- **Merging the Day 15 PR** (I don't merge). After merging, run the dbmate migration with `.env.staging` (this brings in the Day 14 and Day 15 migrations if Day 14's wasn't applied yet), then "Manual Deploy" on Render.
- **Week 3 "Done when" by hand:** on your phone, on staging, record a day's money with a receipt photo for each business and see that it takes under 30 seconds.
- **Amharic review:** "ማስታወሻዎች" (notes), "ውሳኔዎች" (decisions) and "ውሳኔ መዝግብ" (record a decision).

## What I plan to do next

- mapped to Roadmap: Week 4 (days 16–20). EV pipelines, units and simultaneous entries: configurable pipelines and stages, purchase orders, stage events, conflict rules, outside-party access for the clearing agent, units, and the activity feed on every record. I'll propose how to split the week into days first.
- mapped to PRD: PIP-1, UNT-1, CNF-1…4, ACT-1.

## Files changed today

- Docs/Owners_Business_Helper_API_Documentation.md: the approved §13 paragraph.
- db/migrations/20261223000000_notes.sql:
  - `private.note_record_visible()` (uses each record's own rules);
  - new note read, write and change rules;
  - indexes for the decision log and contact lookups.
- packages/shared/src/notes.ts (new): note shape; create, update and list requests; `NOTE_RECORD_TYPES`. index.ts: export.
- apps/api/src/routes/notes.ts (new): list (record, decision, contact filters), write, one, change, archive; the General space; activity on the record's feed. app.ts: wiring. openapi.ts: "Quick log" and "Notes" sections (the Quick log one was missing from Day 14).
- apps/api/test/notes.test.ts (new): 10 tests:
  - a decision with a contact and today's date;
  - viewers cannot write;
  - a note on a money entry and a note on a task follow their record;
  - the record must exist;
  - edit rights, version conflict and decision dates;
  - archive;
  - the contact filter;
  - quick logs left out;
  - General;
  - module off.
- apps/web/src/features/notes/ (new):
  - `common.tsx`;
  - `NotesSection.tsx` (`NoteForm`, `NoteItem`, `NotesSection`);
  - `DecisionsPage.tsx`.
- apps/web/src/features/money/MoneyEntryPage.tsx, tasks/TaskPage.tsx, escalations/EscalationPage.tsx, contacts/ContactPage.tsx: a Notes section.
- apps/web/src/app/App.tsx (route `/decisions`), app/AppLayout.tsx and features/more/MorePage.tsx (links), lib/api.ts (note calls).
- apps/web/src/locales/en.json, am.json: `notes.*`, and the four new history words (same keys in both).
- e2e/notes.spec.ts (2 tests), e2e/week3-done.spec.ts (3 timed tests, one per business); scripts/e2e-cleanup.sql archives `E2E` notes.
- context/week3/summary_day15.md, summary_weekthree.md, context/STATE.md.

Checks:
- `pnpm db:check`: 17 migrations apply, undo and reapply.
- Type checks clean.
- 19 shared + 176 API tests (10 new).
- 23/23 browser tests.
- Web build: 208 kB gzipped.
