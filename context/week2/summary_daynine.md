# Day Summary — Day 9 (Week 2), Dec 16, 2026

## What I worked on today

Day 9 finishes the escalation loop and starts tasks. The owner can now decide an escalation from his phone in one tap: approve, reject, comment, or "make a task". A task can also be created directly, given to a person with a due date and priority, started, marked done with a note, reopened, cancelled or archived. Tasks live in a business or in the owner's own "General" list. Who sees which task now follows the person's role. Staff see only the tasks given to them, and the database enforces this too, not only the app. Every task step goes into its history, and the person it concerns is told (stored now, shown in Week 5). The "my tasks" and "overdue" views come on Day 10.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | One-tap decision panel on the escalation page (approve, reject, comment, make a task) | PRD ESC-2; API §6 "Escalation decision" | ✅ Done |
| 2 | Tasks API: list with filters (assignee, status, due), create, view, edit, complete, archive | API §6 "Tasks"; PRD TSK-1 | ✅ Done |
| 3 | Task statuses: open, in progress, done, cancelled | Database Design `task` | ✅ Done |
| 4 | Role scope (all / own / assigned) enforced for tasks, in the API and the database | API §13; Database Design "Row-level security" | ✅ Done |
| 5 | The owner's General space for tasks | API §1 "Business scope" (`general`) | ✅ Done |
| 6 | Task history and notifications (assignee on assign, creator on done) | PRD ACT-1, TSK-1 | ✅ Done (shown in Week 5) |
| 7 | Web: Tasks list (To do / Done), new task form, task page with status buttons, edit, history | PRD TSK-1 | ✅ Done |
| 8 | A task made from an escalation shows where it came from ("From ES-003") | PRD ESC-2 | ✅ Done |
| 9 | Tests: 16 task API tests, 1 extra escalation check, 3 browser tests | Roadmap Week 2 "Done when" | ✅ Done |
| 10 | "My tasks" and "overdue" views | Roadmap Week 2 | ⏭ Day 10 (as planned) |

## Decisions made (with your input)

- **Task statuses** are open, in progress, done and cancelled. Chosen so the assignee can show they have started, and dropped work leaves a record. "Overdue" is not a status: it is worked out from the due date.
- **Role scope is enforced in both the database and the API, using the full rule:**
  - `all` covers every task in the business;
  - `own` covers tasks the person created or was given;
  - `assigned` covers only tasks given to them.
  - The person a task is given to can always see it and change its status. Changing anything else needs "tasks: Edit" within the scope.
  - Chosen so the database backs up the rule, as it does every other rule.
  - Consequence (accepted): roles without "tasks: View" (Board member, Accountant) see only tasks given to them.
- **One-tap decisions:**
  - an optional note box sits above the buttons;
  - Approve and Reject act on the first tap;
  - Comment needs the note;
  - "Make a task" opens a short form, with the title filled in and a choice of assignee and due date.
  - Decisions are final, with no undo. Chosen for speed on the phone.
- **General space now:** the owner gets a personal task list next to his businesses. Only he sees it, plus whoever a task is given to. Chosen because the database already supported it, so it cost little.
- **The task endpoint shapes were approved as shown:**
  - lists sort overdue first, then by due date, priority and newest;
  - `due=today|overdue|week` uses the Addis Ababa date and looks only at unfinished tasks;
  - completing a finished task gets 422 `task_not_open`;
  - archiving is for the owner, the creator, or someone who can edit all tasks.

My own choices, following the docs:
- **Task history follows task visibility.** Staff could otherwise have read the titles of other people's tasks in the business's activity feed. The database now shows task history only to people who can see the task. The same change lets the assignee of a General task record "done" on it.
- **A task made from an escalation** now starts its own history with "created it — From ES-003", and its page links back to the escalation.
- **Staff can fully edit their own tasks.** The approved Staff role has "tasks: Edit" with scope "assigned", so they may edit tasks given to them, for example the title. The database refuses if they try to hand a task to someone else.
- **The OpenAPI file** describes the `status` filter as text ("open,in_progress"), which is what a client sends.

## Design doc changes

Both approved today:

1. **Database Design, `task` table, key columns.** It was "`due_date`, `priority`, `status`, `recurrence`". It is now:
   "`due_date`, `priority` (normal, high, urgent), `status` (open, in_progress, done, cancelled), `recurrence`".
   Reason: the docs had not fixed the status values (the migration said "values not fixed in the docs yet").
2. **API Documentation §13, a new paragraph** after "Outside parties…":
   "Role permissions carry a scope: `all` covers every record of that module in the business, `own` only records the user created or is assigned to, and `assigned` only records assigned to them. Whatever their role, the assignee of a task can always see it, change its status and complete it. Scope is enforced for tasks first; other modules follow as they are built."
   Reason: the scope was stored since Day 7 but its meaning was not written down.

## What each thing does, explained simply

**What I did:** The owner can now say yes or no to a request with one tap on his phone, and anyone can hand out jobs with a due date and tick them off when done.

**Why I did it:** The Week 2 goal ends with "approve an escalation from his phone", and the roadmap lists tasks (create, assign, due dates, complete) for this week.

**Tools/files I touched:**
- **The database:** one new set of rules, so people see only the tasks their role allows and a task can only have one of four statuses.
- **The API** (the program on the server that the app talks to): new addresses to list, create, open, change, finish and archive tasks.
- **The web app:** decision buttons on each escalation, a "Tasks" menu item, a new-task form and a page for each task.
- **Playwright** (a robot that clicks through the app to check it works): three new checks on a phone-sized screen.

**How it helps the project:** Decisions no longer wait for a phone call, and the work that follows a decision is written down, given to one person, dated, and visibly finished. That way nothing falls through the cracks.

**Baby-version explanation:**

- **Imagine the owner's in-tray again.** Yesterday the notes arrived; today he got his rubber stamps. He reads a note and presses one stamp: *Approved*, *Rejected*, or *Make it a job*. He can scribble a short remark on it first if he wants. One press and it's done. There's no "are you sure?", because stamps are meant to be quick.
- **A task is a job card.** It says what to do, who does it, when it's due and how important it is. The worker moves the card from "To do" to "Started" to "Done", like moving a magnet across a whiteboard. When they finish, they can write a line ("40 crates delivered"), and the person who wrote the card gets a slip in their pigeonhole.
- **"Overdue"** isn't a column on the whiteboard. It's a red sticker that appears on its own when the due date passes and the card isn't done.
- **Role scope** is like giving each worker the right key:
  - the manager's key opens the whole job-card cabinet;
  - a staff member's key opens only their own drawer;
  - an assistant's key opens the cards they wrote and the cards given to them.
  - The lock is on the cabinet itself (the database), not just a sign on the door (the app), so nobody can sneak around it.
- **General** is the owner's personal notebook: "renew my licence", "call the bank". It doesn't belong to any business, and only he (and whoever he gives a page to) can read it.
- **"Make it a job" from an escalation** staples the new job card to the original note, so anyone can see why the job exists.

## What's blocked / waiting on you

- Merging the Day 9 pull request.
- The new Amharic text (task statuses, buttons and decision words) needs a native-speaker check.
- Day 10 needs a Render account for staging. I will give step-by-step instructions.

## What I plan to do next

- **Day 10:**
  - "my tasks" and "overdue" views (with the due and overdue counts the Today page will use);
  - Render staging (API and database) with step-by-step instructions;
  - the Week 2 summary.
  - Roadmap: Week 2, fourth bullet and "Done when". PRD: TSK-1. API: §6 "Tasks", §3 "dueAndOverdue". Architecture: deployment.

## Files changed today

- **Docs (approved):** `Docs/Owners_Business_Helper_Database_Design.md` (task status values), `Docs/Owners_Business_Helper_API_Documentation.md` (§13, the scope paragraph).
- **Database:** `db/migrations/20261217000000_task_scope_and_status.sql`, which adds:
  - the task status check;
  - `private.can_scoped()`, which is like `can()` but honours the role's scope for one record;
  - the task read and update rules use the scope;
  - task history follows task visibility.
- **Shared package:**
  - `packages/shared/src/tasks.ts`: statuses, the task shape, create, update, complete and list-query shapes, and `GENERAL`.
  - `json-schema.ts`: `toJsonSchema(schema, 'input')` for query strings.
- **API (`apps/api`):**
  - `src/routes/tasks.ts`:
    - task list, create, view, edit, complete and archive;
    - the General space;
    - `isAssignable()`, which escalation decisions also use.
  - `src/activity.ts`: `recordActivity()` and `notify()` now accept General (no business).
  - `src/routes/escalations.ts`: the activity feed accepts `general`; a task made by a decision records its "created" step.
  - `src/app.ts`, `src/openapi.ts`: wiring, and the "Tasks" group.
  - Tests:
    - `test/tasks.test.ts`: 16 tests, covering scope, the database rule, General, the module switched off, conflicts and history;
    - `test/escalations.test.ts`: the converted task's history;
    - `test/openapi.test.ts`: the task paths.
- **Web (`apps/web/src`):**
  - `features/escalations/DecisionPanel.tsx`: the one-tap panel. `EscalationPage.tsx` uses it.
  - `features/tasks/`:
    - `TasksPage.tsx`, `NewTaskPage.tsx`, `TaskPage.tsx`: the list, the form and the task page;
    - `TaskFields.tsx`: the task fields, shared by the form, the edit view and the decision panel;
    - `common.tsx`: badges, due dates, permissions and the assignee list.
  - `components/History.tsx`: the history list, shared by escalations and tasks.
  - `app/App.tsx`, `app/AppLayout.tsx`, `lib/api.ts`, and `locales/en.json` and `am.json`.
- **Browser tests:**
  - `e2e/tasks.spec.ts`:
    - a one-tap approve;
    - an escalation becomes a task and is done;
    - a General task.
  - `scripts/e2e-cleanup.sql`: also archives "E2E" tasks.
- **Project file:** `context/STATE.md`.

Checks run: all passed.
- migrations up, down and up again (11 applied);
- typecheck;
- 120 unit and API tests (19 shared, 101 API);
- web build;
- 10 browser tests.
