## Day Summary — Day 21 (Week 5): the Today screen (Waiting for me, Due and overdue, Money today, Where I am)

- What I worked on today
  - Today was the first day of Week 5, and we agreed the week's plan. The day's work was the owner's **Today screen**, the page that answers "what needs me today?". It is now built from two new server answers, `/dashboard/today` and `/dashboard/money`, instead of many small requests. **Waiting for me** lists open approvals and escalations across all businesses, urgent first, for people who decide. **Due and overdue** (it replaces "My tasks") brings three kinds of things into one list, overdue first:
    - tasks due today or earlier. The owner sees every business's tasks, with who they're assigned to; everyone else sees only their own;
    - shipments that have stayed in a stage past its day limit, or will within 2 days;
    - documents that expire within 30 days, or already have.
  - **Money today** shows money in, money out and the balance for each business, in birr, with a line per channel ("telebirr: in 12,000 ETB, out 0 ETB"). People who can't see money still get the card, with the totals of the entries they recorded themselves, marked "Only what you recorded". **Where I am** is a picker at the top of Today ("Soft Drinks Distribution · Hawassa depot"). It narrows the lists to that location's business, and money and bajajs to that location. The phone remembers the choice until it is changed.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | Week 5 day plan agreed | Roadmap Week 5 | ✅ Done |
| 2 | `GET /dashboard/today`: Waiting for me + Due and overdue | API §3 (updated today); PRD "Today screen" | ✅ Done |
| 3 | `GET /dashboard/money`: in/out/balance per business and channel, in ETB | API §3 (updated today); PRD "Money today" | ✅ Done |
| 4 | "Where I am" location picker, remembered on the phone | PRD "Where I am"; API §3 `?locationId=` | ✅ Done |
| 5 | Bajajs card narrowed by location (`units/summary?locationId=`) | API §8 (updated today) | ✅ Done |
| 6 | Today screen rebuilt from the two answers (one request each) | PRD "Today screen"; NFR performance (measured on Day 25) | ✅ Done |
| 7 | "Missed reports" in Today | PRD "Due and overdue: reports not submitted" | ⏸ Waits for the reports module (later phase) |

## Decisions made (with your input)

- **Week 5 plan: Today first.**
  - Day 21: Today screen.
  - Day 22: business cards + Ethiopian dates.
  - Day 23: in-app notifications (bell, live, read, follow/unfollow).
  - Day 24: Telegram bot + preferences.
  - Day 25: PWA, phone-first check, speed check, weekly summary.
- **Today parts:** all four: Waiting for me, Due and overdue, Money today, the Where I am filter.
- **Money today for people without money visibility:** they see only the totals of their own entries (you picked this over hiding the card).
- **Where I am:** a picker, remembered on this phone; "All locations" by default.
- **What a location narrows:** money and bajajs at that location. Waiting for me and Due and overdue show only that location's business. No database change: tasks and escalations have no location.
- **Owner's tasks:** every business's open tasks due today or earlier, with the assignee. Others see the tasks assigned to them.
- **Time window:** overdue and today. Shipments count when past, or within 2 days of, their stage's day limit; documents when expiring within 30 days (the existing "Expiring soon" rule).
- **Currency:** in birr, using each entry's saved exchange rate (`amount_etb`). An entry without a channel counts as "Other".
- **Smaller choices, following existing patterns:**
  - shipment items follow the standing "members read" rule, so any member of the business sees them, like the shipment list;
  - General tasks appear only when no business or location is picked;
  - a location from another business than the one picked gives empty lists; an unknown location → 404;
  - the money card leaves out businesses with the money module off, and those where the person can neither record nor see money;
  - "My tasks" on Today became "Due and overdue". Three older browser tests were updated for the new heading and the new "Money today" heading.

### Design doc changes

All three approved by you today ("Approve all three"), in **Docs/Owners_Business_Helper_API_Documentation.md**:

- **§3 `/dashboard/today` row**: "| GET | `/dashboard/today` | Everything needing the user today across their businesses: approvals, urgent escalations, due and overdue tasks and follow-ups, deadlines, missed reports, alerts. `?businessId=` and `?locationId=` filter it (a location narrows it to that location's business). `dueAndOverdue` items: `task` (due today or earlier; the owner sees every business's tasks, others the tasks assigned to them), `stage_limit` (a shipment past its stage's `maxDays`, or within 2 days of it), `document` (expires within 30 days) |". Reason: your choices on tasks, the time window and the location.
- **§3 `/dashboard/money` row**: "| GET | `/dashboard/money?date=` | Money in, out and balance per business and channel for a day, in ETB (each entry's `amountEtb`). `?locationId=` narrows it to one location. People without money visibility get the totals of the entries they recorded themselves |". Reason: your choices on currency, location and money visibility.
- **§8 `units/summary` row**: "| GET | `/businesses/{businessId}/units/summary` | Number of units per status (used by the Today card); `?locationId=` narrows it to one location |". Reason: Where I am narrows the Bajajs card.

## What each thing does, explained simply

- **What I did:** The owner's first page now shows, in one look, what is waiting for them, what is late or due, and today's money for every business.
- **Why I did it:** The PRD's promise is that the owner can answer "what needs me today?" in under a minute.
- **Tools/files I touched:**
  - the API (the part of the app on the server that answers the phone app's questions), with two new "dashboard" answers;
  - the Today page, the Amharic and English text, and the tests.
- **How it helps the project:** Today is the page the owner opens 5 days a week. It is also half of Week 5's "Done when" ("Today loads in under 3 seconds"), which we measure on Day 25.
- **Baby-version explanation:**
  - Imagine the owner walks into the office each morning. Until today they had to open every drawer to see what needed them.
  - Now there is **one clipboard on the door** with three sheets:
    - "**Waiting for me**": papers that need the owner's signature, the urgent ones on top;
    - "**Due and overdue**": jobs that are late or due today, shipments stuck too long at a stop (like Modjo), and licences about to run out;
    - "**Money today**": each shop's cash in and out today, with how it came in (cash, bank, telebirr). A cashier who isn't allowed to see the shop's totals sees only their own till.
  - The **endpoint** (a specific address the app can ask questions at), `/dashboard/today`, is the clerk who fills in the clipboard each time you look. One clerk instead of ten keeps it fast.
  - **Where I am** is like telling the clerk "I'm at the Hawassa depot today". The clipboard then shows only that depot's money and that business's jobs. The phone remembers it, like a bookmark left in a book.

## What's blocked / waiting on you

- Nothing blocked. Please review the new Amharic text (`today.*`).
- No migration today: nothing to run on staging after merging; the web and API just redeploy (Render "Manual Deploy").

## What I plan to do next

- mapped to Roadmap: Week 5, Day 22: business cards for each business (EV: units by stage, money in open shipments; drinks and SACCO: what their modules allow today) and Ethiopian calendar dates next to Gregorian ones.
- mapped to PRD: "Business cards", principle 8 (one owner view), the dates rule in API §1 (`etDate`).

## Checks run today

- Migrations: all 21 apply, undo and reapply (none new).
- Typecheck clean (all packages).
- 19 shared tests and 229 API tests pass (8 new in `apps/api/test/dashboard.test.ts`).
- Browser tests: 33/33 pass (new: `e2e/week5-today.spec.ts`; `tasks.spec.ts`, `sign-in.spec.ts` updated for the new headings).
- Locale keys match between English and Amharic. Web build: 238 kB gzipped (was 236 kB).

## Files changed today

- `packages/shared/src/dashboard.ts` (new): Today and Money today shapes; `units.ts`: `unitCountsQuerySchema`; `index.ts`.
- `apps/api/src/routes/dashboard.ts` (new): `/dashboard/today`, `/dashboard/money`; `units.ts`: `?locationId=` on the summary; `app.ts`: wiring.
- `apps/api/test/dashboard.test.ts` (new).
- `apps/web/src/features/dashboard/TodayPage.tsx`: Where I am, Waiting for me, Due and overdue, Money today, Bajajs by location.
- `apps/web/src/lib/where-i-am.ts` (new); `lib/api.ts`: `getToday`, `getMoneyToday`, `getUnitCounts(…, locationId)`.
- `apps/web/src/locales/en.json`, `am.json`: new `today.*` text (old "My tasks" text removed).
- `e2e/week5-today.spec.ts` (new); `e2e/tasks.spec.ts`, `e2e/sign-in.spec.ts` updated.
- Docs: the three approved edits above; `context/STATE.md` rewritten.
