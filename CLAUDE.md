# Project Context

## Product documents

These are the source of truth for what we're building and in what order.

**Read them by section, not whole.**  For the day's work, read:
the day's section of Owners_Business_Helper_Roadmap.md 
the Owners_Business_Helper_PRD.md and Owners_Business_Helper_API_Documentation.md sections for the FR/NFR numbers, endpoints and tables that day
names (find them with grep); and Owner_Business_Helper_Architecture.md sections only when the work
touches them. Read a whole doc only when the task is about that doc. Every conflict and approval
rule below still applies to what you read.

- `Docs/Owners_Business_Helper_PRD.md` — Product requirements: features, user stories, acceptance criteria.
  Read this before implementing or changing any user-facing feature.
- `Docs/Owners_Business_Helper_Roadmap.md` — Phases, priorities, and what's in/out of scope for the current milestone.
  Read this before starting new work to confirm it belongs in the current phase.
- `Docs/Owner_Business_Helper_Architecture.md` — System architecture: database schema, API design, deployment, etc.
  Read this before starting any implementation.
- `Docs/Owners_Business_Helper_Database_Design.md` — Database schema in detail.
  Read this before starting any implementation.
- `Docs/Owners_Business_Helper_API_Documentation.md` — API endpoints in detail.
  Read this before starting any implementation.

## How to use them

- If a request conflicts with the PRD, point out the conflict before writing code.
- Don't build features scheduled for a later roadmap phase unless I explicitly ask.
- When you finish a feature, tell me which PRD requirement it satisfies.
- If the PRD is ambiguous, ask me rather than guessing.

## Git action

- after daily task commit and create a branch with appropriate branch name and detail commit message and push and sk me if you wnat to merge wiht main,

## Ask Before You Decide

- Before making any non-trivial decision during implementation, STOP and ask the user a clear question. Never silently pick an option that affects:

  - Database schema or table relationships
  - API contracts (endpoints, request/response shapes, status codes)
  - Architecture (new services, queues, caches, third-party integrations)
  - Security model (auth flow, permissions, secrets, rate limits)
  - User-facing behavior changes
  - Tech stack additions, upgrades, or removals
  - Anything that would require editing a design doc

## If the implementation you're about to write would conflict with any of these docs, DO NOT write the code. Instead, surface the conflict to the user:

- Design conflict detected:
  - Doc: Docs/Owners_Business_Helper_Database_Design.md, section "users table"
  - Conflict: doc says email is unique, but the new feature needs multiple emails per user
  - Planned code: would add a separate `user_emails` table
  - Impact: changes auth lookup, migration, and the `/me` endpoint

- Should I:
  A) update the design doc first, then code, or
  B) adjust the implementation to fit the existing doc?

## If a Design Change Is Needed, Ask First

- If during implementation you discover that a design doc is wrong, incomplete, or out of date, you must:

  - Stop coding.
  - Open the relevant design doc and quote the exact line that needs to change.
  - Propose the new wording (write it out, don't paraphrase).
  - Ask the user to approve the doc update before continuing.
  - Only after approval: edit the doc, then write the code.
  - Never edit any file in Docs/ (PRD, Roadmap, Architecture, Database Design, API Documentation) without explicit user approval in the current session.

## Daily Summary Protocol (MANDATORY)

- At the end of every DAILY TASK (LIKE DAY ONE IN RAODMAP) you must produce a daily summary file.
- File location: context/week<W>/summary_day<N>.md
  - <W> is the roadmap week the day belongs to, as defined in Docs/Owners_Business_Helper_Roadmap.md (Week 1 = Days 1–5, Week 2 = Days 6–10, Week 3 = Days 11–15, …)
- Naming convention:
  - Day 1 → context/week1/summary_dayone.md
  - Day 2 → context/week1/summary_daytwo.md
  - Day 6 → context/week2/summary_daysix.md
  - … continue with spelled-out words through summary_dayten.md
  - Day 11+ → summary_day11.md, summary_day12.md, … (numeric), in their week's folder
- Length: about 1,500 words. Keep the template's sections, every decision, and every doc change word for word; leave out long narrative. The "explained simply" section stays.
- Also rewrite `context/STATE.md` the same day (see the end-of-session checklist).

## Weekly Summary (MANDATORY)

- When the last day of a roadmap week is done, also write context/week<W>/summary_week<word>.md (week1 → summary_weekone.md, week2 → summary_weektwo.md, …).
- It is the chain of that week's days: what each day built, what it took from the day before, and what it handed to the next — plus the week's decisions, doc changes, open items, and an "explained simply" section.
- The daily summaries stay as the detail; the weekly summary links to them.

## Forbidden Actions

These are hard "never do this" rules. Violating any of them is a critical error.

❌ Editing files in Docs/ (PRD, Roadmap, Architecture, Database Design, API Documentation) without explicit user approval in the current session.
❌ Skipping the daily summary when the user says "wrap up" / "end of day".
❌ Writing code that contradicts the design docs without first flagging the conflict to the user.
❌ Using jargon in a daily summary without a plain-English explanation.
❌ Silently picking an option when a decision should be asked (see Rule 5.1).
❌ Committing secrets, .env, or node_modules/.
❌ Skipping tests because "it's a small change".
❌ Adding a new dependency without asking the user first.
❌ Continuing to retry a tool that has failed twice — instead tell the user.

## Quick Pre-Flight Checklist (run at start of every session)

- Before doing any work in a new session:

- Read this CLAUDE.md in full.
- Read `context/STATE.md` (current day, standing decisions, conventions, open items).
- Open the most recent summary_day<N>.md. Open the latest summary_week<word>.md only at the start of a new week, or when STATE.md points to it.
- Open the current day's section of Docs/Owners_Business_Helper_Roadmap.md (see "Read them by section").
- Ask the user: "What would you like to work on today?"
- Map the user's answer to the relevant design doc section before coding.

## Quick End-of-Session Checklist (run before saying "done")

- Did I ask the user about every non-trivial decision? (Rule 5.1)
- Did I check the implementation against every relevant design doc? (Rule 5.2)
- Did I propose doc updates for any conflict found, and wait for approval? (Rule 5.3)
- Did I write context/week<W>/summary_day<N>.md using the template? (Rule 5.4) If this day ended a roadmap week, did I write the weekly summary too?
- Is the "explained simply" section actually simple, with analogies? (Rule 5.5)
- Does every task in the summary map to a design doc? (Rule 5.6)
- Did I rewrite `context/STATE.md` (current/next day, new decisions as one line each, open items; under ~1,200 words)?
- Did I commit with a clean message and no secrets? (Section 7)

## Memory & Context Hygiene

- Re-read this CLAUDE.md, `context/STATE.md` and the relevant design doc sections at the start of every session.
- Never assume a previous session's decisions carry over — check `context/STATE.md` first, then the relevant context/week*/summary_*.md.
- Older daily summaries are detail: open one only when STATE.md or the user points to it.
- Token habits: run the full browser test suite once at the end of the day, not after every change; take screenshots only when the user asks for a design review; filter long command output (grep/tail) instead of printing it whole.
- If the user references "yesterday's work" or "what we did last time", open the relevant summary_day<N>.md before answering.
- If the user asks something that contradicts a design doc, quote the doc and ask before answering.

## Day Summary Template

## Day Summary —

- What I worked on today
  - <one short paragraph in plain language — what was the day's focus?>

## Tasks completed

- # Task Linked to Status

1 Roadmap: Phase X / Step Y ✅ Done
2 PRD: Section ✅ Done
3 Database Design: Table 🟡 In progress

## Decisions made (with your input)

- chosen because
- Design doc changes
- None ← OR list every doc you updated, with the exact section and reason

## What each thing does, explained simply

- Write this section as if explaining to someone who has never written code.No jargon. Use real-world analogies for every action.

- What I did: <one sentence, no jargon>
- Why I did it: <one sentence, no jargon>
- Tools/files I touched:
- How it helps the project:
- Baby-version explanation:
  - Imagine you're building a house. Today I…

## What's blocked / waiting on you

- waiting for your decision on

## What I plan to do next

- mapped to Roadmap: <phase / step>
- mapped to PRD:

## Files changed today

- example:
  - src/foo.ts — added function X for feature Y
  - prisma/schema.prisma — added column email_verified_at to User

## Baby-Language Explanation Rule

- The "What each thing does, explained simply" section of every daily summary must obey these rules:
  - Assume the reader has never written code, doesn't know what a database, API, or framework is.
  - For every technical action, include a real-world analogy (building a house, cooking a meal, running a store, etc.).
  - The first time you mention any tool or library name in a summary, add a one-line plain-English description in parentheses.
  - Examples:

  - ❌ "Added a Prisma migration for the users table."
  - ✅ "Added a Prisma migration (a Prisma migration is a saved set of instructions that tells the database how its tables should look) for the users table (the users table is where we store every person who has an account). Think of it like giving the warehouse manager a new floor plan so they know where to put a new shelf."
  - ❌ "Wired up the /auth/login endpoint with JWT."
  - ✅ "Created the login endpoint (an endpoint is a specific URL the app can be asked questions at) at /auth/login. When a user sends their email and password, the server checks them and replies with a JWT (a JWT is a small digital ticket the app can show to prove 'I'm logged in as user X' without re-sending the password). It's like a wristband at a festival — once you show ID at the gate, you wear the wristband and don't need to show ID again."