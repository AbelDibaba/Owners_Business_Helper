# Week Summary — Week 2 (Days 6–10): Businesses, people, escalations, tasks

**Roadmap goal:** "Create a business from a template; invite members by phone with an owner-issued temporary password, assign roles, money visibility; escalations: raise, inbox, one-tap decision; tasks: create, assign, due dates, complete; my tasks and overdue."
**Done when:** "the owner can set up his three businesses, invite one manager, and approve an escalation from his phone."
**Status:** All of it works and is tested locally on a phone-sized screen (11 browser tests). On staging it waits only for the Render setup, which has step-by-step instructions.

## The chain of days

**Day 6 — Businesses and templates** ([summary_daysix.md](summary_daysix.md), PR #11)
- **Took from Week 1:** login, `/me`, the database tables and security rules, the web app shell.
- **Built:**
  - four templates (Import and sales, Distribution, Structured organization, Blank);
  - creating a business (starting as "being registered" unless already operating);
  - locations, modules on and off, and a setup checklist;
  - the owner-only settings screens.
- **Handed on:** businesses with modules, which every later feature is attached to.

**Day 7 — People and roles** ([summary_dayseven.md](summary_dayseven.md), PR #12)
- **Took:** businesses.
- **Built:**
  - inviting by phone, with a temporary password and a "Copy message" to hand over;
  - five standard roles plus custom roles;
  - money visibility per person;
  - removing a person and resetting their password.
- **Handed on:** members with roles and permissions, which escalations and tasks check.

**Day 8 — Escalations** ([summary_dayeight.md](summary_dayeight.md), PR #13)
- **Took:** members and permissions.
- **Built:**
  - raising escalations (ES-001…), with amounts hidden from people who can't see money;
  - the inbox across businesses, urgent first;
  - the decision API;
  - the activity history;
  - stored notifications;
  - the rule that a switched-off module blocks new work.
- **Handed on:** decisions ready on the server, and "convert to task" creating task rows.

**Day 9 — One-tap decisions and tasks** ([summary_daynine.md](summary_daynine.md), PR #14)
- **Took:** the decision API and task rows.
- **Built:**
  - the one-tap Approve, Reject, Comment and "Make a task" buttons on the phone;
  - the full tasks API and screens;
  - the four task statuses;
  - role scope (all / own / assigned), enforced in the database;
  - the owner's General list.
- **Handed on:** tasks with assignees and due dates.

**Day 10 — Task views and staging** ([summary_dayten.md](summary_dayten.md))
- **Took:** tasks.
- **Built:**
  - the Mine, Overdue, To do and Done tabs, and the Today "My tasks" card;
  - CORS;
  - `/me` `isOwner`, so a new owner can add his first business;
  - the staging database and owner scripts;
  - the GitHub deploy job.
- **Hands on to Week 3:** a working core loop (business → people → escalation → decision → task), and a staging pipeline that only needs switching on.

## Decisions this week (one line each)

- The four business templates are named as in the PRD, with examples. A new business starts as "registering" unless the owner marks it as operating.
- Only the owner changes business settings; members read them.
- Standard roles are Manager, Staff, Board member, Assistant and Accountant. The Owner role can't be edited.
- Temporary passwords look like `h7kq-m3xz-9tdp`, with a "Copy message". The owner may reset only people entirely inside his account.
- Escalation priority is normal, high or urgent, shared with tasks.
- Notifications are stored now and shown in Week 5. Comments go in the activity history.
- A switched-off module blocks new work; history stays readable.
- Task statuses are open, in progress, done and cancelled. Overdue is computed from the Addis Ababa date.
- Role scope (all / own / assigned) is enforced for tasks in the database and the API. The assignee can always see their task and update its status.
- One-tap decisions act immediately, with an optional note; there is no undo.
- The owner has a General list for personal tasks.
- The task views are four tabs plus a Today card.
- On staging, the web app calls the API directly; CORS uses `@fastify/cors`.
- GitHub Actions migrates staging, then deploys. The current Cloudflare Worker is staging until launch.
- `/me` reports `account.isOwner`.
- Earlier this week (before Day 6): the OpenAPI reference at `/api/docs` for Postman, and Cloudflare preview builds turned off.

## Doc changes this week

All approved; the exact wording is in each daily summary.
- **Roadmap Week 2:** the template bullet (Day 6).
- **PRD:** the "being registered" status line (Day 6).
- **API §2:** `mustChangePassword` (PR #9), then `isOwner` (Day 10).
- **Database Design, `task`:** the status values (Day 9).
- **API §13:** the role scope paragraph (Day 9).
- **Architecture §10:** the Staging row and Pipeline step 1 (Day 10).

## Open items carried into Week 3

- **Render staging setup** (you): Render account, database, web service, GitHub secrets and Cloudflare `VITE_API_URL`. Then check the Week 2 "Done when" on staging. The free database expires after 30 days.
- **Smoke tests against staging** after each deploy (Architecture §10 step 2).
- **Role scope for other modules** as each is built.
- **Escalation attachments** wait for documents and R2 (Week 3). Outside-party grants wait for Week 4.
- **Amharic text** needs a native-speaker review. Checklist titles are in English only.
- **Security:** sign-out after inactivity; confirm Better Auth's rate limit on staging; limit the profile fields people can edit themselves.
- **Housekeeping:** the repo is public; add a branch rule; delete the old Supabase project.

## What the week did, explained simply

Imagine opening three shops in one week.
- **Monday (Day 6):** we built the shops from ready-made floor plans: a car showroom, a drinks warehouse, a savings club. We could switch rooms on and off, and pin a "to do before opening" list on each door.
- **Tuesday (Day 7):** we hired staff. Each got a key card with a temporary code and a job title (manager, staff, accountant…). The title decides which doors the card opens, and whether it opens the cash drawer.
- **Wednesday (Day 8):** we put an in-tray on the owner's desk. Staff drop in "please decide" notes, numbered and coloured by urgency, and every note keeps its own history on the back.
- **Thursday (Day 9):** the owner got rubber stamps (Approve, Reject, Make it a job), usable from his phone in one press. Jobs became job cards with a person and a date. Each worker's key opens only their own drawer of cards.
- **Friday (Day 10):** each person got trays labelled "Mine" and "Late", and a sticky note on the front door. We also built the dress rehearsal theatre (staging) and wrote the instructions for opening it. Its doors open as soon as you rent the hall (create the Render account).
