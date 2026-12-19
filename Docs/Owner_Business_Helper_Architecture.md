# Owner Business Helper – Architecture Document

Dec 15, 2026 · Companion to `PRD.md`, `Database_Design.md` and `API_Documentation.md`

The system is a React web app (installable as a PWA) that talks to one Node.js API; the API stores data in PostgreSQL and handles login and live updates itself; files are kept in Cloudflare R2. Every tool below was chosen for ease of use for a small team and low running cost, with free tiers wherever they are good enough.

## 1. Tech stack

| Layer | Choice | Why this one |
| --- | --- | --- |
| Language | TypeScript everywhere (web, API, shared code) | One language for the team; shared types and validation between front end and back end |
| Front end | React 18 + Vite | Required stack; Vite is the simplest fast build tool |
| UI components | Tailwind CSS + shadcn/ui | Free, good-looking, mobile-friendly components that the team owns and can change |
| Server data in the browser | TanStack Query | Caching, retries and background refresh with very little code |
| Forms and validation | React Hook Form + Zod | Zod schemas are shared with the API, so a rule is written once |
| Routing | React Router | Standard, simple |
| Languages | i18next (Amharic and English) | Mature, free, supports switching per user |
| Ethiopian calendar | A small shared date module (Ethiopian ↔ Gregorian conversion) | Shown alongside Gregorian dates; stored as Gregorian |
| PWA | vite-plugin-pwa (Workbox) | Install to home screen, caching, web push, saved drafts |
| Charts on dashboard | Recharts | Free, simple, works with React |
| Back end | Node.js 22 LTS + Fastify | Required Node; Fastify is lightweight, fast, validates requests from Zod schemas and generates OpenAPI docs automatically |
| API docs | @fastify/swagger + Swagger UI (OpenAPI 3.1) | Live, always-current API reference generated from the code |
| Database access | `pg` (node-postgres) with plain SQL; each request runs in a transaction that sets the current user, so RLS applies + PostgreSQL functions for multi-step transactions | No ORM to learn; the same driver Better Auth uses, so one PostgreSQL library; permissions enforced by the database as well as the API |
| Database | PostgreSQL 17: Docker locally, Render Postgres for staging and production | Plain PostgreSQL with no vendor lock-in; same provider as the API; see `Database_Design.md` |
| Migrations | dbmate (plain SQL migration files) | Simple, language-neutral tool that runs plain SQL files up and down |
| Login and sessions | Better Auth inside the Node API (phone-number, bearer and admin plugins): phone + password at MVP, one-time SMS codes added when the SMS provider is ready; sessions stored in the database | Maintained library with password hashing, sessions, rate limits and phone codes already built; its tables live in their own `auth` schema |
| File storage | Cloudflare R2 (private bucket, S3-compatible signed URLs via the AWS S3 SDK) | Low cost, no download fees, same provider as the front end |
| Live updates | WebSocket from the Node API (@fastify/websocket), fed by PostgreSQL LISTEN/NOTIFY | No extra service; presence and live feeds from the same API |
| Background jobs | pg-boss (job queue stored in the same PostgreSQL) | Free, no extra service: scheduled jobs, retries, and notification delivery |
| Email | Resend | Simple API and a free tier sized for this app |
| Telegram alerts | Telegram Bot API | Free and widely used in Ethiopia |
| SMS | A local Ethiopian bulk SMS provider (to be selected) behind one `SmsProvider` interface | Best delivery and price to Ethiopian numbers; swappable |
| Push notifications | Web Push (VAPID) | Free; works for the installed PWA on Android |
| Front-end hosting | Cloudflare Workers (static assets) | Free tier, global CDN, automatic deploys from GitHub; Cloudflare's recommended option for new sites |
| API hosting | Render (one always-on web service + one background worker, starter size) | Easiest Node hosting, low fixed monthly cost, no servers to manage. Railway or Fly.io are similar alternatives |
| Code and CI/CD | GitHub + GitHub Actions | Free for a private repo of this size |
| Error tracking | Sentry (free developer plan) | Front-end and API errors in one place |
| Uptime checks | UptimeRobot or Better Stack (free plan) | Alerts the team if the API is down |
| Testing | Vitest (unit), Supertest (API), Playwright (end-to-end) | Free, fast, TypeScript-friendly |
| Repository layout | pnpm workspaces monorepo | Web, API and shared code in one repository |

Prices of hosted services change; check current plans before launch. Expected running cost is in section 11.

## 2. System overview

```mermaid
flowchart LR
    subgraph Users
        OW[Owner<br/>laptop or phone browser]
        ST[Managers, staff,<br/>clearing agent]
    end
    subgraph CF[Cloudflare Workers]
        WEB[React PWA<br/>static files]
    end
    subgraph RD[Render]
        API[Node.js API<br/>Fastify]
        WRK[Worker<br/>pg-boss jobs]
    end
    subgraph PG[Render Postgres]
        DB[(PostgreSQL<br/>RLS)]
    end
    subgraph R2[Cloudflare R2]
        STO[Storage<br/>documents]
    end
    EXT[Resend email<br/>Telegram bot<br/>SMS provider<br/>Web Push]

    OW & ST --> WEB
    WEB -- "REST /api/v1 + session token" --> API
    WEB -- "WebSocket<br/>presence + live feed" --> API
    WEB -- "upload / download<br/>signed URLs" --> STO
    API --> DB
    API -- "signed URLs" --> STO
    WRK --> DB
    WRK --> EXT
```

**Who talks to what**

| From | To | For |
| --- | --- | --- |
| Web app | Node API | Sign-in (phone + password, later one-time code) and every read and write of business data |
| Web app | Node API (WebSocket) | "Someone is updating this now" (presence) and live activity and notification feeds |
| Web app | Cloudflare R2 | Upload and download files using short-lived signed URLs issued by the API |
| Node API | PostgreSQL | All data access, as the `app_api` role with the current user set per transaction so row-level security applies |
| Worker | PostgreSQL | Scheduled checks and the job queue, as the `app_worker` role |
| Worker | Resend, Telegram, SMS, Web Push | Delivering notifications |

The web app never writes business data to the database directly. Going through the API keeps validation, conflict rules, duplicate checks, approvals and activity logging in one place.

## 3. Front end

**Structure**

```
apps/web/src
  app/            routes, layout, providers (auth, query client, i18n)
  features/       one folder per module: dashboard, escalations, tasks, reports,
                  money, calendar, contacts, documents, pipelines, units, stock,
                  trips, empties, partners, receivables, settings
  components/     shared UI (shadcn/ui based)
  lib/            api client, live (WebSocket) client, ethiopian calendar, formatters
  locales/        am.json, en.json
```

**Main screens**

- Today (owner dashboard), business cards and business switcher
- Escalations inbox with one-tap decisions
- Record pages (shipment, unit, trip, sale) with activity feed, documents, notes and presence label
- Quick "Add" button that opens the most common entries in one or two taps
- Settings: businesses, modules, users and roles, custom fields, lists, pipelines, approval rules, templates

**Rules**

- Phone-first layouts; every screen must work at 360 px wide
- All server data through TanStack Query; no data kept only in component state
- Each form shows who will be recorded as the information source (owner, staff, outside party by phone)
- Unsent entries are kept in browser storage (IndexedDB) and retried when the connection returns; each carries a client-generated UUID so a retry never creates a duplicate
- Amharic and English for every label; numbers in Birr with thousands separators; dates shown in both calendars where useful

## 4. Back end (Node.js API)

**Structure**

```
apps/api/src
  server.ts        Fastify setup, plugins, error handler, OpenAPI
  plugins/         auth (verify session token), database transaction per request,
                   permissions, rate limit, request logging, live (WebSocket)
  modules/         one folder per resource: routes.ts, schema.ts (Zod),
                   service.ts (business rules), repo.ts (database calls)
  jobs/            pg-boss job handlers (shared with the worker)
  providers/       email, telegram, sms, push (each behind an interface)
apps/worker/src    starts pg-boss and runs jobs/ (same code, separate process)
packages/shared    Zod schemas, types, enums, Ethiopian calendar, money helpers
```

**Request flow**

1. The web app sends `Authorization: Bearer <session token>`.
2. The auth plugin asks Better Auth to check the session for the token and loads the user's memberships (cached for 60 seconds).
3. The request's queries run in a transaction that first sets the current user (`set_config('app.user_id', ..., true)`), so PostgreSQL row-level security applies to every query.
4. The route validates input with Zod, the service applies business rules (permissions, approval rules, conflict and duplicate checks) and the repository writes data.
5. Multi-step writes that must succeed or fail together (stage confirmation, trip reconciliation, landed cost allocation, receivable payments) run as PostgreSQL functions called from the API, so they are atomic.
6. The service writes an `activity` row; database triggers write the audit log.
7. New `notification` rows are queued as pg-boss jobs for delivery.

**Two layers of permission**

- The API checks the user's role permissions and money visibility before doing anything (clear error messages).
- PostgreSQL row-level security checks membership and access grants again on every row (protection if the API has a bug).
- The API connects as the `app_api` role, which cannot bypass row-level security. Only the worker (`app_worker`) and a few admin operations (inviting users) use a role that bypasses it, and database credentials never reach the browser. Better Auth connects as the `app_auth` role, which can use only the `auth` schema.

## 5. Data and database

The schema, row-level security, storage layout and platform services are described in `Database_Design.md`. Architecture decisions that affect it:

- Schema changes are SQL migration files in `db/migrations`, applied with dbmate by GitHub Actions; nobody edits production by hand.
- API field names are camelCase; database columns are snake_case. The repository layer converts between them.
- The API runs all business logic and notification delivery, so all server code is in one Node.js codebase.
- pg_cron is not needed: scheduled jobs run in pg-boss inside the worker.

## 6. Live updates and simultaneous entries

| Need | How it works |
| --- | --- |
| "Clearing agent is updating this shipment now" | When a record page opens in edit mode, the web app joins the presence channel `record:{type}:{id}` over the API's WebSocket and shows everyone else in it; the API keeps presence in memory (one instance at launch) |
| Live activity feed and notification badge | Triggers on `activity` and `notification` send a PostgreSQL NOTIFY with the new row's id; the API listens, checks the user's membership or grant, and pushes the change over the WebSocket to the web app |
| Two people saving the same record | Every update sends the `version` it read; if it changed, the API returns `409 VERSION_CONFLICT` with the current record, and the app shows both versions |
| Two people recording the same stage | The API returns `409 STAGE_ALREADY_RECORDED` with the existing entry; the user confirms, corrects or cancels |
| Possible duplicate payment | The API returns `409 DUPLICATE_SUSPECTED`; the user can resend with `confirmDuplicate: true` |
| Offline entries syncing later | Sent with their client UUID and original timestamps; the same conflict rules apply, and unresolved conflicts are stored in `sync_conflict` |

Details of each response are in `API_Documentation.md`.

## 7. Background jobs

| Job | Schedule | What it does |
| --- | --- | --- |
| `deliver-notification` | On each new notification | Sends by the user's chosen channels (in-app is already live; email, Telegram, SMS, push) and records the result; 3 retries |
| `document-expiry` | Daily 06:00 EAT | Notifies about licenses and documents expiring within the set days |
| `calendar-reminders` | Every 15 minutes | Sends event reminders |
| `stage-time-limits` | Hourly | Flags pipeline records past a stage's `max_days` (e.g. goods at Modjo near the end of free storage) |
| `missed-reports` | Daily 09:00 EAT | Notifies the owner of periodic reports not submitted |
| `overdue-receivables` | Daily 08:00 EAT | Marks overdue balances and notifies by business rules |
| `stock-reorder` | After stock movements, and daily | Low-stock alerts |
| `weekly-owner-summary` | Monday 07:00 EAT | Builds and sends the weekly summary |
| `recurring-tasks` | Daily 00:30 EAT | Creates the next task from recurring tasks |
| `exports` | On request | Builds Excel and PDF exports and stores them for download |

## 8. Notifications

```mermaid
flowchart LR
    A[Something happens<br/>e.g. agent records a stage] --> B[API writes activity row]
    B --> C{Followers and<br/>notification rules}
    C --> D[notification rows<br/>one per user]
    D --> E[In-app: live via WebSocket]
    D --> F[pg-boss job]
    F --> G[Email · Telegram · SMS · Web Push<br/>per user preference]
```

Each provider sits behind a small interface (`send(to, message)`), so the SMS provider or email service can be changed without touching business code. Telegram linking: the user opens the bot from their settings page, which links their Telegram chat to their profile with a one-time code.

## 9. Security

- Login with phone number and password at MVP through Better Auth. Until the SMS provider is set up, the owner creates each user with a temporary password and gives it to them by hand; the user must change it at first login, and the owner resets forgotten passwords. One-time SMS codes are added through Better Auth's phone-number plugin and the `SmsProvider` when the provider is ready
- Sessions are kept in the database by Better Auth and sent as a bearer token, so a session can be revoked at once; automatic sign-out after inactivity on shared computers
- HTTPS only; strict CORS allowing only the web app's domain
- Rate limits on login and on write endpoints (@fastify/rate-limit)
- All input validated with Zod; output never includes fields the user may not see (money fields removed when `canSeeMoney` is false, except on money entries the user recorded themselves)
- Files are private; downloads only through signed URLs that expire after 5 minutes
- Secrets in Render and Cloudflare environment settings, never in the repository
- Every change is audited (who, when, old value, information source)
- Dependency and security checks in CI (npm audit, GitHub Dependabot)

## 10. Environments and deployment

| Environment | Web | API and worker | Database |
| --- | --- | --- | --- |
| Local | Vite dev server | Node on the developer's machine | PostgreSQL 17 in Docker (Docker Compose) |
| Staging | Cloudflare Worker `owners-business-helper` (deploys from `main`; a separate production Worker is added at launch) | Render staging API; until the separate worker service is added at launch, the API also runs the pg-boss jobs (`apps/api/src/jobs/`) | Render Postgres (staging database) |
| Production | Cloudflare Workers | Render production services | Render Postgres (production database, paid plan) |

**Pipeline (GitHub Actions)**

1. On every pull request: type check, lint, unit and API tests, build, Playwright tests.
2. On merge to `main`: apply database migrations to staging, deploy API and worker to Render staging, run Playwright smoke tests.
3. On a release tag: apply migrations to production, deploy to production.

**Backups and recovery:** Render Postgres managed backups (point-in-time recovery on a paid plan once real data is in), plus a weekly logical backup (`pg_dump`) stored in a separate storage account; a restore test into staging every month.

## 11. Running cost (estimate)

| Item | Plan | Monthly cost |
| --- | --- | --- |
| Render Postgres | Paid plan (production); smallest plan for staging; local (Docker) for development | About USD 10–25 |
| Cloudflare R2 | Pay as you go, free tier first | 0 at first (free tier covers the first gigabytes) |
| Render | 2 starter services (API, worker) + staging on free or starter | About USD 15–30 |
| Cloudflare Workers (static assets) | Free | 0 |
| Resend, Sentry, UptimeRobot | Free tiers | 0 |
| Telegram | Bot API | 0 |
| SMS | Local provider, pay per message | Depends on volume; login codes and urgent alerts only |
| Domain name | Yearly | A few dollars per month |

Total: roughly USD 30–60 per month plus SMS. These are estimates; check each provider's current pricing.

## 12. Performance and scale

- Expected load is small (tens of users, thousands of records per month); one starter API instance is enough at launch
- Target: Today screen under 3 seconds on a 3G connection; API responses under 300 ms for normal requests
- Pagination on every list (cursor based, 50 items default)
- Dashboard figures come from database views; heavy ones can become materialized views refreshed by a job if needed
- Images compressed in the browser before upload (receipts and documents)

## 13. Architecture decisions

| Decision | Chosen | Alternatives considered | Reason |
| --- | --- | --- | --- |
| Web app first, PWA | Yes | Native app first | Workflows still changing; one codebase; installable on phones |
| All writes through the Node API | Yes | Web app writing to the database directly | Conflict rules, approvals, duplicate checks and activity logging in one place |
| RLS as well as API permission checks | Yes | API checks only | Second line of defence for SACCO and money data |
| Fastify | Yes | Express, NestJS | Built-in validation and OpenAPI with less code than NestJS; faster than Express |
| Plain PostgreSQL | Yes | Supabase | No vendor lock-in; login, files and live updates are small enough to own |
| No ORM | Yes | Prisma, Drizzle | pg + SQL functions keep RLS working simply; fewer tools to learn |
| Better Auth for login | Yes | Own login code, Supabase Auth | Password hashing, sessions, rate limits and phone codes already built and maintained |
| pg-boss for jobs | Yes | pg_cron, Redis queues | No extra service; all server code in Node |
| Monorepo with shared Zod schemas | Yes | Separate repositories | One source for validation rules and types |

## 14. Open items

- Choose the SMS provider and test delivery to Ethio telecom and Safaricom Ethiopia numbers
- Confirm with the owner that hosting data outside Ethiopia is acceptable; if not, plan PostgreSQL in a local data center
- Choose the Render and R2 regions with the best response time from Ethiopia (test from Addis Ababa, Modjo and Hawassa)
- Test early in Week 1: creating a user with phone + temporary password through Better Auth's admin API (Better Auth requires an email on each user, so phone-only users get an internal placeholder address)
- Decide the offline sync tool for the mobile phase (e.g. PowerSync) once offline needs are confirmed
