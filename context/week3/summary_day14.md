## Day Summary — Day 14 (Week 3): Quick log and convert

- What I worked on today
  - Today's focus was the quick log: a place to jot down anything that doesn't fit a form yet, such as "paid 1,200 for diesel" or "shop in Tabor wants 20 crates on credit". A quick log has text and can also have an amount, a person (contact) and photos. Later, anyone allowed can turn it into a proper task, money entry or escalation. The usual form opens already filled in, and on saving the new record is created, the photos move to it and the two are linked, all in one step. Quick log is now the first tile in the Add sheet. A Quick log page lists what is still waiting, and Today shows "N quick logs waiting to be sorted".

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | Write a quick log: text, optional amount, contact, photos | PRD principle 9; Roadmap Week 3 "Quick log"; API §6 "Quick log" (updated); Database Design `note`, "Quick log" (updated) | ✅ Done |
| 2 | Amount shown only with money visibility, or to its author | PRD USR-2; Database Design `note_v` | ✅ Done |
| 3 | List of quick logs still waiting (`GET /quick-logs?unconverted=true`), with "All" | API §6 "Quick log" | ✅ Done |
| 4 | Edit or archive until converted (author or notes.edit) | API §6 "Quick log" (updated) | ✅ Done |
| 5 | Convert to task, money entry or escalation (photos move, records linked) | Roadmap Week 3 "convert to task, money entry or escalation"; API §6 `…/convert` | ✅ Done (units come in Week 4) |
| 6 | General space quick logs (owner only, no photos) | API "Business scope" (`general`) | ✅ Done |
| 7 | Add sheet tile, Quick log page, Today line | Architecture "Quick Add button"; design/ui-redesign.md Add sheet | ✅ Done |

## Decisions made (with your input)

- **Photos:** a photo is saved as a file on the quick log. When the quick log is converted, the file moves to the new record, so a diesel receipt ends up on the money entry. Chosen because the receipt belongs with the money.
- **General space:** General quick logs take text and amount only. The photo button appears only when a business is picked, because a file must belong to a business in today's database. This is the same rule as General contacts, and it needs no database change.
- **Who writes, and who sees amounts:** writing needs notes.create (Staff and Manager have it; General is yours). Everyone in the business sees the text. Only people with "can see money" see amounts, except that the author always sees their own.
- **Converting:** pick Task, Money entry or Escalation. The usual form opens filled from the quick log: the first line becomes the title, and the text, amount and contact carry over. You fix it and save, and the server creates the record and marks the quick log converted in one step. If anything fails, nothing changes. The new record's own rules apply: Staff who can't raise escalations can't convert into one, and money still gets the duplicate check.
- **Screens:** Quick log is the first tile in the Add sheet. A Quick log page (under More and in the sidebar) has "Waiting" and "All". Today shows a small "N quick logs waiting" line.
- **Fix or throw away:** its author, or anyone with notes.edit (managers, you), may edit or archive it. Once converted it is read-only.
- **General conversions:** a General quick log becomes a General task, or you pick a business on the convert form to make a money entry or escalation there.

### Design doc changes

- **Docs/Owners_Business_Helper_API_Documentation.md, §6 "Quick log"**, now reads: "`POST /businesses/{businessId}/quick-logs` with `{ id?, text, amount?, currency?, contactId? }` saves anything that does not fit a form yet (`businessId` may be `general`); photos are then attached with the normal upload flow using `recordType: "quick_log"` (business quick logs only). `PATCH /businesses/{businessId}/quick-logs/{id}` edits or archives one until it is converted (its author or `notes.edit`). `POST /businesses/{businessId}/quick-logs/{id}/convert` with `{ recordType, businessId?, data }` turns it into a proper record (task, money entry, unit, escalation, ...): `data` is the body the record's own create endpoint takes, `businessId` picks the business when converting a General quick log into anything but a task, its files move to the new record, and the two are linked. `GET /quick-logs?unconverted=true` lists what is still waiting; amounts are shown only to people who can see money, and to the author." Reason: photos use the Day 12 upload flow instead of `documentIds`, plus your answers on editing, General and amounts.
- **Docs/Owners_Business_Helper_Database_Design.md, "Quick log" bullet**, now reads: "- **Quick log**: unstructured entries are `note` rows with `is_quick_log = true`, an optional amount and photo (`document` with `record_type = 'quick_log'`; business quick logs only, since a document needs a business; moved to the new record on convert), and `converted_record_type` / `converted_record_id` once turned into a proper record". Reason: where photos live, and what happens to them.

## What each thing does, explained simply

- **What I did:** I built a scribble pad. Anyone can quickly write what happened, with an amount and a photo, and someone can later file it properly.
- **Why I did it:** the businesses are busy and messy. Staff often don't know which form fits, or don't have time, so things get lost in Telegram chats. The PRD says the app should never force a form when the owner just wants to note something.
- **Tools/files I touched:** the database (the app's filing cabinet), the API (the back office that answers the screens) and the web screens. No new tools were added.
- **How it helps the project:** nothing gets lost while waiting to be filed. Receipts stay attached, and the Today page reminds you what is still unsorted.
- **Baby-version explanation:**
  - Imagine a shop with a **notepad by the till**. Anyone can scribble "paid 1,200 for diesel" and staple the receipt to the page. That's a quick log.
  - **The Quick log page** is a tray of loose notes still waiting to be filed. "Waiting" shows the unfiled ones; "All" also shows the ones already filed.
  - **Converting** is the manager picking up a note and copying it neatly into the right book: the cash book, the to-do list or the "problems for the boss" folder. The copy starts already written from the note, so they only fix what's wrong. The stapled receipt is unstapled and moved to the cash book page. On the note we write "filed in the cash book, page 12", so you can always follow it there.
  - **All in one step** means the manager either finishes the whole job (copy, move the receipt, write "filed") or does none of it. You never end up with a half-filed note.
  - **Who sees amounts:** Abebe can read everyone's notes, but he sees amounts only on notes he wrote himself, unless he has money visibility. That's the same rule as the cash book from Day 11.
  - **The book's own rules still apply:** if Abebe isn't allowed to write in the "problems for the boss" folder, he can't file a note there either. And copying into the cash book still asks "this looks like an entry you already have, save anyway?".
  - **The General space** is your own pocket notepad. Only you see it. Its notes can't hold photos, because every photo has to sit in some business's drawer.
  - **The Today line** is a sticky note on the fridge: "3 notes waiting to be filed".

## What's blocked / waiting on you

- **Merging the Day 14 PR** (I don't merge). After merging, run the dbmate migration with `.env.staging`, then "Manual Deploy" on Render. No new settings are needed.
- **Amharic review:** I used "ፈጣን ማስታወሻ" for quick log and "ቀይር ወደ…" for "Turn into…". Please check them, together with the earlier words.

## What I plan to do next

- mapped to Roadmap: Week 3, Day 15. Notes and decisions on any record, then the Week 3 "Done when" check (record a day's money for each business with a receipt photo in under 30 seconds) and the weekly summary.
- mapped to PRD: notes and decisions (`note` with `is_decision`); API §6 "Notes".

## Files changed today

- Docs/Owners_Business_Helper_API_Documentation.md and Docs/Owners_Business_Helper_Database_Design.md: the two approved edits above.
- db/migrations/20261222000000_quick_log.sql:
  - `note_v` shows the amount to its author too;
  - an index for each business's quick logs;
  - `document_record_visible()` and the document insert rule accept `quick_log` (notes.create; no new files once converted);
  - `private.move_quick_log_files()` moves a converted quick log's files to the new record.
- packages/shared/src/quick-logs.ts (new): quick log shape; create, update, list and convert requests; convert answer; `QUICK_LOG_TARGETS`. documents.ts: `quick_log` takes files. index.ts: export.
- apps/api/src/routes/quick-logs.ts (new): list, write, one, change or archive, convert.
- apps/api/src/routes/tasks.ts, money.ts, escalations.ts: the create steps moved into `createTaskIn()`, `createMoneyEntryIn()` and `raiseEscalationIn()`, so convert follows exactly the same rules. The behaviour of the normal create routes is unchanged.
- apps/api/src/routes/documents.ts: quick logs take files under the Notes module. app.ts: wiring.
- apps/api/test/quick-logs.test.ts (new): 11 tests:
  - amounts by person;
  - rights to write;
  - list filters;
  - edit rights, version conflict and the hidden amount;
  - archive;
  - photo and convert to money (file moved, link, repeat, refusals);
  - duplicate money check;
  - the new record's rights with rollback;
  - task, with the business locked;
  - General;
  - module off.
- apps/web/src/features/quick-log/ (new):
  - `common.tsx`;
  - `QuickLogFields.tsx`;
  - `NewQuickLogPage.tsx`;
  - `QuickLogsPage.tsx`;
  - `QuickLogPage.tsx`;
  - `ConvertQuickLogPage.tsx`.
- apps/web/src/features/escalations/EscalationFields.tsx (new, shared by "Raise" and convert). RaiseEscalationPage.tsx now uses it.
- apps/web/src/components/shell/AddSheet.tsx (Quick log tile), app/App.tsx (routes), app/AppLayout.tsx and features/more/MorePage.tsx (links), features/dashboard/TodayPage.tsx (waiting line), features/documents/common.ts, lib/api.ts.
- apps/web/src/locales/en.json, am.json: `quickLog.*`, `add.quickLog`, a new Add hint (same keys in both).
- e2e/quick-log.spec.ts (2 tests); scripts/e2e-cleanup.sql archives `E2E` quick logs.

Checks:
- `pnpm db:check`: 16 migrations apply, undo and reapply.
- Type checks clean.
- 19 shared + 166 API tests (11 new).
- 18/18 browser tests.
- Web build: 206 kB gzipped.
