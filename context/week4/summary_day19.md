## Day Summary — Day 19 (Week 4): Bajajs (units), receiving an order into stock, and the Today "Bajajs" card

- What I worked on today
  - Today each bajaj became something the app tracks one by one. There is a new **Bajajs** page under More. You can add one bajaj, or **paste many at once** from a packing list (one per line: chassis, motor, battery). A preview marks any chassis number that repeats before you save. Every number can wait: a bajaj can be saved with no chassis number and filled in later. On a bajaj's page you can edit its numbers, **move** it (to another location, to a dealer, back, written off) or **mark it sold** with the buyer, the date and an optional price. Every move stays in "Where it has been". On a purchase order there is now **Receive into stock**: take in everything, or only what has arrived so far. Each bajaj becomes one unit in stock at the chosen location. When the last part arrives, the order becomes "Received" and its shipment "Done". A quick log can now be turned into a bajaj. The Today screen shows a small **Bajajs** card (in stock / at dealer / sold). The browser test for the first half of Week 4's "Done when" passes: a batch goes from order to "in stock" through both "Import from China" and "Local assembler". Both halves of Week 4's "Done when" are now met.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | Units table gains the order link; new movement history table | Database Design `unit`, `unit_movement` (updated today) | ✅ Done |
| 2 | Add one bajaj / many at once (pasted lines), numbers optional | PRD EV step 5, UNT-1, principle 9; API §8 units, units/bulk | ✅ Done |
| 3 | Edit numbers, archive a bajaj added by mistake | API §8 units/{id} | ✅ Done |
| 4 | Move, give to a dealer, mark sold (buyer, date, price), with history | PRD EV step 5; API §8 move (updated today) | ✅ Done |
| 5 | Receive an order into stock, in parts or at once | API §8 receive (updated today); Roadmap Week 4 | ✅ Done |
| 6 | Units per status for the Today card | API §8 units/summary (added today); PRD dashboard "units in stock" | ✅ Done (card only; full Today in Week 5) |
| 7 | Quick log → bajaj | API §6 quick log convert ("unit" already listed); PRD principle 9 | ✅ Done |
| 8 | Notes and files on a bajaj | PRD ACT-1; Database Design `note`, `document` | ✅ Done |
| 9 | Week 4 "Done when", first half | Roadmap Week 4 | ✅ Done (automated, `e2e/week4-stock.spec.ts`) |

## Decisions made (with your input)

- **Receiving:** partial receipts allowed, numbers optional. Pick a location and how many of each model arrived. Each bajaj becomes one unit "in stock" there, linked to the order and its shipment. The order becomes "received" when everything has arrived, and its shipment is marked done. Chosen because shipments often arrive in parts and chassis numbers are not always at hand (PRD principle 9).
- **Bulk add:** paste lines ("chassis, motor, battery", commas or tabs, so an Excel packing list can be pasted). A preview marks repeated chassis numbers before saving; at most 200 per save; all are saved or none.
- **Mark sold:** buyer + date + optional price, kept in the bajaj's history. The price is shown only to people who can see money (and to whoever recorded it). A full sale record comes with the sales module later.
- **Extras you picked:** quick log → bajaj, and the Today "Bajajs" card (ahead of the full Today screen in Week 5). You did not pick seeding Sanpolo locations, so the browser test adds its own location through Business settings.
- **Smaller choices, following existing patterns:**
  - adding bajajs needs units.create; changing or moving them needs units.edit. Receiving needs units.create **and** pipelines.edit, because it also changes the order;
  - chassis, motor and battery numbers are trimmed and stored in capitals; a chassis number is unique in a business, archived bajajs included (409 DUPLICATE names the lines);
  - receiving more than ordered → 422 `over_received`; a cancelled or fully received order → 422 `order_cancelled` / `order_received`;
  - spare parts and other "by quantity" models can't be received yet (422 `quantity_product`); they come with the stock module;
  - a received shipment stays "Done" even if a late stage is recorded afterwards;
  - "in stock" and "returned" keep the current location unless a new one is picked; "given to dealer" keeps the dealer; "sold" and "written off" clear both;
  - the order page shows "1 of 2 received" per line; the shipment page links to its bajajs.

### Design doc changes

All five approved by you today ("approve all five"):

- **Docs/Owners_Business_Helper_Database_Design.md, `unit` row**: added `purchase_order_id` after `pipeline_record_id`. Reason: count partial receipts per order.
- **Docs/Owners_Business_Helper_Database_Design.md, `unit_movement` row**: now "`id`, `unit_id`, `from_location_id`, `to_location_id`, `to_contact_id` (dealer, or buyer when sold), `new_status`, `moved_on`, `price` and `currency` (sale price when sold; shown only to people who can see money), `note`, `entered_by`". Reason: keep the buyer and price of a sale.
- **Docs/Owners_Business_Helper_API_Documentation.md, §8 receive row**: "Receive goods, all at once or in parts: `{ locationId?, receivedOn?, lines: [{ productId, quantity, units?: [{ serialNo?, motorNo?, batteryNo? }] }] }`. Each bajaj becomes one unit, `in_stock` at the location, linked to the order and its shipment; numbers can be filled in later. The order becomes `received` when every line has arrived, and its shipment is marked done. More than ordered → 422 `over_received`. (Stock movements for quantity products come with the stock module.)"
- **Docs/Owners_Business_Helper_API_Documentation.md, §8 move row**: "Move a unit: `{ version, toLocationId?, toContactId?, newStatus, movedOn?, price?, currency?, note? }` (e.g. issue to a dealer, or mark sold with the buyer as `toContactId` and an optional sale price). Every move is kept in the unit's history".
- **Docs/Owners_Business_Helper_API_Documentation.md, §8 new row**: "| GET | `/businesses/{businessId}/units/summary` | Number of units per status (used by the Today card) |".

## What each thing does, explained simply

- **What I did:** The app can now follow every single bajaj from the day it arrives until the day it is sold.
- **Why I did it:** The owner needs to know how many bajajs are in the warehouse, at dealers and sold, and which chassis number is which.
- **Tools/files I touched:**
  - a migration (a saved set of instructions that tells the database how its tables should look);
  - the API (the part of the app on the server that answers the phone app's questions);
  - the screens, the Amharic and English text, and the tests.
- **How it helps the project:** This completes Week 4's goal: an order can be followed all the way to "in stock", whether it was imported or bought locally.
- **Baby-version explanation:**
  - Imagine you're running a bajaj shop. Until yesterday you only had the order slip and the shipment tracker, like a package-tracking page. Today every bajaj got its own **name tag** (chassis, motor and battery numbers) and its own **diary** ("Where it has been").
  - **Receive into stock** is like the warehouse keeper ticking off the delivery note when the truck comes: "2 of 5 arrived today, 3 next week". When the last one arrives, the order is stamped "Received" and the shipment "Done".
  - **Add many** is like handing the keeper the supplier's packing list instead of copying every number by hand. The keeper first reads it back to you and circles any number written twice.
  - **Move / sell** writes a new line in the bajaj's diary: "moved to Hawassa showroom", "given to dealer Abebe", "sold to Kebede for 480,000 Birr". Only people allowed to see money can read the price.
  - The **unique chassis number** rule (a rule that no two bajajs in a business can share a chassis number) is like a library refusing two books with the same barcode.
  - A **409 "duplicate"** answer (the server's polite "this already exists") is the librarian saying "that barcode is taken, see lines 2 and 5".
  - The **Today card** is the little whiteboard by the door: in stock 12, at dealers 4, sold 30.

## What's blocked / waiting on you

- Nothing blocked. Please review the new Amharic text (`units.*`, `receive.*`) when you can.
- After merging: run today's migration on staging, then "Manual Deploy" on Render (steps under "What I plan to do next").

## What I plan to do next

- mapped to Roadmap: Week 4, Day 20: give the clearing agent access to one shipment (outside-party grant), the activity feed on every record, the Week 4 check, and `context/week4/summary_weekfour.md`.
- mapped to PRD: ACT-1 (activity feed on every record), outside parties (PRD roles table: clearing agent), ACT-3 where it touches grants.
- Staging after merge: `pnpm exec dbmate --env-file .env.staging --migrations-dir db/migrations --no-dump-schema up`, then Manual Deploy.

## Checks run today

- Migrations: all 20 apply, undo and reapply (`20261226000000_units.sql` is new).
- Typecheck clean (all packages and the root).
- 19 shared tests and 212 API tests pass (16 new in `apps/api/test/units.test.ts`).
- Browser tests: 31/31 pass (new: `e2e/week4-stock.spec.ts`, 3 tests).
- Locale keys match between English and Amharic. Web build: 234 kB gzipped (was 224 kB).

## Files changed today

- `db/migrations/20261226000000_units.sql`: `unit.purchase_order_id`; `unit_movement` table with RLS (row-level security: database rules about who may read or write which rows); `unit_movement_v` hides the price; notes and files on units.
- `packages/shared/src/units.ts` (new); `shipments.ts` (lines gain `received`), `quick-logs.ts`, `notes.ts`, `documents.ts`, `index.ts`.
- `apps/api/src/routes/units.ts` (new): list, summary, add, bulk, one, change, move, receive; `shipments.ts`, `quick-logs.ts`, `notes.ts`, `documents.ts`, `app.ts`: wiring.
- `apps/api/test/units.test.ts` (new).
- `apps/web/src/features/units/` (new): list, add one/many, unit page, receive form; changes to the order, shipment, Today, quick log pages, routes, menus, `lib/api.ts`, `en.json`/`am.json`.
- `e2e/week4-stock.spec.ts` (new); `scripts/e2e-cleanup.sql` archives E2E units and locations.
- Docs: the five approved edits above; `context/STATE.md` rewritten.
