## Day Summary — Day 11 (Week 3): Money log

- What I worked on today
  - Today's focus was the money log. Anyone with the right role can now record money coming in or going out of a business: the amount, how it was paid (cash, bank, telebirr, CBE Birr), a category such as "Shop sales" or "Fuel", the place and the day. The app warns when an entry looks like a double entry. It also shows each day's totals. Staff can record sales without seeing the business's totals; they see only what they recorded. Before the day started we also fixed staging (database migration plus an API redeploy) after the new look went live, and dropped a stop-gap fix that was no longer needed.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | Week 3 split into days | Roadmap: Week 3 | ✅ Done |
| 2 | Money entries: record, list, correct, archive | PRD MNY-1; API §6 "Money entries"; Database Design `money_entry` | ✅ Done |
| 3 | Staff record money without money visibility | PRD Users ("record sales without seeing totals"), USR-2; API §13 | ✅ Done |
| 4 | Duplicate check with "save anyway" | PRD CNF-6; API §6 "Money entry with duplicate check" | ✅ Done |
| 5 | Money categories per business, owner can edit | PRD BUS-2 ("categories"); API §4 lists; Database Design `list_option` | ✅ Done |
| 6 | Foreign currency with an ETB rate | API §1 "Money"; Database Design `money_entry` (`fx_rate`, `amount_etb`) | ✅ Done |
| 7 | Money screens: Add → Money, Money page, entry page, settings section | design/ui-redesign.md "Money"; Roadmap Week 3 | ✅ Done |
| 8 | Receipt photo on a money entry | Roadmap Week 3 "Done when" | 🟡 Day 12 (documents) |

## Decisions made (with your input)

- **Week 3 plan:** Day 11 money · Day 12 documents · Day 13 contacts · Day 14 quick log + convert · Day 15 notes and decisions, then the Week 3 check. Chosen because documents early make the receipt photo ready by Day 12, and contacts come before quick log because both link to a contact.
- **Money access follows the PRD:** a staff member with the money "create" right records entries without money visibility. Chosen because the PRD says "a staff member can record sales without seeing totals". You added: **Abebe sees his own entries and the total of his own entries**, never the business's.
- **Categories:** each template gets starter in/out categories (existing businesses too); the owner adds, renames and hides them in business settings; a category is optional on an entry. Chosen because PRD BUS-2 lets the owner add categories, and starter lists save typing.
- **Duplicate rule:** same business, same day, same direction and same amount (and the same related record when one is given); you can always "save anyway". Chosen because most daily entries have no related record, so the old rule would never check them.
- **"Money" in the Add sheet**, next to Task and Escalation (you agreed), so recording takes one tap.
- **Before Day 11:** after PR #18 the new web reached an old staging API and crashed. You chose to migrate the staging database and redeploy the API instead of adding fallback defaults; PR #19 was closed.

### Design doc changes

- **Docs/Owners_Business_Helper_API_Documentation.md, §13, money row**, now reads: "| money, receivables, commissions | Users with `canSeeMoney`; a user without it sees only the money entries they recorded and the totals of those entries | Create: the module's create right (money visibility not needed). Edit: `canSeeMoney` and the module's edit right | Owner | Owner |". Reason: match the PRD (staff record sales without seeing totals).
- **Docs/Owners_Business_Helper_API_Documentation.md, §6 "Money entry with duplicate check"**, now reads: "If an entry of the same business with the same date, direction and amount exists (and the same related record, when one is given), the response is `409 DUPLICATE_SUSPECTED` with `details.matches`. The check covers every entry of the business; `details.matches` lists only entries the user may see, and `details.hiddenMatches` counts the rest." Reason: the duplicate rule you chose.
- **Docs/Owners_Business_Helper_Database_Design.md, "Money visibility" note**, added: "; `money_entry` rows are visible to a user without money visibility only when that user recorded them (`created_by`), so a staff member can record sales and see the totals of their own entries, never the business's". Reason: the same access decision, in the database.
- **Docs/Owner_Business_Helper_Architecture.md, security list**, now reads: "(money fields removed when `canSeeMoney` is false, except on money entries the user recorded themselves)". Reason: the same access decision.

## What each thing does, explained simply

- **What I did:** I built the app's money notebook: a place to write down every birr that comes in or goes out of each business, with a warning when you write the same thing twice.
- **Why I did it:** the owner needs to see each business's money for the day without phoning anyone, and staff need a quick way to write sales down.
- **Tools/files I touched:** the database (where all the app's information is kept, like a big filing cabinet), the API (the app's back office that answers requests from the screens), and the web screens.
- **How it helps the project:** this is half of Week 3's goal, "record a day's money for each business and attach a receipt photo in under 30 seconds". Tomorrow's documents work adds the photo.

**Baby-version explanation:**

- Imagine each business is a shop with a cash book on the counter. Today I made that cash book.
- **A money entry** is one line in the book: "In, 12,000 birr, telebirr, shop sales, today". Only two things are required, in or out and the amount; everything else is optional, like a quick note in the margin.
- **The migration** (a migration is a written set of instructions that changes how the database's shelves are arranged) did three things:
  - It changed the lock on the cash book. Before, only people allowed to see money could write in it. Now a shop assistant like Abebe can write his sales, but when he opens the book he sees only his own lines and their total. It's like giving him a page with carbon paper: he keeps his copy, the owner sees all copies.
  - It added a "double-entry detector". If someone writes "In, 12,000, today" and that same line is already in the book, the app asks "This looks like a duplicate, save anyway?". Abebe is only told that a similar line exists, not whose it is or what it says.
  - It gave every business a starter list of categories (like printed tabs in the cash book: "Shop sales", "Fuel", "Rent"), in English and Amharic, based on the kind of business.
- **The API** (the back office clerk the screens talk to) got new "windows": record money, list a day's money, correct a line, archive a line, and read or change the category list. Only the owner may change the category list. Only people who can see money and have the "correct" right may fix or archive a line, like a supervisor with the red pen.
- **Foreign money:** when Sanpolo pays China in dollars, you type the dollar amount and today's rate (for example 131.50 birr per dollar), and the app works out the birr amount, like a bureau de change receipt.
- **The screens:**
  - **"+ Add → Money"** opens a short form: In/Out, a big amount box, currency (ETB, USD, CNY), large "Paid by" buttons (Cash, Bank, telebirr, CBE Birr, Other), category, place, date and a note.
  - **The Money page** shows one day at a time with arrows to go back or forward, the day's In, Out and Net, and a split by how it was paid. If you can only see your own lines, it says "Your totals" so nobody mistakes it for the business's total.
  - **An entry's page** shows the details; the owner or accountant can correct it or archive it. Archiving asks first in the app's own confirm box.
  - **Business settings → Money categories** lets the owner add, rename, or hide a category. Hiding is like taping over a tab: old lines keep it, new lines can't use it.
- **Tests** (small robots that use the app and check the answers): 19 new API checks, for example "Abebe records 1,500 and sees only his entries", "a dollar entry needs a rate", "the same amount on the same day asks 'save anyway?'". There is also a browser robot that records money twice, sees the duplicate warning, saves anyway, then tidies up.

## What's blocked / waiting on you

- Waiting for your decision on merging the Day 11 PR into `main`.
- After merging: run the staging migration (`pnpm exec dbmate --env-file .env.staging --migrations-dir db/migrations --no-dump-schema up`) and press "Manual Deploy" on `obh-api-staging` in Render. Adding the two GitHub secrets (`STAGING_DATABASE_URL`, `RENDER_STAGING_DEPLOY_HOOK_URL`) would make this automatic.
- Amharic review: the new money and category words in `apps/web/src/locales/am.json` and the Amharic category names in the migration.

## What I plan to do next

- **Day 12: Documents.** Upload photos and PDFs (Cloudflare R2), attach them to money entries and escalations, expiry dates. This completes "attach a receipt photo".
- Mapped to Roadmap: Week 3 "Documents: upload photos and PDFs to any record, expiry dates".
- Mapped to PRD: documents requirements, ESC-1 attachments, and the "photos of receipts accepted as attachments" usability rule.
- **Not in Day 11, on purpose:**
  - daily closing (MNY-2, P2);
  - approval rules / `APPROVAL_REQUIRED` (ESC-3, P2);
  - money on the Today screen (Week 5);
  - limiting entries to a person's allowed locations;
  - TanStack Table for laptop lists (approved when needed; a simple list is enough today).

## Files changed today

- `Docs/Owners_Business_Helper_API_Documentation.md`, `Docs/Owners_Business_Helper_Database_Design.md`, `Docs/Owner_Business_Helper_Architecture.md`: the four approved edits above.
- `db/migrations/20261219000000_money_log.sql`: new money access rules, money-entry activity follows the entry, `private.money_duplicates()`, template categories and backfill.
- `packages/shared/src/money.ts` (+ `index.ts`): money entry, list option, request and query shapes; channels and directions.
- `apps/api/src/routes/money.ts`: money entry and list endpoints; `app.ts` registers them; `openapi.ts` adds the "Money" tag.
- `apps/api/src/routes/businesses.ts`: a new business gets its template's categories.
- `apps/api/scripts/seed-dev.ts`: sample businesses get their categories.
- `apps/api/test/money.test.ts`: 19 new tests; `businesses.test.ts`: cleanup also removes categories.
- `apps/web/src/lib/api.ts`: money and list calls.
- `apps/web/src/features/money/`: `common.tsx`, `MoneyFields.tsx`, `NewMoneyPage.tsx`, `MoneyPage.tsx`, `MoneyEntryPage.tsx`.
- `apps/web/src/features/businesses/MoneyCategoriesSection.tsx` (+ `BusinessSettingsPage.tsx`).
- `apps/web/src/app/App.tsx`, `AppLayout.tsx`, `components/shell/AddSheet.tsx`, `features/more/MorePage.tsx`: routes and navigation.
- `apps/web/src/components/ConfirmDialog.tsx`: keeps line breaks in the message.
- `apps/web/src/locales/en.json`, `am.json`: `money.*`, `categories.*`, `add.money`.
- `e2e/money.spec.ts`; `scripts/e2e-cleanup.sql`: archives `E2E` money entries.
- `context/STATE.md`; this summary.
