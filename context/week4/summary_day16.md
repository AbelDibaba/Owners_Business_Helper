## Day Summary — Day 16 (Week 4): Pipelines and stages, with the two ready-made pipelines

- What I worked on today
  - Today was the first day of Week 4 (EV pipelines). I built **pipelines**: a named list of stages that a batch of work moves through, such as a shipment from China. Sanpolo EV now starts with two ready-made pipelines. "Import from China" has 9 stages, from "In production" to "Delivered to warehouse", and its records' codes start with SH. "Local assembler" has 3 stages, from "Ordered" to "Delivered", with the code LA. Under Business settings → Pipelines, any member can see the stages. The owner can add a ready-made pipeline to another business, make a new one (for example "Dealer onboarding"), and rename, reorder, add, remove or archive stages. A removed stage is archived, not deleted, so records that already went through it keep their history. Shipments and orders that actually move through these stages come tomorrow (Day 17).

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | Week 4 day plan agreed (pipelines first) | Roadmap Week 4 | ✅ Done |
| 2 | Pipelines and stages: list, create, rename, archive | API §7 "Pipelines"; Database Design `pipeline_def`, `pipeline_stage`; PRD principle 3 | ✅ Done |
| 3 | Replace the stage list (reorder, add, remove = archive) | API §7 stages row (updated today) | ✅ Done |
| 4 | Ready-made "Import from China" (9 PRD stages) and "Local assembler" | PRD PIP-1, PIP-2 (the two sourcing paths) | ✅ Done |
| 5 | Code prefix per pipeline (SH, LA) | Database Design `pipeline_def` (updated today) | ✅ Done |
| 6 | Sanpolo EV and new EV businesses get both pipelines | Database Design `template`; Roadmap Week 4 | ✅ Done |
| 7 | Settings screen and stage editor (owner only) | PRD principle 3 "configurable, not hard-coded" | ✅ Done |
| 8 | Recording shipments through the stages | Roadmap Week 4, Day 17 | ⏭ Tomorrow |

## Decisions made (with your input)

- **Week 4 split ("Pipelines first"):** Day 16 pipelines and stages; Day 17 bajaj models, purchase orders, shipments and recording stages; Day 18 the conflict screen, changing pipeline, and the live "someone is updating" label; Day 19 units and receiving into stock; Day 20 clearing-agent access, activity feed, the Week 4 check and the weekly summary. Week 4 is done when a batch can go from order to "in stock" by either path, and two people recording the same stage get the conflict screen.
- **@fastify/websocket approved** for Day 18, to tell the screen when someone else is updating the same shipment. Who is looking is kept in memory, as the Architecture doc says.
- **Ready-made pipelines come from the template.** The "Import and sales" template lists them, so new EV businesses get them, and Sanpolo EV was given them today. Settings has an "Add ready-made" button for any business with the Pipelines module on. Pressing it twice does no harm: the second press returns the pipeline already there.
- **One stage name, in any language.** There is no separate Amharic name column. You type the stage name in whichever language you want staff to see.
- **A code prefix per pipeline** (new `code_prefix` column: SH for China imports, LA for local assembler). Records get codes like SH-012 starting tomorrow. The prefix is 1 to 4 capital letters.
- **Core stage fields only on screen:** name, order, "alert after N days", optional, and final. Required documents and "applies to sourcing" exist in the API but aren't shown yet. If no stage is marked final, the last one becomes final.
- **Smaller choices, following existing patterns:**
  - only the owner changes pipelines; every member can read them;
  - two stages with the same name are refused;
  - saving a stale copy gives the usual "someone changed this" conflict.

### Design doc changes

- **Docs/Owners_Business_Helper_Database_Design.md, `pipeline_def` row**, key columns now end: "`record_label`, `code_prefix` (start of its records' codes, e.g. SH for SH-012)". Reason: your choice of a code prefix per pipeline.
- **Docs/Owners_Business_Helper_API_Documentation.md, §7 pipelines row**: "Pipeline definitions (EV shipment, dealer onboarding, ...) with `name`, `recordLabel`, `codePrefix`. `POST` with `{ "readyMade": "import_from_china" }` or `"local_assembler"` adds a ready-made pipeline with its stages". Reason: the ready-made pipelines and the prefix.
- **Docs/Owners_Business_Helper_API_Documentation.md, §7 stages row**: "Read or replace the ordered stage list (`id` for existing stages, `name`, `maxDays`, `isOptional`, `isFinal`, `requiredDocTypes`, `appliesToSourcing`). Stages left out of the new list are archived, not deleted, so history keeps them". Reason: so editing stages never erases history.

## What each thing does, explained simply

- **What I did:** I gave each business a set of "route maps" that show the steps a job goes through, from start to finish.
- **Why I did it:** a bajaj shipment from China passes through many hands (factory, ship, Djibouti port, customs, warehouse). The owner needs to see at a glance which step each shipment has reached, and the steps differ from one business to another.
- **Tools/files I touched:** the database (the app's filing cabinet), the API (the back office that answers the screens), the business settings screen, and a new screen for editing a route map. No new tools were added today. @fastify/websocket (a way for the server to push "someone else is here" messages to the screen instantly) was approved for Day 18.
- **How it helps the project:** tomorrow's shipments and orders have a road to travel on. Because the owner draws the road, not the programmer, a new kind of flow (dealer onboarding, company registration) needs no new code. This is what the PRD means by "configurable, not hard-coded".
- **Baby-version explanation:**
  - Imagine a bus company. Today I painted the **bus routes on the wall map**: the "China" route has 9 stops, from the factory to our warehouse, and the "Local assembler" route has 3 stops. Each route has its own letters on the bus front (SH or LA), so you know which route a bus is on.
  - The owner is the **route planner**. They can add a stop, move one earlier, or close one. A closed stop isn't scraped off the map. It's just greyed out, so old tickets that mention it still make sense. Staff can read the map but can't change it.
  - Some stops are **optional**: a bus may drive past them. The last stop is the **terminal**: when a bus gets there, the trip is finished.
  - Each stop can have an **alarm clock** ("alert after 10 days"): if a bus waits there longer, someone should be told. Sending those alerts comes later, with notifications in Week 5.
  - New EV businesses come with both routes painted already, like a franchise starter kit. Other businesses can press "Add ready-made" to paint them, or draw their own.
  - Tomorrow the **buses** themselves arrive: shipments and orders that move along these routes.

## What's blocked / waiting on you

- **PR #24 (Day 15, notes) is still open.** GitHub shows it as not merged. Day 16 is built on top of it, so the Day 16 PR also contains Day 15's changes until #24 is merged. Please merge #24 first, then the Day 16 PR.
- After both are merged, run the staging migrations (Days 14, 15 and 16) and redeploy on Render.
- Amharic review of the new pipeline words in `am.json`.

## What I plan to do next

- mapped to Roadmap: Week 4, Day 17: bajaj models (products), purchase orders, shipments as pipeline records with SH/LA codes, and recording a stage with date, notes and documents.
- mapped to PRD: PIP-1 to PIP-4 (shipment tracking, both sourcing paths, stage history, documents per stage); PRD principle 3.

## Checks run today

- Migrations: all 18 apply, undo and reapply (`pnpm db:check`); the sample data gives Sanpolo EV both pipelines.
- Typecheck clean; 19 shared tests and 181 API tests pass (5 new pipeline tests).
- Browser tests: 25/25 pass, 2 of them new (`e2e/pipelines.spec.ts`).
- Web build: 211 kB gzipped.

## Files changed today

- Docs/Owners_Business_Helper_Database_Design.md — `code_prefix` on `pipeline_def` (approved)
- Docs/Owners_Business_Helper_API_Documentation.md — §7 pipelines and stages rows (approved)
- db/migrations/20261224000000_pipelines.sql — `code_prefix` column; the two ready-made pipelines in the EV template; `private.add_ready_made_pipeline()`; gives existing EV businesses their pipelines
- packages/shared/src/pipelines.ts (+ index.ts) — pipeline and stage shapes, and request checks
- apps/api/src/routes/pipelines.ts — list, create (custom or ready-made), rename/archive, read and replace stages
- apps/api/src/app.ts, apps/api/src/openapi.ts — route wired in, "Pipelines" in the API docs
- apps/api/src/routes/businesses.ts — a new business gets its template's pipelines
- apps/api/scripts/seed-dev.ts — sample businesses get their pipelines
- apps/api/test/pipelines.test.ts — 5 new tests; apps/api/test/businesses.test.ts — clean-up now also removes pipelines
- apps/web/src/features/pipelines/PipelinesSection.tsx — Pipelines card in business settings
- apps/web/src/features/pipelines/PipelineEditorPage.tsx — new and edit pipeline screen
- apps/web/src/features/businesses/BusinessSettingsPage.tsx, apps/web/src/app/App.tsx, apps/web/src/lib/api.ts — wiring
- apps/web/src/locales/en.json, am.json — `pipelines.*` words
- e2e/pipelines.spec.ts — 2 browser tests; scripts/e2e-cleanup.sql — archives `E2E` pipelines
