## Day Summary — Day 13 (Week 3): Contacts

- What I worked on today
  - Today's focus was the address book: suppliers, assemblers, clearing agents, transporters, dealers, shops, customers and officials. Each business has its own contacts, and the owner also has a private General list. A contact has a type, phones, Telegram, town, TIN and notes, with one-tap Call and Telegram buttons. If a phone number is already saved, the app asks before saving it again. Money entries can now say who was paid or who paid us, and a contact's page shows that money (only what the viewer may see). Files such as ID copies or price lists can be attached to a contact. Before the day started, staging uploads were fixed: the Render bucket setting had a hidden line break, and the R2 CORS rule had a trailing slash and no allowed headers.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | Contacts: add, list, search, edit, archive | PRD CON-1; API §6 "Contacts"; Database Design `contact` | ✅ Done |
| 2 | Starter contact types, editable by the owner (business and General) | Database Design `list_option` (`contact_type`); PRD CON-1 types | ✅ Done |
| 3 | Phone duplicate check with "save anyway" | API §1 DUPLICATE_SUSPECTED, §6 "Contacts" (updated) | ✅ Done |
| 4 | General space contacts (owner only) | API "Business scope" (`general` for contacts) | ✅ Done |
| 5 | Contact summary: money with this contact | API §6 `GET /contacts/{id}/summary` | ✅ Done (balances and agreements come later) |
| 6 | "Paid to / Received from" on money entries | Database Design `money_entry.contact_id`; PRD CON-1 "linked to records" | ✅ Done |
| 7 | Files on a contact | Roadmap Week 3 "upload … to any record"; API §13 "Attachments" | ✅ Done |
| 8 | Staging uploads working (Render setting, R2 CORS) | Day 12 follow-up | ✅ Done (by you) |

## Decisions made (with your input)

- **Contact types:** one starter list for every business: Supplier, Assembler, Clearing agent, Transporter, Dealer, Shop, Customer, Official, Other (English and Amharic). The owner adds, renames and hides types in business settings. The General space gets the same list on first use. Chosen because it is simple, and the owner can tailor it per business.
- **Where a contact lives:** in one business (its members see it) or in your General space (only you), as the docs already said. A supplier shared by two businesses is entered twice for now.
- **What a contact's page shows:** money recorded with the contact (only entries the viewer may see, as in Day 11) and files on the contact. Linking contacts to escalations and tasks was not chosen, because it needs new columns.
- **Duplicate phones:** warn and allow "save anyway", like money. A match on the second phone counts too. Editing a contact to a phone another contact has also asks.
- **Settings hardening:** after the staging fix, I offered to make the API trim spaces and line breaks from its settings. You moved on, so it's noted as an open item.

### Design doc changes

- **Docs/Owners_Business_Helper_API_Documentation.md, §1 Errors table**, the DUPLICATE_SUSPECTED row now reads: "| 409 | `DUPLICATE_SUSPECTED` | A similar money entry or contact exists; `details.matches` lists them. Resend with `confirmDuplicate: true` to save anyway |". Reason: contacts use the same warning.
- **Docs/Owners_Business_Helper_API_Documentation.md, §6, Contacts row**, now reads: "| Contacts | `/contacts` | Filters `type`, `q`. `GET /contacts/{id}/summary` shows balances, open records and agreements for that contact. A contact whose phone matches another contact's phone in the same business (or General space) answers `409 DUPLICATE_SUSPECTED`; resend with `confirmDuplicate: true` |". Reason: the duplicate rule you chose.

## What each thing does, explained simply

- **What I did:** I built the app's phone book. Every supplier, driver, shop or agent the businesses deal with can be saved once and then picked wherever they're needed.
- **Why I did it:** today those numbers live in different people's phones. When someone leaves, or the owner needs the clearing agent's number, it's lost or slow to find.
- **Tools/files I touched:** the database (the app's filing cabinet), the API (the back office that answers the screens) and the web screens. No new tools were added.
- **How it helps the project:** money entries can now say who was paid, tomorrow's quick log can mention a contact, and Week 4's shipments will point to the clearing agent and the supplier.
- **Baby-version explanation:**
  - Imagine each shop of the owner has a **card box of business cards** on the counter. Today I built those boxes.
  - **Contact types** are the coloured tabs in the box: "Suppliers", "Drivers", "Shops". Every box starts with the same nine tabs, and the owner can add a new tab or hide one he doesn't use.
  - **The General space** is the owner's own pocket diary: cards only he sees, such as his lawyer.
  - **The duplicate check** is the shop assistant saying "wait, we already have a card with this phone number: Tesfaye Truck. Still add a new one?" Sometimes two people really do share a phone, so you can still say yes.
  - **Linking money to a contact** is like writing "paid to Tesfaye" on the receipt. Later, Tesfaye's card shows every payment written that way, like a little statement on the back of his card.
  - **Who sees what:** Abebe can look at the cards, but on Tesfaye's card he only sees the money *he* wrote down, never the business's full totals. That's the same rule as Day 11.
  - **Files on a contact** are like stapling a copy of the driver's ID or a price list to his card.
  - **The staging fix:** the bucket name on Render had an invisible "Enter" key pressed at its end, so the storeroom's name didn't match. And the storeroom's guest list had the web app's address with an extra "/", so the guard turned it away.

## What's blocked / waiting on you

- **Merging the Day 13 PR** (I don't merge). After merging: run the dbmate migration with `.env.staging`, then "Manual Deploy" on Render. No new settings are needed.
- **Amharic review:** I used "እውቂያዎች" for contacts (the word phones use) and Amharic names for the nine types. Please check them, together with the Day 11 and 12 words.

## What I plan to do next

- mapped to Roadmap: Week 3, Day 14. Quick log: text, amount, photo; convert to task, money entry or escalation.
- mapped to PRD: principle 9 "quick log", ACT-1/BUS items it touches; API §6 "Quick log".

## Files changed today

- Docs/Owners_Business_Helper_API_Documentation.md: the two approved edits above.
- db/migrations/20261221000000_contacts.sql:
  - the starter `contactTypes` on the Blank template;
  - `contact_type` options for existing businesses and accounts;
  - phone indexes for the duplicate check;
  - `document_record_visible()` and the document insert rule extended to contacts.
- packages/shared/src/contacts.ts: contact shape; create, update and list requests; duplicate details; summary; `cleanContactPhone`. documents.ts: `contact` is a record type that takes files.
- apps/api/src/routes/contacts.ts: list (type, search by name, company, town or phone), add, one, summary, change, archive; the General space; the duplicate check; activity.
- apps/api/src/starter-lists.ts: `seedContactTypes()`, used on business create and for General on first use.
- apps/api/src/routes/money.ts: list routes accept `general`; `ENTRY_SELECT`/`toEntry` exported for the summary. businesses.ts: new businesses get contact types. documents.ts: contacts take files. app.ts, openapi.ts: wiring and a "Contacts" section.
- apps/api/scripts/seed-dev.ts: contact types and three sample contacts for Soft Drinks Distribution.
- apps/api/test/contacts.test.ts: 13 tests:
  - starter types, and General on first use;
  - phone stored as +251, and foreign phones;
  - bad type;
  - duplicate on the first and second phone, "save anyway", and a retry with the same id;
  - A–Z order, type filter, search by name, town and phone;
  - rights, version conflict and duplicate on edit;
  - archive;
  - module off;
  - General kept private;
  - money summary per person;
  - files on a contact.
- apps/web/src/features/contacts/:
  - `common.tsx`: rights, types, phone and Telegram helpers;
  - `ContactsPage.tsx`: search, type filter, one-tap call;
  - `ContactFields.tsx`;
  - `NewContactPage.tsx`: with the duplicate confirm;
  - `ContactPage.tsx`: Call and Telegram, details, edit, archive, money, files.
- apps/web/src/features/businesses/ContactTypesSection.tsx (new), MoneyCategoriesSection.tsx (`CategoryRow` shared), BusinessSettingsPage.tsx.
- apps/web/src/features/money/MoneyFields.tsx, NewMoneyPage.tsx, MoneyEntryPage.tsx: "Paid to / Received from".
- apps/web/src/lib/api.ts, app/App.tsx, app/AppLayout.tsx, features/more/MorePage.tsx: contact calls, routes, menu links.
- apps/web/src/locales/en.json, am.json: `contacts.*`, `contactTypes.*`, `money.paidTo/receivedFrom` (same keys in both).
- e2e/contacts.spec.ts (1 test), scripts/e2e-cleanup.sql (archives `E2E` contacts).

Checks:
- `pnpm db:check`: 15 migrations apply, undo and reapply.
- Type checks clean.
- 19 shared + 155 API tests (13 new).
- 16/16 browser tests.
- Web build: 200 kB gzipped.
