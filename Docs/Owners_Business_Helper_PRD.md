# Owner Business Helper – Product Requirements Document

Dec 14, 2026 · @abel

## Overview

Owner Business Helper is a single web app that lets one owner run several different businesses in Ethiopia without following every detail himself. Managers and staff record what matters, and the owner sees decisions, money, risks and deadlines in one place.

**Problem.** The owner runs three very different businesses: an EV bajaj (Sanpolo) import and sales business working between China, Modjo and a showroom in Hawassa; a soft drink distributorship that buys from plants and supplies shops using hired transport; and one or more SACCOs with their own managers and boards. Today, information reaches him through calls, Telegram and paper. Things get missed, money is tied up without him knowing, and he must be physically present to stay in control.

**Vision.** One place where he opens the app each morning, on a laptop or in his phone's browser, and sees what needs him today, across all businesses, and can act on it in a tap.

**Goals**

- Give the owner a daily view of cash, approvals, overdue items and deadlines across all businesses
- Let managers escalate only what concerns the owner, instead of the owner chasing everything
- Track the few operational flows where money leaks: EV shipments and landed cost, dealer stock and commissions, soft drink stock, empties, transport costs and shop credit
- Let the owner add a new business, or change how one runs, without new software development

**Non-goals**

- Replacing the SACCO core banking system (member accounts, loans, savings stay there)
- Full accounting, payroll or tax filing (the accountant's tools remain; the app exports data to them)
- A customer-facing app for SACCO members, shops or EV buyers

## Users and roles

Roles are assigned per business, not system-wide: one person can be a manager in one business and a viewer in another. Every role other than Owner is optional: the owner can do any role's work himself, and adds people only where he wants to delegate. In owner-run businesses (EV, soft drinks today) he may be the only user.

| Role | Who | Main jobs in the app |
| --- | --- | --- |
| Owner | The business owner | Sees all businesses, approves, assigns tasks, adds businesses and users, sets rules |
| Manager | SACCO manager; future managers in EV or drinks | Sends escalations and periodic reports, updates operations of their business, completes tasks |
| Staff | Showroom sales, warehouse keeper, store clerk, SACCO officers | Records daily entries assigned to them (sales, stock, deliveries, cash) |
| Board member | SACCO board | Views board meetings, decisions and agreed reports for that SACCO |
| Assistant | Owner's secretary (optional) | Manages calendar, contacts, documents and reminders; no money data unless allowed |
| Accountant | Internal or external (optional) | Views and corrects money records, exports reports |
| Dealer / agent (later phase) | Commission agents and exclusive Sanpolo dealers | Reports units sold and views their own stock and commission statements |

People the app tracks but who do not log in: Chinese suppliers, clearing agents, hired truck owners and drivers, shops, EV customers, and SACCO members named in escalations. The owner or his staff enter their information on their behalf, and the owner can later give any of them limited access to update their own part.

**Permission rules**

- Every record belongs to one business (or to the owner's General space); users see only businesses they are members of
- Money visibility is a separate permission, so a staff member can record sales without seeing totals
- Only the owner can add businesses, users, roles and approval rules (this can later be delegated); he decides per business and per module who else may enter data
- Nothing is permanently deleted: records are archived with who did it and when

## Core design principles

Nothing in the app is hard-coded for "SACCO", "EV" or "soft drinks": each is a business configured from shared building blocks, so a new sector needs setup, not development.

**Owner first.** The system is built for the owner, not for the outside parties he works with. Clearing agents, Chinese suppliers, transporters, shops and most dealers do not need to use it: the owner, or a staff member he assigns, records what they report (a stage reached, a price agreed, a payment made). Every record therefore keeps two separate things: who entered it, and the outside party it concerns. The owner can enter or correct anything himself from one quick "Add" button, and can hand any kind of entry to a staff member later without changing the workflow. If he wishes, he can also give an outside party, such as the clearing agent, limited access to update their own part, and withdraw it at any time.

1. **Business as configuration.** The owner can add, pause, close or archive a business at any time. Each has a sector, registration details, branches/locations, a status (being registered, active, paused, closed) and a run mode (managed or owner-run). Run mode can change later, for example when the EV business hires a manager.
2. **Shared building blocks.** Every business can switch on any of: escalations, tasks, periodic reports, money log, calendar, contacts, documents, notes, stock, tracked units, pipelines (staged flows), partners (dealers, transporters) and credit/receivables.
3. **Configurable pipelines.** Any staged process is a list of stages the owner can edit: EV shipment stages, dealer onboarding, new-company registration, SACCO loan escalation. When the real process is learned, the stages change, not the code.
4. **Custom fields and categories.** Each business adds its own fields (chassis number, crate type, member number), money categories, report fields and approval thresholds.
5. **Templates.** A new business starts from a template (Structured organization, Distribution, Import and sales, Blank) that switches on the right blocks and ships a setup checklist. The owner can save any business setup as a new template.
6. **Escalate, don't duplicate.** Where a business already has its own system (SACCO core banking), the app takes summaries and escalations only, never a copy of the data.
7. **Multiple branches.** Locations (Modjo, Hawassa, warehouses, future branches) are a list per business; stock and staff belong to a location, so a second showroom is a setting.
8. **One owner view.** However many businesses exist, the owner's dashboard combines them and can filter by business or location.
9. **Flexible, not forced.** The businesses are partly unstructured, and their processes change. Required fields are kept to the minimum (usually a title, an amount or a date); every other field, step and document is optional and can be filled in later. Stages can be skipped or recorded out of order, a record can switch to a different pipeline, and items can be created without the earlier steps (for example, units added to stock with no purchase order). A free "quick log" entry (text, amount, photo, linked business) captures anything that does not fit a form yet, and can be turned into a proper record later. The app may warn about missing information, but never blocks the owner from saving.

## Business workflows

These workflows are the starting configuration for the current three businesses. They are based on research and assumptions, not interviews with the owner; items marked (assumption) must be confirmed.

### EV bajaj sourcing and sales (Sanpolo)

Owner-run today, and flexible: how bajajs are sourced can change from one batch to the next. The owner may import them himself from China (clearing at Modjo), or buy them from a Chinese company that assembles them in Ethiopia and delivers locally, or mix both. He sells from one showroom in Hawassa, with warehouse, maintenance and dealers around it. The app must not force one path: every batch records its sourcing type, and only the steps that apply are shown.

| Step | Imported from China | Bought from a local assembler in Ethiopia |
| --- | --- | --- |
| Sourcing | Yes | Yes |
| Payment and foreign currency | Yes | No (local payment in Birr) |
| Shipment pipeline | Full import stages | Short pipeline (Ordered → Ready at assembler → Delivered) or none |
| Landed cost | Purchase, freight, duty, clearing, transport, storage | Purchase price plus transport and any other costs |
| Unit tracking, sales, dealers, after-sales | Yes | Yes (warranty claims go to the assembler) |

1. **Sourcing.** Record suppliers (Chinese exporter, local assembler, or individual), quotations or proforma invoices, agreed price per model, quantity and expected ready date. Each order has a sourcing type (import, local purchase, other), which decides the steps and pipeline offered. Bajajs can also be added directly to stock with no order at all.
2. **Payment and foreign currency (imports only).** Track bank permit / LC or other payment arrangement, deposit and balance payments, and their status (assumption: method to confirm).
3. **Shipment pipeline (imports; optional for local purchases).** Each import order moves through editable stages: In production → Shipped from China → At Djibouti → In transit → At Modjo → Customs declared → Duties paid → Released → Delivered to warehouse. The owner or his assigned staff member updates each stage as news arrives (by phone call, Telegram or a visit to Modjo); the clearing agent is recorded as a contact and updates stages directly only if the owner gives access. Each stage has a date, the outside party involved, documents (bill of lading, commercial invoice, packing list, customs declaration) and deadlines such as free storage days.
4. **Landed cost.** All costs of a batch, whatever its source, (purchase, freight, insurance, port, duty, clearing agent, transport, storage) are allocated to units to give a true cost per bajaj. Tax rates are settings, because EV import rules change ([IEA](https://www.iea.org/policies/25979), [trade.gov](https://www.trade.gov/index.php/country-commercial-guides/ethiopia-import-tariffs)).
5. **Unit tracking.** Each bajaj is recorded by model, chassis, motor and battery number, with a location (warehouse, Hawassa showroom, at dealer, sold) and status.
6. **Showroom sales.** Cash sale, installment, or bank/MFI-financed sale (assumption). Captures customer, price, payments received, balance, plate and registration paperwork, and delivery date.
7. **Dealers and agents.** Two arrangement types, both configurable:
   - *Commission agent*: sells on the owner's behalf, earns a fixed or percentage commission per unit
   - *Exclusive dealer*: independent seller of only Sanpolo products under special terms (dealer price, targets, credit limit, or units on consignment) The app tracks units issued to each dealer, units reported sold, money owed both ways, commission statements and performance.
8. **Spare parts and warehouse.** Parts stock per location, reorder levels, parts issued to service or sold.
9. **After-sales and maintenance.** Service visits, warranty claims (with claim to the Chinese supplier where relevant), battery issues and parts used, linked to the unit's chassis number.

### Soft drink distribution

Owner-run today. The distributor buys bulk volume from bottling plants and supplies smaller shops across cities and towns. **The business owns no vehicles**: all transport is hired from truck owners or drivers at negotiated prices.

1. **Plant orders.** Order or allocation per plant, products and cases, prepayment and receipts, pickup date. Plant targets, promotions and price lists are stored per plant (assumption: payment terms to confirm). As a reference, MOHA lists 6,000 cases of Pepsi bottles, a 200 m² store and one heavy plus two medium trucks among its distributor criteria ([MOHA FAQ](https://mohasoftdrinks.com/frequently-asked-questions-faq/)); whether hired trucks satisfy the plant must be confirmed.
2. **Hired transport.** A list of transport providers (owner, driver, phone, truck plate, capacity). Each trip records route or destination, cases loaded, negotiated price (per trip, per case or per km), advance paid, balance and payment status. The app shows cost per case delivered and compares providers.
3. **Empties and crates.** Bottles and crates are tracked as an asset: empties sent out, returned, broken or lost, per shop and per trip, with deposits held and owed. Empties returned to the plant are matched against new orders.
4. **Warehouse stock.** Cases by product and size per store: received from plant, dispatched, returned, damaged, expired.
5. **Deliveries and sales to shops.** Each delivery lists the shop, products, cases, price, empties exchanged, amount paid (cash, bank, telebirr) and balance on credit. The trip closes with a reconciliation: loaded = delivered + returned, and cash collected = sales paid.
6. **Shop credit.** Credit limit per shop, balances, due dates and follow-ups; large or overdue balances become escalations.

### SACCOs

Managed, structured organizations with managers, staff and a board. The app does not hold member accounts; the SACCO's own system remains the record.

1. **Periodic reports.** Managers submit a weekly or monthly summary with fields the owner chooses, such as members, total savings, share capital, loans disbursed, loans overdue (count and amount), cash and liquidity, and key issues.
2. **Escalations.** Large loan requests needing approval, serious arrears, fraud or staff issues, audit findings and regulatory letters, each with owner decision and follow-up.
3. **Governance.** Board and general assembly calendar, agendas, minutes, resolutions and action items assigned to people.
4. **Compliance calendar.** Reports and audits due to cooperative authorities. Requirements are configurable because the rules are changing: the National Bank is moving to supervise SACCOs and a new cooperatives proclamation allows SACCO investments ([Capital](https://capitalethiopia.com/2026/03/29/nbe-moves-to-regulate-saccos-pension-funds/), [Capital](https://capitalethiopia.com/2026/10/25/cooperatives-prepare-to-enter-investment-sector-under-new-proclamation/)).
5. **Investment projects (optional).** If a SACCO invests, each project is tracked as a pipeline with budget and status.

### New business or new company

Adding a business starts a setup checklist from its template, for example: trade name and registration, TIN, trade license, bank account, premises lease, insurance, sector permits, first staff hired. A new business starts in "being registered" status unless the owner marks it as already operating; the owner switches it to active when ready.

## Functional requirements

Requirements are grouped by module; P1 is the first release, P2 and P3 follow (see Release phases). The database design, architecture and API are in separate documents: `Database_Design.md`, `Architecture.md` and `API_Documentation.md`.

| ID | Module | Requirement | Priority |
| --- | --- | --- | --- |
| BUS-1 | Businesses | Owner can create a business from a template, with sector, locations, run mode and status | P1 |
| BUS-2 | Businesses | Owner can switch modules on or off, add custom fields, categories, report fields and approval thresholds per business | P1 |
| BUS-3 | Businesses | Owner can pause, close or archive a business; its history stays readable | P1 |
| USR-1 | Users | Owner can invite users by phone number and assign a role per business, including custom roles | P1 |
| USR-2 | Users | Money visibility is a separate permission per user and business | P1 |
| ESC-1 | Escalations | Any member can raise an item with business, type (approval, problem, big debtor, information), title, amount, priority and attachments | P1 |
| ESC-2 | Escalations | Owner can approve, reject, comment, or convert to a task in one tap; the sender is notified | P1 |
| ESC-3 | Escalations | Approval thresholds route items automatically (e.g. expense above a set amount needs owner approval) | P2 |
| TSK-1 | Tasks | Create tasks with business, assignee, due date and priority; assignee updates status | P1 |
| TSK-2 | Tasks | Recurring tasks (weekly stock count, monthly SACCO report) | P2 |
| RPT-1 | Periodic reports | Owner defines report forms per business (fields, frequency); managers submit; missed submissions alert the owner | P1 |
| MNY-1 | Money log | Record money in and out per business and location, by category and channel (cash, bank, telebirr) | P1 |
| MNY-2 | Money log | Daily closing per business showing opening balance, in, out and closing | P2 |
| CAL-1 | Calendar | Meetings, deadlines, renewals and tax dates with reminders; shows Ethiopian and Gregorian dates | P1 |
| CON-1 | Contacts | Suppliers, clearing agents, transporters, dealers, officials and key customers, linked to records | P1 |
| DOC-1 | Documents | Upload licenses, contracts, customs papers and minutes, with expiry dates that create reminders | P1 |
| NOT-1 | Notes | Decision log: what was agreed, with whom, when, linked to a business or contact | P1 |
| PIP-1 | Pipelines | Owner defines staged flows (stages, required documents, who updates each stage: the owner or an assigned staff member); records move through stages with dates | P1 |
| PIP-2 | Pipelines | Alerts when a record stays in a stage longer than its set limit (e.g. goods at Modjo beyond free days) | P2 |
| UNT-1 | Tracked units | Record individual items by serial numbers (chassis, motor, battery) with location and status history | P1 |
| COST-1 | Landed cost | Collect all costs of a shipment and allocate them to its units by value or by count | P2 |
| STK-1 | Stock | Stock per product per location with receipts, dispatches, returns, damage and reorder levels | P2 |
| EMP-1 | Empties | Track returnable bottles and crates and deposits per shop, trip and plant | P2 |
| TRN-1 | Hired transport | Transporter list, trips with negotiated price, advance, balance and cost per case | P2 |
| PRT-1 | Partners | Dealers and agents with agreement type (commission or exclusive), terms, units issued, sales reported and statements | P2 |
| CRD-1 | Receivables | Balances owed by shops, EV installment buyers and dealers, with due dates, follow-ups and aging | P2 |
| SVC-1 | After-sales | Service and warranty cases linked to a unit, with parts used and supplier claims | P3 |
| PRT-2 | Partner access | Dealers log in to see their stock and statements and report sales | P3 |
| CHK-1 | Setup checklists | New business checklists from templates, with progress shown on the dashboard | P1 |

### Activity visibility and simultaneous entries

When several people can update the same record (for example, the owner and the clearing agent on one shipment), everyone involved sees who is working on it, and no entry silently overwrites another.

**Who is working on what**

| ID | Requirement | Priority |
| --- | --- | --- |
| ACT-1 | Each record (shipment, unit, trip, escalation) shows an activity feed: every entry, by whom, when, and the information source | P1 |
| ACT-2 | While someone has a record open for editing, others see a live label such as "Clearing agent is updating this shipment now" | P1 |
| ACT-3 | When an outside party or staff member enters information on a record, the owner and the record's followers are notified (e.g. "Clearing agent recorded Customs declared for shipment SH-012") | P1 |
| ACT-4 | The owner can follow or unfollow any record, and choose per business which entries notify him (all, outside parties only, or none) | P2 |

**Conflict rules**

| ID | Rule | Priority |
| --- | --- | --- |
| CNF-1 | Stage changes are saved as separate events (stage, date, entered by, source), not as an overwritten status field, so two entries never erase each other | P1 |
| CNF-2 | First save wins. If a stage or event was already recorded for the same record, the second person sees the existing entry before saving and chooses: confirm it, correct it, or cancel | P1 |
| CNF-3 | For ordinary fields (costs, dates, notes), if the record changed after the person opened it, saving shows both versions side by side; the person keeps one or combines them. Nothing is overwritten without this step | P1 |
| CNF-4 | The owner's decision is final: he can correct or reverse any entry by anyone; the original stays in the history | P1 |
| CNF-5 | Optional per business and per user: entries by outside parties are marked "pending confirmation" until the owner or assigned staff approve them | P2 |
| CNF-6 | Money entries are checked for duplicates (same record, same amount, same day); a likely duplicate needs an explicit "save anyway" | P1 |
| CNF-7 | Entries made offline are checked against the same rules when they sync; any conflict appears to the person who made the entry, and to the owner if unresolved | P2 |

**Example.** At 10:02 the clearing agent records "At Modjo" for a shipment. The owner, told by phone, opens the same shipment and sees the label that the agent is updating it. At 10:03 he saves "At Modjo" too and is shown the agent's entry: he taps Confirm, so no duplicate is created and the entry is marked confirmed by the owner. He also received a notification of the agent's entry.

## Owner dashboard, alerts and reports

The owner's home screen answers one question in under a minute: what needs me today?

**Today screen**

- Waiting for me: approvals and escalations, newest and most urgent first
- Due and overdue: tasks, follow-ups, deadlines, renewals and reports not submitted
- Money today: in, out and balance per business, with cash, bank and telebirr split
- Where I am: items for the location he is at or travelling to (Modjo, Hawassa, SACCO office)

**Business cards** (one per business, tap to open)

- EV: units by stage (ordered, in transit, at Modjo, in stock, at dealers, sold), money tied up in open shipments, dealer balances, open warranty cases
- Soft drinks: cases bought vs delivered this week, transport cost per case, shop credit outstanding, empties outstanding, low stock
- SACCO: latest report figures with change from last period, open escalations, next board meeting

**Alerts** (in-app notifications and email, with Telegram or SMS as an option; phone push notifications come with the mobile app)

- New approval request or urgent escalation
- A shipment stays in a stage past its limit, or free storage days are about to end
- A shop, dealer or installment buyer passes their due date or credit limit
- A manager misses a periodic report
- A document or license expires within a set number of days
- Stock below reorder level

**Reports**

- Weekly owner summary (sent automatically): money per business, approvals made, collections progress, tasks done and overdue, next week's deadlines
- Per-business reports: shipment and landed cost report, dealer statements, transport cost report, empties report, receivables aging, SACCO trend report
- Export to Excel and PDF for the accountant

## Non-functional requirements

The first release is a responsive web app that runs in any modern browser on laptops and phones, works over a weak connection, and supports Amharic and English. Native mobile apps follow in a later phase on the same backend.

| Area | Requirement |
| --- | --- |
| Platform | Responsive web app for all users (desktop and mobile browsers); native Android and iOS apps later, using the same backend and APIs |
| Connectivity | Lightweight pages and small data use; unsent entries kept in the browser if the connection drops (Modjo, warehouses, rural routes); full offline entry comes with the mobile app |
| Language | Amharic and English, switchable per user; Afaan Oromo as a later option |
| Calendar | Ethiopian calendar shown alongside Gregorian; Ethiopian fiscal year for reports |
| Currency | Ethiopian Birr by default; USD and CNY for import costs, with the exchange rate stored per transaction |
| Payments | Record cash, bank transfer, telebirr and CBE Birr; direct payment integration is a later phase |
| Security | Phone number login with one-time code; automatic sign-out on shared computers; PIN or fingerprint with the mobile app; role and business permissions enforced on the server |
| Audit | Every change records who entered it, when, the old value and the information source (e.g. owner, staff, or clearing agent by phone); archived, not deleted |
| Data ownership | Data exportable at any time; daily backups; hosting choice to respect Ethiopian data rules (to confirm) |
| Performance | Today screen loads in under 3 seconds on 3G |
| Usability | Most daily entries in under 30 seconds; large buttons; photos of receipts accepted as attachments |

## Data model overview

All records hang off a Business, and business-specific detail lives in configuration and custom fields, not in separate tables per sector.

| Entity | Belongs to | Key fields |
| --- | --- | --- |
| Business | Owner | Name, sector, template, run mode, status, registration details, settings (modules, thresholds) |
| Location | Business | Name, type (showroom, warehouse, office, store), town |
| Membership | User + Business | Role, money visibility, locations allowed |
| Contact | Business or General | Type (supplier, agent, transporter, dealer, shop, customer, official), phone, notes |
| Escalation | Business | Type, title, amount, priority, status, decision, attachments |
| Task | Business or General | Assignee, due date, status, linked record |
| Report form / Report | Business | Fields and frequency / submitted values and period |
| Money entry | Business + Location | Direction, amount, currency, rate, channel, category, linked record |
| Pipeline / Stage / Pipeline record | Business | Stage list and limits / record's current stage, stage history, documents |
| Unit | Business + Location | Product, serial numbers, status, landed cost, customer or dealer |
| Product / Stock movement | Business + Location | Product, size / quantity, type (receipt, dispatch, return, damage), linked trip or order |
| Empties ledger | Business | Shop, trip or plant, bottles and crates out and in, deposit |
| Trip | Business | Transporter, route, cases, agreed price, advance, balance |
| Agreement | Business + Contact | Type (commission, exclusive dealer, transport rate), terms, start and end |
| Receivable | Business + Contact | Amount, due date, payments, aging, follow-ups |
| Document | Any record | File, type, expiry date |
| Calendar event | Business or General | Date (both calendars), reminder, attendees |
| Audit entry | Any record | User, time, change |
| Template | Owner | Modules, fields, pipelines, checklists |

## Release phases

The first release (P1) delivers the owner's helper for all businesses; business-specific operations follow once the real workflows are confirmed.

```mermaid
flowchart LR
    D["<b>0 Discovery</b><br/>Meet owner and staff<br/>Confirm workflows<br/>Answer open questions<br/>Set up templates"]
    P1["<b>P1 Core helper</b><br/>Businesses and roles<br/>Escalations, tasks<br/>Reports, money log<br/>Calendar, documents<br/>Pipelines, units"]
    P2["<b>P2 Operations</b><br/>Landed cost, stock<br/>Empties<br/>Hired transport<br/>Dealers, receivables<br/>Approval rules"]
    P3["<b>P3 Mobile, partners</b><br/>Dealer logins<br/>After-sales, warranty<br/>Telebirr / bank links<br/>Telegram, SMS alerts<br/>Native mobile app"]
    D --> P1 --> P2 --> P3
```

Each phase starts when the owner has used the previous one for a few weeks and the open questions for that phase are answered. Durations are set after discovery. The native mobile app is built in P3 on the same backend, once the web app's workflows are stable.

## Success metrics

Success means the owner uses the app daily and spends less time chasing information; targets are to be set with him after the pilot.

| Metric | Target (proposed) |
| --- | --- |
| Owner opens the Today screen | 5 or more days a week |
| Escalations decided within 24 hours | 80% |
| Managers' periodic reports submitted on time | 90% |
| Overdue receivables (shops, dealers, installments) | Falling month on month after 3 months |
| Shipments with full landed cost recorded | 100% from launch of P2 |
| Soft drink trips reconciled (cases and cash) | 95% |
| New business set up without development work | Yes, for the next business added |

## Assumptions, risks and open questions

The workflows were written without access to the owner, so the first step is a short discovery round with him or his staff in Modjo, Hawassa and the SACCO.

**Risks**

- Staff do not enter data consistently: keep entries short, assign each entry to a named person, and alert the owner when it is missing
- Workflows differ from assumptions: pipelines, fields and reports are configurable, so changes need setup, not code
- Connectivity at Modjo and on routes: offline entry with sync
- Regulation changes (EV taxes, SACCO supervision): rates and compliance items are settings

**Open questions**

- [ ] EV: How are Chinese suppliers paid (LC, bank permit, other), and who handles it?
- [ ] EV: Is one clearing agent used, and what documents does the owner want to keep?
- [ ] EV: Are bajajs sold on installment or through bank/MFI financing?
- [ ] EV: What are the exact terms for commission agents and exclusive dealers (consignment or purchase, commission rate, targets)?
- [ ] Soft drinks: Which plants, and are purchases prepaid or on credit?
- [ ] Soft drinks: How is hired transport priced (per trip, per case, per km), and who negotiates and pays drivers?
- [ ] Soft drinks: How are empties and deposits handled with plants and shops today?
- [ ] SACCOs: How many, and what is the owner's role (founder, board member, investor)?
- [ ] SACCOs: Which figures does he want each week or month?
- [ ] General: Who will use the app in each business, and what does he most often lose track of today?
- [ ] General: Preferred channel for alerts (app push, Telegram, SMS) and language?
