## Day Summary — Day 17 (Week 4): Bajaj models, purchase orders, shipments and recording stages

- What I worked on today
  - Today the pipelines from Day 16 got their first real traffic. You can now add **bajaj models** (Business settings → Models) and write a **purchase order** to a supplier or local assembler, with lines (model, quantity, price each) and a total the app works out. The order can start a **shipment** in a pipeline. The app suggests "Import from China" for an import and "Local assembler" for a local purchase, and you can change it or choose none. On a shipment's page, anyone allowed can **record a stage** as news arrives: the stage, the date, who told them (e.g. Kidus Clearing by phone) and a note. Stages can be skipped or filled in late. The app saves anyway and just says which stages were skipped. The shipment shows the furthest stage reached, and reaching the last stage marks it done. If a stage is already recorded, the second person is told who recorded it and when, and nothing is overwritten. The Confirm / Correct / Cancel buttons for that case come tomorrow (Day 18). Shipments and orders also have files, notes and history, and both have their own page under More.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | Bajaj models (products) with name, code, tracking and default price | API §8 "products"; Database Design `product`; PRD EV step 5 | ✅ Done |
| 2 | Purchase orders with lines, total, sourcing type and payment method | API §8 "purchase-orders" (updated today); Database Design `purchase_order` (updated today), `purchase_order_line`; PRD EV step 1 | ✅ Done |
| 3 | An order starts a shipment in the pipeline picked | API §8 (updated today); PRD EV step 3 | ✅ Done |
| 4 | Shipments without an order | API §7 "records"; PRD principle 9 | ✅ Done |
| 5 | Record a stage (date, who told us, note); skip or record late | API §7 "stage-events"; PRD PIP-1, CNF-1 | ✅ Done |
| 6 | The same stage twice → refused with the existing entry (409 STAGE_ALREADY_RECORDED) | API §7 "Recording a stage…"; PRD CNF-2 | ✅ Done (screen with buttons on Day 18) |
| 7 | Notes and files on shipments and orders | API §13 notes paragraph (updated today) | ✅ Done |
| 8 | Activity on every shipment and order | PRD ACT-1 | ✅ Done |

## Decisions made (with your input)

- **Rights: reuse the modules.** Models follow the Units module (units.create to add, units.edit to change or archive). Purchase orders and shipments follow the Pipelines module (pipelines.create to add, pipelines.edit to change them and record stages). Chosen so no new module or role settings are needed.
- **Order → shipment: a picker with a suggestion.** "Track with" suggests Import from China for imports and Local assembler for local purchases, or "No pipeline". One order has at most one shipment, and a shipment can also be made without an order.
- **Same stage twice: refuse now, buttons tomorrow.** The API already answers 409 STAGE_ALREADY_RECORDED with the existing entry, and today's screen says "'At Modjo' was already recorded by Kidus Clearing (14 Dec). Nothing was saved." The Confirm / Correct / Cancel buttons come on Day 18.
- **Screens: two pages under More** ("Shipments", "Purchase orders"), with sidebar links on a laptop, and Models under Business settings.
- **Current stage = the furthest one reached.** Filling in an earlier stage late doesn't move the shipment back, and reaching the final stage marks it done.
- **Order fields: core plus payment.** Supplier, sourcing type (an editable list: import, local purchase, other), order date, currency (ETB/USD/CNY), lines, payment method (LC, bank permit, prepaid, credit, other). Status is open, received or cancelled. "Received" comes from receiving the goods on Day 19.
- **Models on screen:** name, code, tracking (each unit, or by quantity) and default price.
- **Notes and files on both** shipments and orders, following the record's rights. Each stage entry remembers who told us.
- **Smaller choices, following existing patterns:**
  - order codes PO-001;
  - shipment codes from the pipeline's prefix (SH-001, LA-001);
  - a model's default price is in Birr, so it fills a missing price only on a Birr order (0 otherwise);
  - one active model per name;
  - an order and the shipment it starts are saved together in one step (the database checks the link at the end of the save);
  - a cancelled shipment takes no new stages until it is brought back.

### Design doc changes

- **Docs/Owners_Business_Helper_API_Documentation.md, §8 purchase-orders row**: "Orders to suppliers, local assemblers or plants (with lines: `productId`, `quantity`, `unitPrice`; `total` is worked out from the lines). `sourcingType`: import, local_purchase, other. `pipelineId` starts a pipeline record (shipment) for the order in that pipeline; the app suggests "Import from China" for imports and "Local assembler" for local purchases, and any order may have none. Filters `status`, `supplierId`, `sourcingType`". Reason: your choice of a pipeline picker instead of "imports only".
- **Docs/Owners_Business_Helper_Database_Design.md, `purchase_order` row**: "`status` (open, received, cancelled)". Reason: your choice of order statuses.
- **Docs/Owners_Business_Helper_API_Documentation.md, §13 notes paragraph**: "a note on a money entry, task, escalation, contact, pipeline record (shipment) or purchase order is visible only to users who can see that record". Reason: notes and files on shipments and orders.

## What each thing does, explained simply

- **What I did:** I made it possible to write down an order for bajajs, follow that batch step by step until it arrives, and note each step as soon as someone phones in the news.
- **Why I did it:** today that news comes by phone and Telegram and is easily lost. Now each batch has one page that shows where it is, since when, and who said so.
- **Tools/files I touched:** the database (the app's filing cabinet), the API (the back office that answers the screens) and five new screens. No new tools were added.
- **How it helps the project:** half of Week 4's goal ("a batch can go from order to in stock by either path") now works up to "delivered". Day 19 adds "in stock", and Day 18 adds the conflict screen.
- **Baby-version explanation:**
  - Imagine a **courier office**. A **model** is a product in the catalogue ("Passenger e-bajaj, usually 450,000 Birr"). A **purchase order** is the order form you send the factory: what, how many, at what price. The office adds up the total for you.
  - When you send the order, you can also open a **tracking card** for it. The card's route depends on where the goods come from: the long sea route (China → Djibouti → Modjo → warehouse) or the short road route from the local assembler.
  - When the clearing agent phones ("the container is at Modjo"), you **stamp that stop** on the card with the date and "told by Kidus". If nobody told you about Djibouti, you can still stamp Modjo. The card just notes that Djibouti has no stamp yet.
  - If two people try to stamp the same stop, the **first stamp stays**. The second person sees "already stamped by Kidus on 14 Dec" instead of making a second stamp. Tomorrow they get buttons to agree, correct it, or remove a wrong stamp.
  - When the card reaches the last stop, it is **filed as done**.

## What's blocked / waiting on you

- Merge the Day 17 PR. Then run the staging migration (Day 17 only; Days 14–16 if they're not run yet) and redeploy on Render.
- Amharic review of the new words (`shipments.*`, `orders.*`, `models.*`).

## What I plan to do next

- mapped to Roadmap: Week 4, Day 18: the conflict screen (Confirm / Correct / Cancel a stage entry), changing a shipment's pipeline, and the live "someone is updating this" label (@fastify/websocket, approved).
- mapped to PRD: CNF-2, CNF-3, CNF-4, ACT-2; principle 9 (a record can switch pipeline).

## Checks run today

- Migrations: all 19 apply, undo and reapply (`pnpm db:check`). The sample data adds Sanpolo's two models, three contacts and the sourcing types.
- Typecheck clean; 19 shared tests and 188 API tests pass (7 new in `shipments.test.ts`).
- Browser tests: 27/27 pass (2 new in `e2e/shipments.spec.ts`).
- Web build: 220 kB gzipped.

## Files changed today

- Docs/Owners_Business_Helper_API_Documentation.md — §8 purchase-orders row, §13 notes paragraph (approved)
- Docs/Owners_Business_Helper_Database_Design.md — `purchase_order` status values (approved)
- db/migrations/20261225000000_shipments.sql — `product`, `purchase_order`, `purchase_order_line` tables with their rules; links from shipments and units; `sourcing_type` list; notes and files allowed on shipments and orders
- packages/shared/src/shipments.ts (+ index.ts, notes.ts, documents.ts) — shapes and checks for models, orders, shipments and stage entries
- apps/api/src/routes/products.ts — models; apps/api/src/routes/shipments.ts — orders, shipments, recording stages
- apps/api/src/activity.ts — history remembers the outside party who gave the news
- apps/api/src/starter-lists.ts, routes/businesses.ts — new businesses get the sourcing types
- apps/api/src/routes/notes.ts, documents.ts, app.ts, openapi.ts — wiring
- apps/api/scripts/seed-dev.ts — Sanpolo models, contacts and sourcing types
- apps/api/test/shipments.test.ts — 7 tests
- apps/web/src/features/shipments/* — Shipments, New shipment, Shipment, Purchase orders, New order, Order pages, Models card
- apps/web/src/app/App.tsx, AppLayout.tsx, features/more/MorePage.tsx, features/businesses/BusinessSettingsPage.tsx, features/notes/common.tsx, features/documents/common.ts, lib/api.ts — wiring
- apps/web/src/locales/en.json, am.json — new words
- e2e/shipments.spec.ts — 2 browser tests; scripts/e2e-cleanup.sql — archives E2E shipments, orders, models
