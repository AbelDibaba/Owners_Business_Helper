# Week Summary — Week 4 (Days 16–20): EV pipelines, units, simultaneous entries

**Done when** (Roadmap Week 4): "a batch can go from order to "in stock" by either path, and two people recording the same stage get the conflict screen." ✅ Both halves pass, each with its own browser test: `e2e/week4-stock.spec.ts` and `e2e/week4-conflicts.spec.ts`. Every item on the week's list is built. The last one, outside-party access, has its own test too (`e2e/week4-agent.spec.ts`).

Daily detail: [Day 16](summary_day16.md) · [Day 17](summary_day17.md) · [Day 18](summary_day18.md) · [Day 19](summary_day19.md) · [Day 20](summary_day20.md)

## The chain of days

### Day 16: Pipelines
- **Took from Week 3:** records that carry files, notes and history.
- **Built:**
  - pipelines (named stage lists), with ready-made "Import from China" (9 stages, code SH) and "Local assembler" (3 stages, code LA);
  - owner editing of stages, where a removed stage is archived, not deleted.
- **Handed on:** the tracks shipments would run on.

### Day 17: Shipments and purchase orders
- **Took:** pipelines.
- **Built:**
  - bajaj models; purchase orders with lines and a worked-out total;
  - an order can start a shipment;
  - recording stages (skipping allowed, with a warning); the furthest stage counts; the last stage = done;
  - "already recorded" is refused, naming who recorded it.
- **Handed on:** shipments with stage entries, ready for conflict handling.

### Day 18: Conflicts and live updates
- **Took:** stage entries and the "already recorded" refusal.
- **Built:**
  - the conflict screen (Confirm it / Correct it with mine / Keep it, save nothing);
  - confirm, correct and cancel buttons on each entry;
  - the live "… is updating this shipment now" label over `/api/v1/live`;
  - moving a shipment to another pipeline;
  - side-by-side "Keep theirs / Use mine" on edits.
- **Handed on:** the second half of "Done when" (tested), and the rule for who may record and correct stages, which Day 20 extended to outside parties.

### Day 19: Bajajs (units) and receiving
- **Took:** purchase orders and shipments.
- **Built:**
  - units one by one or pasted in bulk, with numbers optional;
  - move, give to a dealer, mark sold, with a history of every move;
  - receiving an order into stock in parts (the order becomes received and the shipment done);
  - quick log → bajaj; the Today "Bajajs" card.
- **Handed on:** the first half of "Done when" (tested), and a complete order-to-stock path.

### Day 20: The clearing agent's access, history everywhere
- **Took:** shipments, the stage rules, and the activity feed from Week 2.
- **Built:**
  - Outside access on the shipment page (an "Outside party" role, a temporary password, a grant on one shipment);
  - the agent's "Shipments shared with you" home: record stages, add files;
  - removing access;
  - history that shows "by phone" or "directly";
  - history on money entries and contacts;
  - stored owner notices when someone else records a stage.
- **Hands on to Week 5:** the stored notices that Week 5 turns into in-app and Telegram messages. Week 5's "Done when" is exactly "the owner gets a Telegram message when the clearing agent records a stage".

## Decisions this week (one line each)

- Pipelines: one code prefix per pipeline; two ready-made pipelines; removed stages are archived.
- Orders: statuses open / received / cancelled; a pipeline picker (Import from China suggested for imports, Local assembler for local purchases, or none).
- Stages: skipping allowed with a warning; the furthest stage counts; a stage recorded twice is refused, and the conflict screen offers confirm / correct / keep.
- Who confirms: anyone who may record stages confirms others' entries and corrects or cancels their own; the owner may correct or cancel any.
- Live: WebSocket at `/api/v1/live`, with the token in the first message (never in the address); presence plus "changed → reload".
- Units: numbers optional and upper-cased; chassis unique per business; bulk add by pasting lines (≤ 200, all or none); sold keeps buyer + date + price (price hidden without money visibility).
- Receiving: in parts; all arrived → order received, shipment done.
- Outside access: given from the shipment page by the owner; the agent may view, record stages and add files; it lasts until the owner removes it.
- History: shows the source; it now covers money entries and contacts; owner notices are stored (shown in Week 5).

## Doc changes this week

All approved by you on the day. The exact wording is in each daily summary.
- **Database Design:**
  - `pipeline_def` gained `code_prefix` (Day 16);
  - `purchase_order` statuses (Day 17);
  - the `unit` and `unit_movement` rows (Day 19).
- **API §7:**
  - pipelines and stages rows (Day 16);
  - record access GET/POST and DELETE rows (Day 20).
- **API §8:**
  - purchase-orders row (Day 17);
  - receive and move rows; new units/summary row (Day 19).
- **API §13:**
  - notes on shipments and orders (Day 17);
  - pipelines "approve / decide" and the stage entries paragraph (Day 18).
- **API §10:** the live paragraph (Day 18).
- **API §5 and §1 (Day 20):**
  - grants actions add `add_files`;
  - `/me` gains `contactId`;
  - the activity row gains `source`.

## Open items carried into Week 5

- **Staging:** merge Day 20, run migration `20261227000000` on staging and redeploy. Then, by hand on two phones: the live label, and the agent recording a stage.
- **Notifications:** stored since Week 2. Week 5 shows them in the app and sends them by Telegram; stage alerts (overdue `maxDays`).
- **Outside parties later:**
  - the §5 members/grants endpoints (access is given from the shipment page instead);
  - grants on units;
  - the agent can't see the names of contacts mentioned in a shipment.
- **Pipelines later:** required documents per stage; "applies to sourcing"; editing order lines on screen; order prices visible to all module members.
- **Units later:** quantity products (stock module); a full sale record (sales module); landed cost (COST-1, P2).
- **Settings hardening:** trim line breaks from env settings (`config.ts`).
- **Amharic review** of the new text.
- **Old browser test titles** that say "his" for people (offered to change to "their").
- **Security items** (inactivity sign-out, rate limit) and **housekeeping**, as before.

## What the week did, explained simply

Imagine the bajaj business is a shop that buys bajajs from China and from a local workshop.
- **Monday (Day 16):** we drew the **route maps** on the wall: "China → Djibouti → Modjo → warehouse" and "workshop → ready → delivered". Each map has stops, and you can redraw them without erasing old trips.
- **Tuesday (Day 17):** we started writing **order slips** to suppliers. Each slip gets a **tracking card** that moves along the route map as news comes in. If two people try to stamp the same stop, the second is told "already stamped by Abebe yesterday".
- **Wednesday (Day 18):** when two people stamp the same stop, a **referee** now shows both stamps side by side and asks which is right. A little light over each card says "Kebede is writing on this right now", so people don't write over each other.
- **Thursday (Day 19):** each bajaj that arrives gets a **name tag** (its chassis number) and a **diary** of where it has been: warehouse, dealer, sold to whom. The delivery note is ticked off as bajajs arrive, even in parts.
- **Friday (Day 20):** the clearing agent got a **key to one room**: the tracking card of their shipment. They stamp the stops themselves, and every stamp says whether it came "by phone" or "directly". The owner can take the key back any time. Every folder in the office now has its own diary.
