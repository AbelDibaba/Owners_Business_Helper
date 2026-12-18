# Week Summary — Week 3 (Days 11–15): Money, quick log, contacts, documents, notes

**Roadmap goal:** "Money log: in/out per business and location, channels, categories, duplicate check · Quick log: text, amount, photo; convert to task, money entry or escalation · Contacts · Documents: upload photos and PDFs to any record, expiry dates · Notes and decisions on any record."
**Done when:** "the owner can record a day's money for each business and attach a receipt photo in under 30 seconds."
**Status:** All of it is built and tested locally on a phone-sized screen (23 browser tests, 176 API tests). The timed "Done when" test passes for all three businesses, at about one second each. Staging has Days 11–13. Days 14–15 need their migrations and an API redeploy after merging, and then a by-hand check on your phone.

## The chain of days

**Day 11 — Money log** ([summary_day11.md](summary_day11.md), PR #20)
- **Took from Week 2:** businesses, roles with money visibility, the module on/off rule, the activity feed.
- **Built:**
  - money in and out (ETB, USD, CNY with a rate);
  - channels, categories editable per business, and locations;
  - the duplicate warning with "save anyway";
  - day totals;
  - staff record sales but see only their own entries.
- **Handed on:** money entries that photos, contacts and quick logs could attach to.

**Day 12 — Documents and receipt photos** ([summary_day12.md](summary_day12.md), PR #21)
- **Took:** money entries, escalations, tasks.
- **Built:**
  - private file storage (Cloudflare R2 on staging, SeaweedFS locally and in CI);
  - signed upload and download links;
  - photos shrunk on the phone;
  - receipts on money entries, files on escalations, tasks and businesses;
  - expiry dates and an "Expiring soon" list;
  - files follow their record.
- **Handed on:** an upload flow any new record can reuse, and the receipt photo needed for the "Done when".

**Day 13 — Contacts** ([summary_day13.md](summary_day13.md), PR #22)
- **Took:** lists (from money categories), files, money entries.
- **Built:**
  - a phone book per business and a private General one;
  - editable contact types;
  - one-tap Call and Telegram;
  - the phone duplicate warning;
  - "Paid to / Received from" on money;
  - money and files on a contact's page.
- **Handed on:** contacts to name in quick logs and decisions.

**Day 14 — Quick log and convert** ([summary_day14.md](summary_day14.md), PR #23)
- **Took:** money, tasks, escalations, contacts, files.
- **Built:**
  - a scribble pad (text, amount, contact, photos) with a "waiting" list and a Today line;
  - "Turn into" a task, money entry or escalation: the form opens filled in, and saving creates the record, moves the photos and links the two in one step, under the new record's own rules.
- **Handed on:** the shared create steps (`createTaskIn` and the others), and quick logs stored as notes.

**Day 15 — Notes and decisions** ([summary_day15.md](summary_day15.md))
- **Took:** the `note` table (shared with quick logs), contacts, records.
- **Built:**
  - notes on money entries, tasks, escalations and contacts that follow their record;
  - decisions (what, with whom, when) and the Decisions page;
  - notes in each record's history;
  - the timed Week 3 check.
- **Hands on to Week 4:** every record now carries files, notes and history. Week 4's shipments and units will reuse all three.

## Decisions this week (one line each)

- Week 3 order: money · documents · contacts · quick log · notes (documents early so the receipt photo is ready).
- Recording money needs only `money.create`. Without money visibility a person sees only their own entries and totals.
- Duplicate money: same business, day, direction, amount and currency (plus the related record) → a warning, with "save anyway".
- Money categories: starter lists per template, edited by the owner.
- Files: AWS S3 SDK, with R2 on staging and SeaweedFS locally and in CI (MinIO images are no longer published). The row is saved only after the upload is complete.
- Files and notes follow their record. Attaching needs documents.create or the record's own create right.
- Expiry: dates and an "Expiring soon" list now; reminders in Week 5.
- Contacts: one per business or in General. Types come from one editable starter list. A repeated phone asks first.
- Quick log: notes.create to write. The amount is shown to people with money visibility and to the author. Photos are for business quick logs only and move on convert. The author or notes.edit may edit, archive or convert it.
- Convert opens a prefilled form and does everything in one step. A General quick log can pick a business.
- Notes: the author or notes.edit may change them. Escalation decisions stay separate from the decision log.

## Doc changes this week

All approved; the exact wording is in each daily summary.
- **API §13:**
  - the money row (Day 11);
  - the Attachments paragraph (Day 12);
  - the notes paragraph (Day 15).
- **API §6 and §1:**
  - documents details (Day 12);
  - Contacts row and DUPLICATE_SUSPECTED (Day 13);
  - Quick log (Day 14).
- **Database Design:**
  - SeaweedFS wording and `document` notes (Day 12);
  - the Quick log bullet (Day 14).

## Open items carried into Week 4

- **Staging:** merge Days 14–15, migrate, redeploy, then do the "Done when" by hand on your phone. CI secrets would automate the deploy.
- **Settings hardening:** trim line breaks from env settings (`config.ts`).
- **Later features:**
  - expiry reminders (Week 5);
  - cleanup of unfinished uploads;
  - files in General;
  - converting quick logs into units (Week 4);
  - General contacts in the money form's list;
  - editing General contact types in the app;
  - contacts on escalations and tasks.
- **Money later:** daily closing and approval rules (P2), `/dashboard/money` (Week 5), location limits.
- **Amharic review**, **security items** (inactivity sign-out, rate limit) and **housekeeping**, as before.

## What the week did, explained simply

Imagine the three shops from Week 2 are now open for business.
- **Monday (Day 11):** we gave each shop a **cash book**. Staff write every birr in and out. A clerk writes sales but only sees their own lines, never the shop's totals. If you write the same line twice, the book asks "are you sure?".
- **Tuesday (Day 12):** we added a **locked filing cabinet** and a stapler. Receipts are photographed and stapled to their cash-book line. Licences go in the cabinet with their expiry date written on the front.
- **Wednesday (Day 13):** we put a **card box of business cards** on each counter (drivers, suppliers, shops), each with a call button. The box warns you when a phone number is already there.
- **Thursday (Day 14):** we put a **notepad by the till** for anything that doesn't fit a book. Later a manager copies each note neatly into the right book, the receipt moves with it, and the note says where it went.
- **Friday (Day 15):** every folder got a **pad of sticky notes**, and the owner got a **Decision book**: what was agreed, with whom and when. Then we timed the main promise: writing a day's sales with a receipt photo takes far less than 30 seconds in every shop.
