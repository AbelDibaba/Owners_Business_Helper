# Day Summary — Day 3 (Week 1), Dec 15, 2026

## What I worked on today

Day 3 finished the database tables the Roadmap lists for the MVP, and added the audit log. That covers:
- contacts, escalations, tasks, money entries, documents, notes and quick log, plus owner-editable lists;
- pipelines (shipments and their stages) and units (each bajaj);
- the activity feed and notifications;
- an automatic audit log that records every change and who made it;
- readable codes such as SH-012.

Everything is tested, and the migrations can be applied, fully undone and applied again.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | `list_option`, `contact`, `escalation`, `task`, `money_entry`, `document`, `note` | Database Design "Shared building blocks"; Roadmap Week 1 migrations | ✅ Done |
| 2 | Readable codes: `private.sequence_counter` + `private.next_code()` | Database Design "Human codes", "Platform services" | ✅ Done |
| 3 | Money check: `amount_etb = amount × fx_rate`, no negative amounts | Database Design "Money", "Checks" | ✅ Done |
| 4 | `pipeline_def`, `pipeline_stage`, `pipeline_record`, `stage_event`, `unit` | Database Design "Operations tables"; Roadmap Week 1 | ✅ Done |
| 5 | One active event per record and stage (CNF-2); corrections as new rows (CNF-4) | Database Design "How the conflict rules map"; PRD CNF-2, CNF-4 | ✅ Done |
| 6 | `activity`, `notification` | Database Design "Activity, conflicts and audit" | ✅ Done |
| 7 | `private.audit_log` (monthly partitions) + audit trigger on 21 tables | Database Design "Activity, conflicts and audit"; Roadmap Week 1 "audit trigger" | ✅ Done |
| 8 | `private.current_user_id()` (reads the user the API sets) | Database Design "Tenancy", "Row-level security" | ✅ Done (rest of RLS on Day 4) |
| 9 | 10 new database tests (21 tests in total) | CLAUDE.md "no skipping tests" | ✅ Done |

## Decisions made (with your input)

- **Branch Day 3 from the Day 2 branch.** You asked me not to merge pull request #4, and Day 3 builds on it, so the Day 3 pull request targets the Day 2 branch.

Decisions I made where the docs are silent or unclear. Please check them:
- **`account_id` on tables that can live in the owner's General space:** `contact`, `task`, `note`, `list_option` and `activity`.
  - **Why:** the doc lets these have no business (`business_id` empty). Without `account_id`, the security rules couldn't tell whose General space a row belongs to.
  - **Doc basis:** the Tenancy convention says "almost every table carries `account_id` and `business_id`".
- **Links to tables built later are added later.** `product_id`, `purchase_order_id` and `sale_id` are plain columns for now; each gets its link when its table is built.
- **Money in Birr.** If the currency is ETB, `amount_etb` is filled in from the amount automatically, and an exchange rate other than 1 is rejected. For foreign money, a mismatch of more than one cent between `amount_etb` and amount × rate is rejected.
- **`task.status` and the `priority` columns have no fixed list.** The docs give no values. Task status defaults to "open".
- **Code format:** three digits until 999, then it grows: SH-001 … SH-999, SH-1000. The doc's examples are SH-012 and TR-0345, so the width wasn't fixed.
- **Audit log partitions.** The doc asks for monthly partitions. Partitions exist for this month and the next twelve, plus a catch-all, so nothing is ever lost. A worker job that adds future months comes with the worker in Week 5.
- **What isn't audited:** `activity`, `notification` and the code counter. Activity and notifications are logs themselves, and the counter changes on every new code.
- **The audit log records the user and source the API sets for each transaction** (`app.user_id`, `app.source_type`). Day 4 and the API will set these on every request.

## Design doc changes

- None today. The two Day 2 conflicts (the "settings" action and `role_permission` deletes) were approved and applied on the Day 2 branch.

## What each thing does, explained simply

**What I did:** I built the rest of the shelves in the filing cabinet, and installed a security camera that records every change.

**Why I did it:** Every Week 2–4 feature (escalations, tasks, money, shipments, bajajs) needs a place to keep its information, and the owner needs to know who changed what.

**Tools/files I touched:**
- **Migration** (a numbered instruction sheet that changes the database's shape).
- **Trigger** (a rule the database runs by itself whenever something happens).
- **Partition** (splitting one huge table into monthly drawers, so it stays quick to search).
- **Index** (like the index at the back of a book, it finds rows fast).
- **Unique rule** (the database refuses a second copy of something that must be one-of-a-kind).

**How it helps the project:**
- **The new shelves:**
  - suppliers and agents (contacts);
  - things that need the owner (escalations);
  - to-dos (tasks);
  - money in and out;
  - files such as receipts and licenses (documents);
  - notes and quick jottings (quick log);
  - shipments moving through stages (pipelines);
  - each individual bajaj (units).
- **The General space.** Some items, like "call the bank", belong to the owner personally rather than to one business. Those rows are labelled with his account, like personal mail at the office that has his name on it but no department.
- **Readable codes.** Instead of a 36-character id, people see SH-012. A counter hands out numbers one at a time, so two people saving at once never get the same number. It's like the ticket machine at a bank queue.
- **The money check.** If someone records 100 US dollars at 125.5 Birr each, the database makes sure the Birr total is exactly 12,550. A typo is rejected instead of quietly saved. It's like a cashier who recounts the change before closing the drawer.
- **One stage, one record.** If two people record "arrived at Modjo" for the same shipment at the same moment, only the first is kept, and the second person is told. A mistake is fixed by adding a correction on top, never by erasing, like crossing out a line in a ledger and writing the right figure beside it.
- **Serial numbers.** The same chassis number can't appear twice in one business, so the same bajaj can't be entered twice.
- **The audit log.** Every time anything is added, changed, archived or (for permissions) deleted, the database writes it down by itself. It notes the old and new values, who did it, and whether it was staff, the owner or someone outside by phone. It's like a security camera over every shelf, with a tape for each month.

**Baby-version explanation:** Imagine you're building a house. Today I finished all the cupboards and shelves the family will need in the first months. I labelled each one, and fitted a camera that films every time a cupboard door opens, so you can always see who moved what and when.

## What's blocked / waiting on you

- **Check the decisions above,** especially `account_id` on General-space tables and the Birr rules for money.
- **Merge pull request #4 (Day 2), then the Day 3 pull request.** The Day 3 pull request targets the Day 2 branch, and GitHub will move it to `main` when Day 2 is merged and its branch is deleted.
- **Optional:** fixed lists for task status and priority, if you want the database to enforce them.

## What I plan to do next

Day 4, mapped to Roadmap Week 1 "Row-level security policies and helper functions":
- `private.is_member()`, `private.can()` and `private.has_grant()`;
- policies on every table, the money-hiding views, and the worker's bypass;
- tests proving one business can't see another's rows, and an outsider sees only granted records.

Mapped to PRD: security (permissions enforced on the server), USR-1 (roles per business), money visibility.

## Files changed today

- `db/migrations/20261215030000_create_shared_tables.sql`: list_option, contact (+ membership.contact_id link), escalation, task, money_entry (+ amount check trigger), document, note, sequence_counter, `next_code()`.
- `db/migrations/20261215040000_create_pipeline_and_unit_tables.sql`: pipeline_def, pipeline_stage, pipeline_record, stage_event (one-active-event rule), unit.
- `db/migrations/20261215050000_create_activity_notification_audit.sql`: `current_user_id()`, activity, notification, audit_log with monthly partitions, audit trigger on 21 tables.
- `apps/api/test/db/mvp-tables.test.ts`: 10 database tests.
- `context/week1/summary_daythree.md`, `context/STATE.md`: this summary and the project state.
