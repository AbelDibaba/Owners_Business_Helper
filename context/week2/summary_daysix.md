# Day Summary — Day 6 (Week 2), Dec 15, 2026

## What I worked on today

Day 6 opened Week 2, "Businesses, people, escalations, tasks". The owner can now add a business from a template, using phone-friendly screens. The template switches on the right modules and creates a setup checklist. The owner can add locations, tick checklist items, switch modules on and off, change details and status, and archive a business. Before Day 6 I finished two pieces of approved follow-up from Week 1: the `/me` wording in the API doc (PR #9) and the OpenAPI reference for Postman (PR #10). I also helped fix the Cloudflare deploy, so the live site now updates from `main`.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | `/me` doc wording (`mustChangePassword`, permission format) | API Documentation §2; PR #9 | ✅ Done (merged) |
| 2 | OpenAPI 3.1 reference at `/api/docs` and `/api/docs/json` for Swagger UI and Postman | Architecture "API docs"; API Documentation §1 and §14; PR #10 | ✅ Done (merged) |
| 3 | Cloudflare production deploy fixed (build command, `wrangler deploy`) | Architecture "Web hosting" | ✅ Done (dashboard settings) |
| 4 | Week 2 day plan agreed | Roadmap Week 2 | ✅ Done |
| 5 | Tables `business_module` and `setup_checklist_item`, plus four built-in templates | Database Design "Core and access tables"; PRD principle 5 | ✅ Done |
| 6 | API: templates, businesses, modules, locations, checklist | API Documentation §4; PRD BUS-1, BUS-2, BUS-3, CHK-1 | ✅ Done |
| 7 | Web: Businesses list, Add business, business settings page, header menu | PRD BUS-1, BUS-2, BUS-3, CHK-1 | ✅ Done |
| 8 | Tests: 15 API tests for businesses, OpenAPI check, 1 browser test | NFR quality; Roadmap "Done when" | ✅ Done |
| 9 | Dev sample data uses the templates | Roadmap Week 2 | ✅ Done |

## Decisions made (with your input)

- **OpenAPI:** add `@fastify/swagger` and `@fastify/swagger-ui`, with schemas from our Zod via the built-in `z.toJSONSchema()` (no third package). Chosen because the Architecture doc names these tools and it adds the fewest dependencies.
- **Auth endpoints in OpenAPI** are written by hand: phone sign-in, change-password, get-session and sign-out. Chosen so that one Postman import covers everything.
- **API docs exposure:** on only with `API_DOCS_ENABLED=true` (local and staging), off in production. Chosen so outsiders can't browse the API map.
- **Week 2 plan:** features first, Render on Day 10. Chosen so that the "approve from his phone" check happens on staging at the end of the week. You don't have a Render account yet.
- **Template names:** PRD names with examples: Import and sales (e.g. EV), Distribution (e.g. soft drinks), Structured organization (e.g. SACCO), Blank. Chosen because they stay reusable.
- **Template contents:** my proposal, accepted:
  - Import and sales: all 10 modules; 8 checklist steps, including "Import permit".
  - Distribution and Structured organization: 8 modules (no pipelines or units); 8 and 7 steps.
  - Blank: escalations, tasks and notes; 4 steps.
- **Starting status:** the owner chooses; the default is "being registered". "Already operating" starts the business as active. Chosen because your three businesses already trade.
- **Day 6 scope:** templates, businesses, modules and locations, plus ticking checklist items. "Save as template" and custom fields wait.
- **Endpoint shapes** for `/templates`, `/businesses`, `/modules`, `/locations` and `/checklist`, as approved; details are in the OpenAPI file.

My own choices, following the docs:
- Validation is done once, with the shared Zod schemas. Fastify's own checking is switched off.
- A business created without a template gets escalations, tasks and notes.
- Members can read a business's settings; only the owner changes them (API §13 "settings: Owner").

## Design doc changes

All approved in this session:

1. **API Documentation §2 (`GET /me` example)** added `"mustChangePassword": false` and this paragraph:
   > `mustChangePassword` (boolean) is true while an owner-issued temporary password is in use. `permissions` is `["*"]` for the owner; for anyone else it lists `module.action` strings from their role, for example `["escalations.view", "escalations.create"]`.
2. **Roadmap, Week 2, first bullet.** Was:
   > - Create a business from a template (EV, Soft drinks, SACCO, Blank); locations; modules on/off

   Now:
   > - Create a business from a template (Import and sales, e.g. EV; Distribution, e.g. soft drinks; Structured organization, e.g. SACCO; Blank); locations; modules on/off; setup checklist
3. **PRD, "New business or new company".** Was:
   > The business stays in "being registered" status until the checklist is done.

   Now:
   > A new business starts in "being registered" status unless the owner marks it as already operating; the owner switches it to active when ready.

Not changed: the API doc says the OpenAPI file "is generated on every build". It is actually built live by the running API, which does the same job. I mentioned this to you and left the doc as it is.

## What each thing does, explained simply

**What I did:** I made it possible for the owner to add a new business in a few taps. He picks a starting kit, gives the business a name, and the app sets up everything else.

**Why I did it:** In Week 2 the owner must be able to set up his three businesses before he can invite people or approve requests.

**Tools/files I touched:**
- **The database:** two new storage tables. One records which features (modules) each business uses; the other holds the setup checklist.
- **The API** (the program on the server that the app talks to): new addresses for businesses, modules, locations and the checklist.
- **The web app:** new screens to list, add and set up businesses.
- **Swagger UI and OpenAPI** (an OpenAPI file is a machine-readable menu of everything the server can do; Swagger UI shows that menu as a web page where you can try each item).
- **Postman** (a tool developers use to send test requests to a server by hand).

**How it helps the project:** Every later feature (inviting managers, escalations, tasks, money) belongs to a business. Businesses now exist properly, with their features switched on or off and their locations recorded.

**Baby-version explanation:**

- **Imagine you're building a house.** Today I built the front office where the owner registers each shop he runs. A *template* is like a starter kit from a hardware store. The "Import and sales" kit comes with a showroom sign, a shipment tracker and a list of papers to collect. The "Blank" kit has only the basic tools.
- **Modules** are like light switches on a wall. Each business has the same ten switches (escalations, tasks, money, and so on). The owner turns on only the lights that business needs, so the staff aren't confused by rooms they never use.
- **The setup checklist** is like the to-do list a new shop owner sticks on the fridge: register the name, get the tax number (TIN), get the trade license, open a bank account. Each step can be ticked off, and a bar shows how far along he is.
- **Status** is like the sign on the shop door: "Being registered", "Open", "Temporarily closed" or "Closed". A new business shows "Being registered" unless the owner says it already trades.
- **Archiving** is like moving an old shop's folder to the back cabinet. It is out of the way, but nothing is thrown out.
- **Version check:** if two people edit the same business at the same moment, the second save is stopped politely: "Someone else changed this; here is their version." It's like two people writing on the same paper form. The second one is shown what the first one wrote before adding their own changes.
- **Postman setup:** the OpenAPI file is the restaurant's full menu written in a standard format. Postman can read the menu and build a button for every dish, so developers can order any dish to test it.

## What's blocked / waiting on you

- Merging the Day 6 pull request.
- **Checklist titles** come from the templates in English. Should they also have Amharic titles? This is undecided.
- **The Amharic text** for the new screens needs a native-speaker check (`apps/web/src/locales/am.json`).
- **Render account:** needed on Day 10. I'll send step-by-step instructions then.

## What I plan to do next

- **Day 7:** invite members by phone with an owner-issued temporary password, assign roles, money visibility, and reset a password.
  - Roadmap: Week 2, second bullet.
  - PRD: USR-1, USR-2.
  - API: §5 "Users, roles and access".

## Files changed today

- **`Docs/`:**
  - `Owners_Business_Helper_API_Documentation.md`: the approved `/me` wording (PR #9).
  - `Owners_Business_Helper_Roadmap.md` and `Owners_Business_Helper_PRD.md`: the approved template names and starting status.
- **Database and scripts:**
  - `db/migrations/20261215080000_create_business_setup_tables.sql`: the `business_module` and `setup_checklist_item` tables, their triggers and security rules, and the four built-in templates.
  - `scripts/e2e-cleanup.sql`, `e2e/global-setup.ts`: archive businesses left behind by an interrupted browser test.
- **Shared package (`packages/shared/src`):**
  - `business.ts`: the shapes for templates, businesses, modules, locations and checklist, and the request rules.
  - `error.ts`, `json-schema.ts`: the error shape, the OpenAPI conversion and the `validate()` helper.
- **API (`apps/api`):**
  - `src/openapi.ts`: the OpenAPI setup and hand-written auth entries.
  - `src/http.ts`: `HttpError`, `parse()`, the error handler and `sendError`.
  - `src/routes/businesses.ts`: all Day 6 endpoints.
  - `src/app.ts`, `src/config.ts`, `src/index.ts`: wiring, and `API_DOCS_ENABLED`.
  - `scripts/seed-dev.ts`: the sample businesses use templates, are active and have modules.
  - `test/businesses.test.ts`: 15 tests. `test/openapi.test.ts`: 4 tests.
- **Web (`apps/web/src`):**
  - `features/businesses/BusinessesPage.tsx`, `NewBusinessPage.tsx`, `BusinessSettingsPage.tsx`, `common.ts`: the new screens.
  - `components/ui.tsx`: select, checkbox row, badge, secondary button.
  - `lib/api.ts`: the business calls; errors now carry `details`.
  - `app/App.tsx`, `app/AppLayout.tsx`, `features/dashboard/TodayPage.tsx`: routes, the header menu, links from Today.
  - `locales/en.json`, `locales/am.json`: the new labels.
- **Browser tests:** `e2e/businesses.spec.ts`, where the owner sets up a business on a phone-sized screen.
- **Project files:** `README.md` (Postman steps), `.env.example` (`API_DOCS_ENABLED`), `context/STATE.md`.

Checks run: migrations up, down and up again (9 applied); typecheck; 82 unit and API tests; web build; 4 browser tests. All passed.
