## Day Summary — Day 22 (Week 5): business cards on Today, and Ethiopian dates next to Gregorian ones

- What I worked on today
  - Today the bottom of the Today screen became **one card per business**. Each card shows:
    - the business's own figures: open escalations, overdue tasks, documents expiring soon, setup checklist progress (until it's complete), and **money this week** (Monday to today, in birr; people who can't see money see only their own entries);
    - for Sanpolo EV, where shipments and bajajs are switched on: **active shipments per stage** ("At Modjo: 3"), the **money in open orders** per currency ("2,000 USD", shown only to people who can see money), and the **bajajs** in stock, at dealers and sold. The separate Bajajs card moved into the EV card.
  - Each figure is a link to the right page. "Where I am" narrows the cards too.
  - **Ethiopian dates now appear next to Gregorian ones** on the important dates: today's date at the top of Today ("Fri, 18 Dec 2026 · Tahsas 9, 2019"), due dates, money days, stage dates on shipments, and document expiry dates. They show in both languages ("ታኅሣሥ 9 ቀን 2019" in Amharic). The converter is our own small module with no new library, as the Architecture doc says. The API adds `etDate` to the Today and business-card answers.
  - Separately, the CI fix from yesterday (PR #31) works: the merge deployed to staging automatically.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | `GET /dashboard/businesses`: one card per business | API §3 (updated today); PRD "Business cards" | ✅ Done |
| 2 | Common figures: escalations, overdue tasks, money this week, setup, documents | PRD "Business cards", CHK-1 (progress on the dashboard) | ✅ Done |
| 3 | EV figures: shipments per stage, money in open orders, bajajs per status | PRD "Business cards" (EV) | ✅ Done (dealer balances, warranty cases: with their modules) |
| 4 | Drinks and SACCO PRD figures (cases, empties, credit, reports, board meeting) | PRD "Business cards" | ⏸ With their modules (later) |
| 5 | Ethiopian calendar converter (shared, no library) + tests | Architecture "Ethiopian calendar"; PRD "Calendar" | ✅ Done |
| 6 | Both calendars on important dates, in both languages | PRD "Calendar: Ethiopian shown alongside Gregorian"; Architecture "dates shown in both calendars where useful" | ✅ Done |
| 7 | `etDate` in API responses | API §1 "Dates" | ✅ Done (Today, business cards) |

## Decisions made (with your input)

- **Card figures:** common figures on every card, plus EV extras (shipments per stage, bajajs, money in open orders). The other PRD figures come with their modules.
- **Placement:** the cards replace the "Your businesses" list on Today; the Bajajs card moved into the EV card.
- **Ethiopian dates:** important dates only (Today's date, due dates, money days, stage dates, expiry dates), in both languages. Other dates (note times, order dates, history) stay Gregorian.
- **Where the Ethiopian date comes from:** a shared converter used by both the screens and the API; the API adds `etDate` to `/dashboard/today` and `/dashboard/businesses`.
- **Smaller choices, following existing patterns:**
  - purchase orders have no saved exchange rate, so money in open orders is shown per currency, not converted to birr (part of the approved doc wording);
  - the week starts on Monday (Addis Ababa date), as written in the approved doc line;
  - "overdue tasks" counts the same way as Today: every task for the owner, one's own for others;
  - the Gregorian part of a date keeps the phone's usual format; only the Ethiopian part follows the app's language;
  - a business card's figures load in one request for all businesses.

### Design doc changes

Approved by you today ("Approve"), in **Docs/Owners_Business_Helper_API_Documentation.md**:

- **§3 `/dashboard/businesses` row**: "| GET | `/dashboard/businesses` | One summary card per business (figures depend on the modules switched on): open escalations, overdue tasks, money this week (Monday to today, in ETB; own entries without money visibility), setup checklist progress, documents expiring within 30 days, and `etDate` for today. With pipelines on: active shipments per current stage, and money tied up in their open purchase orders (per currency, shown only to people who can see money). With units on: units per status. `?businessId=` and `?locationId=` filter it as on `/dashboard/today` (a location also narrows money and units to that location) |". Reason: your choices of card figures.

## What each thing does, explained simply

- **What I did:** Each business now has a small summary card on the owner's first page, and important dates show the Ethiopian date too.
- **Why I did it:** The owner should see how every business is doing without opening each one. People in Ethiopia think in the Ethiopian calendar.
- **Tools/files I touched:**
  - the shared package (code both the server and the screens use), which got the date converter;
  - the API (the part of the app on the server that answers the phone app's questions), with a new "business cards" answer;
  - the Today page and other screens with dates, the Amharic and English text, and the tests.
- **How it helps the project:** It completes the PRD's owner dashboard picture (Today + business cards) for everything built so far.
- **Baby-version explanation:**
  - Imagine the owner has three shops. Until today, the Today page only listed their names, like three doors with name plates.
  - Now each door has a **small whiteboard** next to it: "2 problems waiting, 1 job late, this week in 45,000 / out 12,000 birr". The bajaj shop's board also shows how many shipments are at each stop on the road from China, how much money is still sitting in unpaid orders, and how many bajajs are in the yard.
  - The **Ethiopian calendar converter** is like a **two-sided wall calendar**: one side shows December 18, the other Tahsas 9. We built the calendar ourselves instead of buying one (no new library), using a well-known counting method: number every day since long ago, then count months of 30 days plus the short 13th month, Pagume.
  - We checked the calendar against dates everyone knows: Ethiopian New Year on Meskerem 1, Christmas (Genna) on Tahsas 28 or 29, and the battle of Adwa on Yekatit 23, 1888.

## What's blocked / waiting on you

- Nothing blocked. Please review the new Amharic text (`today.card.*`) and the Amharic month names.
- No migration today: after merging, CI now deploys staging by itself (fixed by PR #31).

## What I plan to do next

- mapped to Roadmap: Week 5, Day 23: in-app notifications (a bell with unread count, live delivery over the WebSocket, mark read, follow/unfollow records).
- mapped to PRD: ACT-3 (notifications), "Alerts" (in-app); API §10 `/notifications`, followers.

## Checks run today

- Typecheck clean (all packages).
- 23 shared tests (4 new: Ethiopian calendar, including a 10-year round trip) and 232 API tests (3 new business-card tests in `dashboard.test.ts`) pass.
- Browser tests: 34/34 pass. New: business cards and both calendars in `e2e/week5-today.spec.ts`. Updated `members`, `sign-in` and `tasks` specs, because the cards contain their own small lists and the word "overdue".
- Locale keys match. Web build: 240 kB gzipped (was 238 kB).
- CI on `main` after PR #31: check ✅, deploy-staging ✅.

## Files changed today

- `packages/shared/src/ethiopian.ts` (new) + `ethiopian.test.ts`; `dashboard.ts` (business cards, `etDate`); `index.ts`.
- `apps/api/src/routes/dashboard.ts`: `/dashboard/businesses`; `etDate` on `/dashboard/today`.
- `apps/api/test/dashboard.test.ts`: business cards; clean-up order fixed.
- `apps/web/src/lib/dates.ts` (new): both calendars; `lib/api.ts`: `getBusinessCards`.
- `apps/web/src/features/dashboard/TodayPage.tsx`: business cards (Bajajs inside), date line.
- Both-calendar dates in `tasks/common.tsx`, `money/MoneyPage.tsx`, `money/MoneyEntryPage.tsx`, `shipments/ShipmentPage.tsx`, `ShipmentsPage.tsx`, `SharedShipments.tsx`, `documents/DocumentsPage.tsx`.
- `en.json`/`am.json`: `today.card.*`.
- `e2e/week5-today.spec.ts`; `members.spec.ts`, `sign-in.spec.ts`, `tasks.spec.ts` updated.
- Docs: the approved edit above; `context/STATE.md` rewritten.
