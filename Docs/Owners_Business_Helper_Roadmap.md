# Owner Business Helper – Roadmap

Dec 15, 2026 · Companion to `PRD.md`, `Architecture.md`, `Database_Design.md` and `API_Documentation.md`

The owner gets a working first release (MVP) after **30 working days (6 weeks)**, then a new release every 2–3 weeks, with the full product, including the mobile app, in about **100 working days (5 months)**. This is faster than the earlier estimate because each release is small, the team builds with AI coding tools and ready-made components, and the risky integrations (SMS, payments, offline) move out of the first release.

## Assumptions behind the dates

- **Team:** 2 full-stack developers (React + Node.js) working full time with AI coding assistants; a tester or the developers themselves test at the end of each week
- **Design:** shadcn/ui components used as they are, no custom design system; simple screen sketches instead of full designs
- **Owner access:** the owner, or his staff in Modjo and Hawassa, answer questions within 2 working days, and he can give a 1-hour review every Friday
- **Login:** phone number + password at MVP; one-time SMS codes are added when the SMS provider is ready, so the MVP does not wait for it; until then the owner gives each new user a temporary password by hand and resets forgotten ones
- **Working days:** 5 per week; Ethiopian public holidays (Genna on Jan 7, Timket on Jan 19, Adwa on Mar 2) add a few calendar days

With **1 developer**, multiply the durations by about 1.7 (MVP in about 50 working days). With **3 developers**, the later releases can run partly in parallel, but the MVP still needs about 25 working days.

## Timeline

```mermaid
gantt
    title Owner Business Helper roadmap (working days)
    dateFormat  YYYY-MM-DD
    axisFormat  %b %d
    excludes    weekends
    section MVP
    Week 1 Setup and foundations         :m1, 2026-12-22, 5d
    Week 2 Businesses, people, escalations, tasks :m2, after m1, 5d
    Week 3 Money, quick log, contacts, documents  :m3, after m2, 5d
    Week 4 EV pipelines, units, conflicts         :m4, after m3, 5d
    Week 5 Dashboard, notifications, languages    :m5, after m4, 5d
    Week 6 Test, load real data, go live          :crit, m6, after m5, 5d
    section Releases
    R2 SACCO reports, calendar, collections       :r2, after m6, 15d
    R3 Soft drinks operations                     :r3, after r2, 15d
    R4 Dealers, after-sales, SMS, offline drafts  :r4, after r3, 15d
    R5 Native mobile app                          :r5, after r4, 25d
```

The start date (Dec 22, 2026) is an example; every date moves with the actual start.

| Release | What the owner gets | Working days | Ends on working day |
| --- | --- | --- | --- |
| **MVP** | Daily helper for all businesses + EV shipments | 30 | 30 |
| **R2** | SACCO reports, calendar and reminders, collections | 15 | 45 |
| **R3** | Soft drink operations: hired transport, stock, empties, deliveries | 15 | 60 |
| **R4** | Dealers and commissions, after-sales, landed cost, SMS and email, offline drafts | 15 | 75 |
| **R5** | Native mobile app (Android first) on the same API | 25 | 100 |

## MVP: 30 working days

**Goal:** the owner opens one app every morning, sees what needs him across all businesses, decides on escalations, assigns tasks, logs money, and follows EV batches from order to stock, whether imported or bought from a local assembler.

### Week 1 (days 1–5): Setup and foundations

- Repository (pnpm monorepo), PostgreSQL in Docker for development and Render Postgres for staging and production, dbmate migrations, Render, Cloudflare Workers (static assets), GitHub Actions pipeline
- Database migrations for the MVP tables: account, business, location, profile, role, membership, access_grant, contact, escalation, task, money_entry, note (incl. quick log), document, pipeline tables, unit, activity, notification, audit
- Row-level security policies and helper functions; audit trigger
- Login (phone + password, Better Auth), `/me`, app layout, business switcher
- Discovery calls with the owner and staff (in parallel): confirm EV flows, what he wants on his Today screen, who will use the app

**Done when:** a user can log in on staging and see their businesses.

### Week 2 (days 6–10): Businesses, people, escalations, tasks

- Create a business from a template (Import and sales, e.g. EV; Distribution, e.g. soft drinks; Structured organization, e.g. SACCO; Blank); locations; modules on/off; setup checklist
- Invite members by phone with an owner-issued temporary password, assign roles, money visibility
- Escalations: raise, inbox, one-tap decision (approve, reject, comment, convert to task)
- Tasks: create, assign, due dates, complete; "my tasks" and "overdue"

**Done when:** the owner can set up his three businesses, invite one manager, and approve an escalation from his phone.

### Week 3 (days 11–15): Money, quick log, contacts, documents

- Money log: in/out per business and location, channels (cash, bank, telebirr, CBE Birr), categories, duplicate check
- Quick log: text, amount, photo; convert to task, money entry or escalation
- Contacts: suppliers, assemblers, clearing agents, transporters, dealers, shops
- Documents: upload photos and PDFs to any record, expiry dates
- Notes and decisions on any record

**Done when:** the owner can record a day's money for each business and attach a receipt photo in under 30 seconds.

### Week 4 (days 16–20): EV pipelines, units, simultaneous entries

- Configurable pipelines and stages; ready-made "Import from China" and "Local assembler" pipelines
- Purchase orders with sourcing type; stage events (skip allowed), confirm, correct, cancel
- Conflict rules: version checks, "stage already recorded", live "someone is updating this" label (presence over the API's WebSocket)
- Outside-party access: grant the clearing agent access to one shipment
- Units: add bajajs (single or bulk, chassis/motor/battery numbers), move between warehouse, showroom and dealer, mark sold
- Activity feed on every record

**Done when:** a batch can go from order to "in stock" by either path, and two people recording the same stage get the conflict screen.

### Week 5 (days 21–25): Owner dashboard, notifications, languages

- Today screen: waiting for me, due and overdue, money today, EV batches by stage, units in stock
- Business cards for each business
- Notifications: in-app (live) and Telegram bot; follow/unfollow records
- Amharic and English; Ethiopian calendar dates next to Gregorian
- Installable PWA (home screen icon), phone-first check of every screen

**Done when:** the owner gets a Telegram message when the clearing agent records a stage, and his Today screen loads in under 3 seconds on a mobile connection.

### Week 6 (days 26–30): Test, load real data, go live

- End-to-end tests of the main flows; fixes
- Load real data with the owner's staff: contacts, current EV batches and units in stock, opening balances
- 1-hour training for the owner and each user; a short guide in Amharic
- Production release; daily check-ins during the first week of use

**Done when:** the owner uses it for real for 5 days in a row.

### Not in the MVP (moved to later releases)

| Moved | To | Why |
| --- | --- | --- |
| SMS one-time codes, SMS and email alerts | R4 (OTP as soon as the provider is ready) | Provider selection and testing in Ethiopia take time; Telegram and in-app cover alerts |
| SACCO periodic reports, calendar and reminders | R2 | SACCO managers can use escalations at first |
| Receivables, follow-ups, daily closing, approval rules | R2 | Needs the money log to be in use first |
| Soft drink trips, stock, empties, deliveries | R3 | Workflow still to be confirmed with the owner |
| Landed cost, dealers, commissions, after-sales | R4 | Builds on units and purchase orders from the MVP |
| Offline entry, exports, weekly summary email | R2–R4 | Not needed for day-one value |
| Native mobile app | R5 | The installable web app covers phones until then |

## Release 2 (days 31–45): SACCO reports, calendar, collections

- SACCO periodic report forms (owner chooses fields) and submissions, missed-report alerts, trend view
- Board and general assembly meetings, minutes and resolutions
- Calendar with reminders; document expiry reminders
- Receivables and follow-ups (installment buyers, shops, dealers), aging
- Approval rules (e.g. expenses above a set amount)
- Daily closing per business and location
- Weekly owner summary (in-app and Telegram)
- Fixes and changes from MVP use

## Release 3 (days 46–60): Soft drink operations

- Hired transport: transporters, trips, agreed price (per trip, case or km), advances and balances, cost per case
- Plant purchase orders and receipts
- Warehouse stock by product and store; low-stock alerts
- Deliveries to shops with cash/credit and empties exchanged
- Empties and deposits per shop and plant
- Trip reconciliation (cases and cash), with escalation when there is a difference

## Release 4 (days 61–75): Dealers, after-sales, integrations

- Landed cost per bajaj (all costs of a batch, allocated by value or count)
- Dealers and commission agents: agreements, units issued, statements, commissions
- After-sales: service and warranty cases, parts used, claims to supplier or assembler
- SMS (one-time codes and urgent alerts) and email notifications
- Offline drafts in the browser with sync and conflict handling
- Excel and PDF exports

## Release 5 (days 76–100): Native mobile app

- React Native (Expo) app for Android first, reusing the API, Zod schemas and much of the logic
- Push notifications, camera capture for receipts and chassis numbers, offline entry
- Play Store release; iOS if needed afterwards

## How we keep to the dates

- **Fixed time, flexible scope:** each release ends on its date; anything unfinished moves to the next release instead of delaying it
- **Friday demo** to the owner (or his staff) every week, on staging
- **One decision-maker** on the owner's side for quick answers
- **Daily deploys to staging**, production releases at the end of each release
- **No new requirements inside a running week**; they go to the next release's list

## Risks to the timeline

| Risk | Effect | What we do |
| --- | --- | --- |
| Owner or staff not reachable for discovery | Wrong workflows, rework | Build the configurable version first; confirm in Friday demos; use staff in Modjo and Hawassa |
| Staff do not enter data | MVP not used | Week 6 data loading and training; owner sees who has not entered data |
| SMS provider delays | No OTP login | Password login in MVP; OTP added when ready |
| Database and API response time from Ethiopia | Slow screens | Test regions in week 1; keep pages light |
| Scope grows during a release | Dates slip | Fixed-time releases; new items go to the next release |
