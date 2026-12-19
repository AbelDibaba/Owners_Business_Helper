## Day Summary — Day 24 (Week 5): Telegram bot and notification settings

- What I worked on today
  - Notifications can now **reach your Telegram**. On the Notifications page there is a new "Notification settings" card:
    - **Connect Telegram**: the app makes a one-time link (valid 15 minutes). You open it, tap Start in the bot, and the bot answers "Connected". Sending `/stop` to the bot, or tapping Disconnect in the app, unlinks it.
    - **Send my notifications to Telegram**: on as soon as you link; you can switch it off.
    - **Quiet hours** (Addis Ababa time, e.g. 22:00–07:00): Telegram messages wait and arrive when quiet hours end. The bell is never held.
  - Every notification that reaches your bell also goes to Telegram, **once**, written in **your app language** (Amharic or English), with the business name in bold, who did what ("Kidus Clearing recorded a stage · by phone"), the detail, and an **Open** button to the record.
  - Sending runs in a **job queue** (pg-boss), inside the API on staging for now. If Telegram fails it retries 3 times; if you blocked the bot it unlinks you.
  - Switching the app language now also **saves it on your profile**, so Telegram uses the same language on every device.
  - The README has step-by-step instructions for creating the bot with @BotFather and putting its settings into Render.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | Telegram fields on `profile`, `notification_pref` table, one notification row per channel, `pgboss` schema | Database Design `profile`, `notification`, `notification_pref` (updated today) | ✅ Done |
| 2 | `POST` / `DELETE /me/telegram-link`, `POST /hooks/telegram` (webhook), local polling | API §2, §12 (updated today); Architecture §8 "Telegram linking" | ✅ Done |
| 3 | `GET` / `PUT /notification-preferences` (Telegram on/off, quiet hours) | API §10 (updated today); PRD ACT-4 (general part) | ✅ Done |
| 4 | `deliver-notification` job + 5-minute safety sweep (pg-boss) | Architecture §7, §10 (updated today) | ✅ Done |
| 5 | Message in the person's language with an Open link | PRD ACT-3, "Alerts" | ✅ Done |
| 6 | `PATCH /me` (language) | API §2 | ✅ Done (name and other settings later) |
| 7 | Notification settings card, en + am | Roadmap Week 5 "Telegram bot" | ✅ Done |
| 8 | README "Telegram bot" steps | Roadmap Week 5 "Done when" | ✅ Done (waiting for you to create the bot) |
| 9 | Per-business / per-event settings | PRD ACT-4 (P2) | ⏸ Later (P2) |

## Decisions made (with your input)

- **Telegram now, not P3:** the Roadmap's Week 5 wins over the PRD's release phases; the PRD P3 box now says only "SMS alerts".
- **Sending:** pg-boss (new library, approved) with the job code in `apps/api/src/jobs/`; on staging the jobs run inside the API until the worker service is added at launch (no extra Render cost now).
- **Chat link storage:** columns on `profile` (`telegram_chat_id`, `telegram_linked_at`, the hashed one-time code and its expiry).
- **Settings:** one general setting per person: Telegram on/off and quiet hours. Per-business choices stay P2.
- **Bot updates:** webhook on staging (checked with a secret header), polling locally; tests use a fake sender.
- **Message:** the person's language, business name, an Open link.
- **Quiet hours:** Telegram turns on when linked; messages during quiet hours wait until they end; the bell is never held.
- **Bot setup:** you create the bot with @BotFather and put the token in Render and `.env`; I never see it.
- **Smaller choices, following existing patterns:**
  - a held message that you already read in the app by the time quiet hours end is not sent; nothing older than 24 hours and nothing from before linking is sent;
  - one Telegram delivery per person and entry (a unique index), so a message is never sent twice; the queue keeps one job per notification ("stately");
  - if the queue can't start, the API keeps running and logs it (only Telegram waits);
  - `PATCH /me` with `language` (already in API §2); the app saves its language to the profile, and fills it once when the profile has none;
  - the `pgboss` schema is created by our migration and owned by the worker role (pg-boss is told not to create it);
  - browser-test cleanup clears the dev users' saved language and Telegram link.

- Design doc changes (approved in this session, applied word for word):
  - **PRD, Release phases chart, P3 box:** `P3["<b>P3 Mobile, partners</b><br/>Dealer logins<br/>After-sales, warranty<br/>Telebirr / bank links<br/>SMS alerts<br/>Native mobile app"]`
  - **Architecture §10, Staging row, API and worker cell:** "Render staging API; until the separate worker service is added at launch, the API also runs the pg-boss jobs (`apps/api/src/jobs/`)"
  - **Database Design, `profile` row, added at the end:** ", `telegram_chat_id` and `telegram_linked_at` (set when the person links the bot), `telegram_link_code_hash` and `telegram_link_expires_at` (the one-time linking code, valid 15 minutes)"
  - **Database Design, `notification` row, added at the end:** ". One row per channel: the in-app row is what the bell shows; a `telegram` row records each Telegram delivery (`status`: sending, sent, failed)"
  - **Database Design, `notification_pref` row:** "| `notification_pref` | Per user and business settings | `user_id`, `business_id`, `event_type`, `channels` text\[\], `quiet_from` and `quiet_to` (time, Addis Ababa; Telegram messages wait until `quiet_to`). A row with no business and no event type is the person's general setting (`channels` includes `telegram` while Telegram is on); per-business and per-event rows are P2 |"
  - **API §2, `/me/telegram-link` rows:** "| POST | `/me/telegram-link` | Returns a one-time code (valid 15 minutes) and the bot link `https://t.me/<bot>?start=<code>`; the person taps Start in Telegram to connect |" and "| DELETE | `/me/telegram-link` | Disconnect Telegram (sending /stop to the bot does the same) |"
  - **API §10, `/notification-preferences` row:** "| GET, PUT | `/notification-preferences` | The person's general setting: `{ "telegram": { "linked": true, "enabled": true, "bot": "<bot username>" }, "quietHours": { "from": "22:00", "to": "07:00" } \| null }`; PUT `{ "telegramEnabled": boolean, "quietHours": { "from", "to" } \| null }`. Per-business and per-event choices are P2 |"
  - **API §12, `/hooks/telegram` row:** "| POST | `/hooks/telegram` | Telegram | Bot updates, checked with the `X-Telegram-Bot-Api-Secret-Token` header: `/start <code>` links a chat to a user, `/stop` disconnects; replies such as "Approve" on an escalation come in a later phase |"

## What each thing does, explained simply

- What I did: I taught the app to send your notifications to your Telegram, and let you choose when it may disturb you.
- Why I did it: you live in Telegram already; a message there is seen faster than a bell in an app you haven't opened.
- Tools/files I touched: the database (the app's filing cabinet), the API (the back office), the screens, the tests and the README.
- How it helps the project: it is exactly Week 5's promise: "the owner gets a Telegram message when the clearing agent records a stage".
- Baby-version explanation:
  - Imagine you run a shop and have a messenger boy. Today I…
  - **gave you a secret handshake with the messenger.** Telegram (a chat app, like a phone's text messages) has *bots*, robot accounts that can send you messages. To make sure the bot knows which Telegram chat is *yours*, the app gives you a one-time link, like a ticket stub torn in two. You hand your half to the bot by tapping Start; it matches the halves and now knows where to deliver. The stub works once, and only for 15 minutes.
  - **hired the messenger and gave him a to-do list.** pg-boss (a job queue: a to-do list kept inside our database) holds one "deliver this note" card per notification. A helper takes each card and sends it to Telegram. If Telegram's door is closed, he tries again later (3 times). Every 5 minutes he also checks whether any note was forgotten.
  - **put a "do not disturb" sign on your door.** Quiet hours tell the messenger: "between 22:00 and 07:00, hold the notes and bring them in the morning". The board in the shop (the bell) still shows everything.
  - **made sure the messenger speaks your language.** He reads the same phrase book as the app, so the message is in Amharic if you use the app in Amharic. Every message has an "Open" button that takes you straight to the record.
  - **wrote down every delivery in the logbook.** Each Telegram message gets its own line ("sending", then "sent" or "failed"). Because there can only be one line per note, nothing is ever delivered twice.
  - **left you instructions to create the bot.** Like registering a phone number for the shop, only you can do it (with @BotFather, Telegram's official "bot maker"). The token it gives you is the bot's key; it goes only into Render's settings, never into the code.

## What's blocked / waiting on you

- **Create the bot** (README → Staging → step 8) and add `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` and `TELEGRAM_WEBHOOK_SECRET` to the Render web service. Until then, the settings card says "Telegram is not set up on this server yet."
- Merge the Day 24 PR. It adds migration `20261229000000_telegram.sql`; CI applies it to staging after the merge.

## What I plan to do next

- Day 25 — mapped to Roadmap: Week 5 "Installable PWA (home screen icon), phone-first check of every screen" and "Done when: Today loads in under 3 seconds on a mobile connection"; then the Week 5 summary.
- Mapped to PRD: NFR speed/phone-first; ACT-3 "Done when" check on staging once the bot exists.

## Open items

- Render's free plan sleeps after a while: held (quiet-hour) messages and the 5-minute sweep only run while the API is awake. The separate worker service (at launch) fixes this.
- Bot replies such as "Approve" on an escalation are a later phase (API §12).
- `PATCH /me` saves the language only; name and other settings later.
- Amharic wording of the new texts needs a native review (with the rest of `am.json`).
- Stage time-limit alerts and document expiry reminders (Architecture §7 jobs) can now use the queue; not built yet.

## Files changed today

- `db/migrations/20261229000000_telegram.sql` — Telegram fields on `profile`; `notification_pref`; one notification per channel; functions updated; only in-app rows announced; `pgboss` schema.
- `apps/api/src/telegram.ts` — new: the bot (send, webhook, polling) through plain HTTPS.
- `apps/api/src/jobs/telegram.ts` — new: message text, quiet hours, delivery, missed-notification check.
- `apps/api/src/jobs/index.ts` — new: pg-boss queues and the 5-minute sweep.
- `apps/api/src/routes/telegram.ts` — new: link, disconnect, settings, webhook, bot replies.
- `apps/api/src/app.ts`, `index.ts`, `config.ts`, `live.ts` — `PATCH /me`, wiring, settings, webhook or polling, queueing on each new notification.
- `apps/api/src/routes/notifications.ts` — the bell lists in-app rows only.
- `apps/api/package.json`, `pnpm-lock.yaml` — pg-boss 12.
- `packages/shared/src/notifications.ts`, `me.ts`, `index.ts` — settings and link shapes; `recordPath()`; `updateMeSchema`.
- `apps/api/test/telegram.test.ts` — new, 11 tests.
- `apps/web/src/features/notifications/NotificationSettings.tsx` (new), `NotificationsPage.tsx`, `common.tsx` — the settings card; shared record links.
- `apps/web/src/components/shell/Preferences.tsx`, `app/AppLayout.tsx`, `lib/api.ts` — language saved to the profile; API calls.
- `apps/web/src/locales/en.json`, `am.json` — bot replies and settings texts.
- `e2e/week5-notifications.spec.ts` — new browser test for quiet hours; `scripts/e2e-cleanup.sql` — resets the dev users' language and Telegram link.
- `README.md`, `.env.example` — Telegram bot steps and settings.
- `Docs/` PRD, Architecture, Database Design, API Documentation — the eight approved edits above.

Checks: typecheck clean; en/am keys match; web build OK; shared 23, API 250 (11 new), browser 36 (1 new) all pass; `db:check` applies 23 migrations up, down and up; the API starts and answers without a bot configured.
