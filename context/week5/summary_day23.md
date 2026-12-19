## Day Summary — Day 23 (Week 5): in-app notifications (bell, unread, live) and following records

- What I worked on today
  - Notifications that were only being saved since Week 1 are now **shown in the app**. The app has:
    - a **bell** in the phone header, and a "Notifications" link with the unread count in the side menu on a computer;
    - a **Notifications page**: newest first, unread items marked; tapping an item marks it read and opens the record; "Mark all read".
  - The bell **updates live**: when something happens, the server pushes a small message over the live connection and the count changes without a reload. If the connection drops, the app checks every 60 seconds instead.
  - **Following records.** The owner follows every record of their businesses without doing anything. Whoever creates a record follows it automatically, and so does a task's assignee. On each record page (escalations, tasks, shipments, purchase orders, bajajs), next to History, a "Notify me about" choice offers **All entries**, **Outside parties only** or **Nothing**.
  - When someone records anything on a record, every follower gets one notification, apart from the person who did it. The specific messages from earlier weeks still win: "New task: …" for an assignee, and the owner's notice about a shipment stage, which is now only re-worded so the owner's follow choice is respected.
  - Notifications show in the app's language: the screen builds the sentence from the stored activity, and the English title stays as the fallback (and for Telegram tomorrow).

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | `record_follower` table, unique notification per person and activity, database functions | Database Design `record_follower` (updated today), `notification` | ✅ Done |
| 2 | Followers notified on every activity; auto-follow for creator and assignee | PRD ACT-3; ACT-4 (per-record part) | ✅ Done |
| 3 | `GET /notifications`, `POST /notifications/{id}/read`, `POST /notifications/read-all` | API §10 (updated today) | ✅ Done |
| 4 | `GET` / `PUT /followers/{recordType}/{recordId}` | API §10 (updated today) | ✅ Done |
| 5 | Live push over `/api/v1/live` (PostgreSQL LISTEN/NOTIFY) | API §10 live paragraph (updated today); Architecture "real-time" | ✅ Done |
| 6 | Bell, Notifications page, "Notify me about" on record pages, en + am | Roadmap Week 5 "Notifications: in-app (live); follow/unfollow records" | ✅ Done |
| 7 | API tests (7 new) and browser test (1 new) | — | ✅ Done |
| 8 | Per-business notification preferences | PRD ACT-4 (P2) | ⏸ Later (P2) |
| 9 | Telegram delivery | Roadmap Day 24 | ⏸ Tomorrow |

## Decisions made (with your input)

- **Following:** per-record follow now, with levels all / outside_only / none. The per-business preferences part of PRD ACT-4 stays P2. (This settled a conflict: the Roadmap's Week 5 lists follow/unfollow, while ACT-4 is marked P2.)
- **Who follows automatically:** the owner (always, without a row), the record's creator, and a task's assignee.
- **Where notifications show:** a bell plus a Notifications page.
- **Live:** over the existing WebSocket, with a check every 60 seconds while the connection is down.
- **Smaller choices, following existing patterns:**
  - an extra `automatic` column on `record_follower` tells "you follow because you created it" apart from "you chose this";
  - `on delete cascade` on `record_follower.business_id` and `user_id`, so removing a business or person also removes their follow choices;
  - notifications for other people are written by **security-definer database functions** (they run with the database's own rights, but check membership first), because the row-level rules only let a person touch their own rows;
  - one notification per person per activity (a unique index); a specific message replaces the general one;
  - an escalation's first action is "raised", so "raised" also starts the auto-follow;
  - in General, only the owner or the task's assignee may follow (403 for others);
  - an unknown record type answers 404;
  - the Notifications page shows the unread count only once it has loaded (it showed "0 unread" while loading).

- Design doc changes (approved in this session, applied word for word):
  - **API Documentation §10, followers row:** "| GET, PUT | `/followers/{recordType}/{recordId}` | Your follow level on a record (`level`: all, outside_only, none; `automatic` is true while you follow it as the owner, its creator or a task's assignee without having chosen) and changing it: `{ "level": "all" | "outside_only" | "none" }` |"
  - **API Documentation §10, notifications row:** "| GET | `/notifications` | The user's notifications, newest first, with `unreadCount`; `?unread=true`. Each item carries its activity (action, record, who, source) so the app shows it in the user's language |"
  - **API Documentation §10, live paragraph, last sentence replaced with:** "The app keeps this connection open on every page: when a notification is saved for the user, the server sends `{ "type": "notification", "id": "<id>" }` (fed by PostgreSQL LISTEN/NOTIFY; see `Architecture.md`)."
  - **Database Design, `record_follower` row:** "`business_id`, `record_type`, `record_id`, `user_id`, `level` (all, outside\_only, none). The owner follows every record of their businesses without a row; a row records a choice, or the creator or a task's assignee following automatically"

## What each thing does, explained simply

- What I did: I made the app tap you on the shoulder when something happens on things you care about, and let you choose which things you care about.
- Why I did it: the owner can't keep opening every page to check; the app should tell them.
- Tools/files I touched: the database (the app's filing cabinet), the API (the back office that answers the app's questions), the screens, and the tests.
- How it helps the project: the owner hears about problems and approvals the moment staff raise them, even while looking at another page.
- Baby-version explanation:
  - Imagine you're running a shop with many staff. Today I…
  - **put a bell on the owner's desk.** Before, every message was written on a note and dropped into a box nobody opened. Now the bell shows how many unread notes there are, and the Notifications page is the box with the notes laid out, newest on top.
  - **made the bell ring by itself.** The live connection (a phone line the app keeps open to the server) now carries a short "you have a new note" call. To make that work, the database uses **LISTEN/NOTIFY** (a built-in intercom in PostgreSQL, our database: when a note is filed, the filing cabinet shouts "new note for person X", and the back office, which is listening, passes it down the phone line). If the line is cut, the app walks over and checks the box once a minute.
  - **made a "follow" list for each folder.** Each record (a task, a problem, a shipment) is like a folder. The owner automatically gets a copy of everything put into any folder. The person who opened the folder, and the person a task is handed to, also get copies. Anyone can say "send me everything", "only things from outside people" (like an agent reporting by phone), or "nothing" for that folder.
  - **gave the back office a trusted clerk.** Normally each person may only write notes for themselves (the row-level rules, the database's "only your own drawer" lock). To drop a note into someone else's drawer, a special clerk (a *security-definer function*, a database helper that runs with the cabinet's own key) does it, but only after checking that you work at that business.
  - **stopped double notes.** If the general note says "Abel raised: Fridge broke" and the specific one says "New task: …", the specific one replaces the general one, so nobody gets two notes for one event.
  - **tested it like a real day.** A robot browser (Playwright, a tool that clicks through the app like a person) invites a new staff member, has them raise a problem in a second window, and checks that the owner's bell changes without a reload, the note opens the problem, "Nothing" stays chosen, and "Mark all read" empties the count.

## What's blocked / waiting on you

- Waiting for you to merge the Day 23 PR. It adds the migration `20261228000000_notifications.sql`; CI applies it to staging after the merge.

## What I plan to do next

- Day 24 — mapped to Roadmap: Week 5 "Telegram bot; notification preferences".
- Mapped to PRD: ACT-3 (delivery by Telegram), ACT-4 (preferences; the per-business part is P2 and needs your say).
- Also open for Week 5: stage alerts (`maxDays`) and document expiry reminders.

## Open items

- ACT-4 per-business preferences are P2 (not built).
- Notification titles are stored in English as the fallback; the app shows the activity in the user's language.
- Follow control is on escalations, tasks, shipments, purchase orders and bajajs; money entries and contacts can be followed through the API but have no control on screen yet.
- A database-library warning ("query while another query is running") comes from Day 21's `/dashboard/today`, which runs its questions in parallel on one connection. It is harmless in pg 8; worth fixing before pg 9.

## Files changed today

- `db/migrations/20261228000000_notifications.sql` — `record_follower` table; unique notification per person and activity; `follow_auto`, `notify_followers`, `notify_user`, `retitle_notification`; trigger that announces new notifications.
- `apps/api/src/activity.ts` — every activity notifies followers; creators auto-follow; `notify()` uses the database function.
- `apps/api/src/routes/notifications.ts` — new: notifications list, read, read all; follow status and change.
- `apps/api/src/live.ts` — live connections remember who is signed in; listener sends `notification` messages.
- `apps/api/src/app.ts` — registers the routes and starts/stops the listener.
- `apps/api/src/routes/tasks.ts` — the assignee auto-follows.
- `apps/api/src/routes/shipments.ts` — the owner's stage notice now re-words the existing notice.
- `packages/shared/src/notifications.ts` (+ `index.ts`) — shapes for notifications and following.
- `apps/api/test/notifications.test.ts` — new, 7 tests; `money.test.ts`, `tasks.test.ts` — clean-up.
- `apps/web/src/lib/live.ts`, `lib/api.ts` — live notifications; API calls.
- `apps/web/src/features/notifications/common.tsx`, `NotificationsPage.tsx` — new: bell, unread count, page.
- `apps/web/src/components/FollowControl.tsx` (new), `History.tsx` — "Notify me about".
- `EscalationPage.tsx`, `TaskPage.tsx`, `ShipmentPage.tsx`, `PurchaseOrderPage.tsx`, `UnitPage.tsx` — follow control on the history.
- `apps/web/src/app/AppLayout.tsx`, `App.tsx` — bell, side-menu link, route.
- `apps/web/src/locales/en.json`, `am.json` — new texts in both languages.
- `e2e/week5-notifications.spec.ts` — new browser test.
- `Docs/Owners_Business_Helper_API_Documentation.md`, `Docs/Owners_Business_Helper_Database_Design.md` — the four approved edits above.

Checks: typecheck clean; en/am keys match; web build OK; shared 23 tests, API 239 tests, browser 35 tests all pass; `db:check` applies 22 migrations up, down and up.
