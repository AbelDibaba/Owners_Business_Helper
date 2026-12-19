# Owner Business Helper – API Documentation

Dec 15, 2026 · REST API v1 · Companion to `PRD.md`, `Database_Design.md` and `Architecture.md`

The API is a JSON REST API served by the Node.js (Fastify) back end at `/api/v1`. Every endpoint needs a signed-in user, and every response respects the user's business memberships, role permissions and money visibility. This document covers conventions, the main flows in detail, and the full endpoint list; the live OpenAPI reference is generated from the code at `/api/docs`.

## 1. Conventions

| Topic | Rule |
| --- | --- |
| Base URL | `https://api.<domain>/api/v1` (staging: `https://api-staging.<domain>/api/v1`) |
| Format | JSON in and out, UTF-8. Field names in camelCase |
| Authentication | `Authorization: Bearer <session token>` on every request except sign-in. The token comes from Better Auth's `set-auth-token` response header at sign-in |
| Business scope | Business data lives under `/businesses/{businessId}/...`. The owner's General space uses `businessId = general` where allowed (tasks, calendar, notes, contacts) |
| IDs | UUIDs. For creates, the client may send its own `id` (UUID v7); sending the same `id` again returns the existing record with `200` instead of creating a duplicate (safe retries and offline sync) |
| Readable codes | Records also have a `code` (e.g. `SH-012`) set by the server |
| Dates | Business dates as `YYYY-MM-DD` (Gregorian); timestamps as ISO 8601 UTC. Responses add `etDate` (Ethiopian calendar, e.g. `2019-04-05`) next to important dates |
| Money | `{ "amount": "125000.00", "currency": "ETB" }`; amounts are strings to avoid rounding. Foreign amounts also carry `fxRate` and `amountEtb`. Fields are `null` when the user may not see money |
| Versions | Every record has `version` (integer). Updates must send the `version` they read |
| Information source | Writes may include `source: { type, contactId }` where `type` is `owner`, `staff`, `outside_by_phone`, `outside_direct` or `system`; default is the user's own role |
| Lists | Cursor pagination: `?limit=50&cursor=<nextCursor>`; responses return `{ data: [...], nextCursor }`. `limit` max 200 |
| Filtering and sorting | Query parameters per resource (e.g. `?status=open&priority=urgent&sort=-createdAt`) |
| Search | `?q=` on lists that support it (contacts, units, records) |
| Archiving | `DELETE` archives a record (sets `archivedAt`); nothing is hard-deleted. `?includeArchived=true` shows archived records |
| Language | `Accept-Language: am` or `en` for error messages and list labels |
| Rate limits | 300 requests per minute per user; 5 OTP requests per hour per phone. `429` with `Retry-After` when exceeded |

### Errors

All errors use one shape:

```json
{
  "error": {
    "code": "VERSION_CONFLICT",
    "message": "This shipment was changed by someone else after you opened it.",
    "details": { }
  }
}
```

| HTTP | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Input fails validation; `details.fields` lists each problem |
| 401 | `UNAUTHENTICATED` | Missing or expired token |
| 403 | `FORBIDDEN` | No membership in the business, or the role lacks the permission |
| 403 | `APPROVAL_REQUIRED` | The action needs approval; `details.escalationId` is the approval request created |
| 404 | `NOT_FOUND` | Record does not exist or the user cannot see it |
| 409 | `VERSION_CONFLICT` | `version` sent is out of date; `details.current` holds the record as it is now |
| 409 | `STAGE_ALREADY_RECORDED` | The stage was already recorded; `details.existing` holds that entry |
| 409 | `DUPLICATE_SUSPECTED` | A similar money entry or contact exists; `details.matches` lists them. Resend with `confirmDuplicate: true` to save anyway |
| 409 | `ALREADY_EXISTS` | A unique value is taken (e.g. chassis number) |
| 422 | `BUSINESS_RULE` | A rule is broken (e.g. credit limit exceeded, stock would go negative); `details.rule` names it |
| 429 | `RATE_LIMITED` | Too many requests |
| 500 | `INTERNAL` | Unexpected error; `details.requestId` for support |

## 2. Authentication

Login and sessions are handled by Better Auth inside the API, mounted at `/api/v1/auth`; these endpoints use Better Auth's own request and error format. At MVP a user signs in with phone and password. Until the SMS provider is set up, the owner gives each new user a temporary password by hand; `GET /me` returns `mustChangePassword`, and the web app asks the user to change it before anything else. One-time SMS codes are added later (see Roadmap).

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/auth/sign-in/phone-number` | Better Auth: `{ phoneNumber, password }`; the session token comes back in the `set-auth-token` header. A wrong phone or password gets the same answer for both; rate limited |
| POST | `/auth/sign-out` | Better Auth: ends the current session |
| POST | `/auth/change-password` | Better Auth: `{ currentPassword, newPassword, revokeOtherSessions: true }`; the API then clears `mustChangePassword` |
| GET | `/me` | Current user's profile, memberships (business, role, permissions, `canSeeMoney`, `contactId` when the person is an outside party there) and settings |
| PATCH | `/me` | Update name, language, notification settings |
| POST | `/me/telegram-link` | Returns a one-time code (valid 15 minutes) and the bot link `https://t.me/<bot>?start=<code>`; the person taps Start in Telegram to connect |
| DELETE | `/me/telegram-link` | Disconnect Telegram (sending /stop to the bot does the same) |
| POST | `/me/push-subscriptions` | Save a Web Push subscription for this browser |
| DELETE | `/me/push-subscriptions/{id}` | Remove it |

**Example: `GET /me`**

```json
{
  "id": "0193b0c2-...",
  "fullName": "Abebe Kebede",
  "phone": "+2519XXXXXXXX",
  "language": "am",
  "mustChangePassword": false,
  "account": { "id": "0193...", "name": "Abebe Group", "isOwner": true },
  "memberships": [
    { "businessId": "b-ev", "businessName": "Sanpolo EV", "role": "Owner", "canSeeMoney": true, "permissions": ["*"] },
    { "businessId": "b-sacco1", "businessName": "Hawassa SACCO", "role": "Owner", "canSeeMoney": true, "permissions": ["*"] }
  ]
}
```

`mustChangePassword` (boolean) is true while an owner-issued temporary password is in use. `permissions` is `["*"]` for the owner; for anyone else it lists `module.action` strings from their role, for example `["escalations.view", "escalations.create"]`.

## 3. Owner dashboard

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/dashboard/today` | Everything needing the user today across their businesses: approvals, urgent escalations, due and overdue tasks and follow-ups, deadlines, missed reports, alerts. `?businessId=` and `?locationId=` filter it (a location narrows it to that location's business). `dueAndOverdue` items: `task` (due today or earlier; the owner sees every business's tasks, others the tasks assigned to them), `stage_limit` (a shipment past its stage's `maxDays`, or within 2 days of it), `document` (expires within 30 days) |
| GET | `/dashboard/money?date=` | Money in, out and balance per business and channel for a day, in ETB (each entry's `amountEtb`). `?locationId=` narrows it to one location. People without money visibility get the totals of the entries they recorded themselves |
| GET | `/dashboard/businesses` | One summary card per business (figures depend on the modules switched on): open escalations, overdue tasks, money this week (Monday to today, in ETB; own entries without money visibility), setup checklist progress, documents expiring within 30 days, and `etDate` for today. With pipelines on: active shipments per current stage, and money tied up in their open purchase orders (per currency, shown only to people who can see money). With units on: units per status. `?businessId=` and `?locationId=` filter it as on `/dashboard/today` (a location also narrows money and units to that location) |
| GET | `/search?q=` | Search across codes, contacts, units (chassis), records the user can see |

**Example: `GET /dashboard/today` (shortened)**

```json
{
  "date": "2026-12-15",
  "etDate": "2019-04-06",
  "waitingForMe": [
    { "type": "escalation", "id": "...", "code": "ES-031", "businessName": "Hawassa SACCO", "title": "Loan request 900,000 ETB needs approval", "priority": "urgent" }
  ],
  "dueAndOverdue": [
    { "type": "task", "id": "...", "title": "Pay clearing agent balance", "dueDate": "2026-12-14", "overdue": true },
    { "type": "stage_limit", "id": "...", "code": "SH-012", "title": "Free storage at Modjo ends in 2 days" }
  ],
  "money": [
    { "businessName": "Soft drinks", "in": { "amount": "184500.00", "currency": "ETB" }, "out": { "amount": "62000.00", "currency": "ETB" } }
  ],
  "missedReports": [ { "businessName": "Hawassa SACCO", "reportName": "Weekly summary", "periodEnd": "2026-12-13" } ]
}
```

## 4. Account, businesses and settings

Owner-only unless the owner delegates the permission.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/templates` | Built-in and saved business templates |
| POST | `/templates` | Save a business setup as a template (`fromBusinessId`) |
| GET | `/businesses` | Businesses the user belongs to |
| POST | `/businesses` | Create a business, optionally from `templateId` (creates modules, lists, pipelines and setup checklist); accepts `color` and `icon` (see Database Design, `business`) |
| GET | `/businesses/{businessId}` | Business details and settings |
| PATCH | `/businesses/{businessId}` | Update details, `runMode`, `status` (registering, active, paused, closed), `color`, `icon`, settings (incl. `holdToConfirmAbove`) |
| DELETE | `/businesses/{businessId}` | Archive the business |
| GET, PUT | `/businesses/{businessId}/modules` | List or switch modules on and off |
| GET, POST | `/businesses/{businessId}/locations` | List or add locations (showroom, warehouse, store, office) |
| PATCH, DELETE | `/businesses/{businessId}/locations/{id}` | Update or archive a location |
| GET, POST | `/businesses/{businessId}/checklist` | Setup checklist items |
| PATCH | `/businesses/{businessId}/checklist/{id}` | Tick or edit an item |
| GET, POST | `/businesses/{businessId}/custom-fields` | Custom field definitions (`recordType`, `key`, labels, type, options) |
| PATCH, DELETE | `/businesses/{businessId}/custom-fields/{id}` | Edit or archive |
| GET | `/businesses/{businessId}/lists/{listKey}` | Options of a configurable list (e.g. `money_category`, `escalation_type`, `container_type`) |
| POST, PATCH | `/businesses/{businessId}/lists/{listKey}[/{id}]` | Add or edit options |
| GET, POST | `/businesses/{businessId}/approval-rules` | Approval rules (`recordType`, `condition`, approver) |
| PATCH, DELETE | `/businesses/{businessId}/approval-rules/{id}` | Edit or remove |

## 5. Users, roles and access

| Method | Path | Purpose |
| --- | --- | --- |
| GET, POST | `/roles` | List roles; create a custom role |
| PATCH | `/roles/{id}` | Change a role's permissions (`[{ module, action, scope }]`) |
| GET | `/businesses/{businessId}/members` | Members of a business |
| POST | `/businesses/{businessId}/members` | Invite a person by phone: `{ phone, fullName, roleId, canSeeMoney, locationIds, contactId? }`. Creates the user if new; `contactId` links an outside party such as the clearing agent. A new user gets a temporary password, returned once in the response as `temporaryPassword` for the owner to give to the person by hand; it must be changed at first login |
| POST | `/businesses/{businessId}/members/{userId}/reset-password` | Owner only: sets a new temporary password, returned once as `temporaryPassword`, and signs the user out everywhere |
| PATCH | `/businesses/{businessId}/members/{membershipId}` | Change role, money visibility, locations, expiry |
| DELETE | `/businesses/{businessId}/members/{membershipId}` | Remove access (archived, history kept) |
| GET, POST | `/businesses/{businessId}/members/{membershipId}/grants` | Record-level access for outside parties: `{ recordType: "pipeline_record", recordId, actions: ["view","record_stage","add_files"] }` |
| DELETE | `/businesses/{businessId}/members/{membershipId}/grants/{grantId}` | Revoke a grant |

## 6. Shared building blocks

All paths below are under `/businesses/{businessId}`. Each resource supports `GET` list, `POST` create, `GET /{id}`, `PATCH /{id}` (with `version`) and `DELETE /{id}` (archive) unless noted.

| Resource | Path | Extra endpoints and filters |
| --- | --- | --- |
| Contacts | `/contacts` | Filters `type`, `q`. `GET /contacts/{id}/summary` shows balances, open records and agreements for that contact. A contact whose phone matches another contact's phone in the same business (or General space) answers `409 DUPLICATE_SUSPECTED`; resend with `confirmDuplicate: true` |
| Escalations | `/escalations` | Filters `status`, `type`, `priority`. `POST /escalations/{id}/decision` (see below) |
| Tasks | `/tasks` | Filters `assignee=me`, `status`, `due=today|overdue|week`. `POST /tasks/{id}/complete` |
| Report forms | `/report-forms` | Owner defines fields and frequency |
| Report submissions | `/report-submissions` | Filters `formId`, `period`. `POST /report-submissions/{id}/submit`, `POST /report-submissions/{id}/review` with `ownerComment` |
| Money entries | `/money-entries` | Filters `from`, `to`, `direction`, `channel`, `categoryId`, `locationId`. Duplicate check (see below) |
| Daily closings | `/daily-closings` | `POST` closes a day for a location: server computes totals, client sends `countedCash` |
| Calendar events | `/calendar-events` | Filters `from`, `to`, `type`. `GET /calendar?from=&to=` (top level) merges all businesses |
| Documents | `/documents` | `POST /documents/upload-url` and `GET /documents/{id}/download-url` (see below). Filters `recordType`, `recordId`, `expiringWithinDays` |
| Notes | `/notes` | Filters `recordType`, `recordId`, `isDecision` |

### Escalation decision

`POST /businesses/{businessId}/escalations/{id}/decision`

```json
{
  "version": 3,
  "decision": "approve",
  "note": "Approved. Check the guarantors first.",
  "createTask": { "title": "Check guarantors for loan ES-031", "assigneeUserId": "...", "dueDate": "2026-12-17" }
}
```

`decision` is `approve`, `reject`, `comment` or `convert_to_task`. Response: the updated escalation (and the task when created). The person who raised it is notified.

### Quick log

`POST /businesses/{businessId}/quick-logs` with `{ id?, text, amount?, currency?, contactId? }` saves anything that does not fit a form yet (`businessId` may be `general`); photos are then attached with the normal upload flow using `recordType: "quick_log"` (business quick logs only). `PATCH /businesses/{businessId}/quick-logs/{id}` edits or archives one until it is converted (its author or `notes.edit`). `POST /businesses/{businessId}/quick-logs/{id}/convert` with `{ recordType, businessId?, data }` turns it into a proper record (task, money entry, unit, escalation, ...): `data` is the body the record's own create endpoint takes, `businessId` picks the business when converting a General quick log into anything but a task, its files move to the new record, and the two are linked. `GET /quick-logs?unconverted=true` lists what is still waiting; amounts are shown only to people who can see money, and to the author.

All create endpoints accept incomplete records: only the minimum fields are required, and the response includes `missing` (fields worth completing) as a hint.

### Documents (file upload)

1. `POST /businesses/{businessId}/documents/upload-url` with `{ recordType, recordId, fileName, mimeType, sizeBytes }` returns `{ documentId, uploadUrl, uploadToken, expiresAt }`. Allowed types are photos (JPEG, PNG, WebP, HEIC) and PDF.
2. The browser uploads the file directly to Cloudflare R2 with `uploadUrl`.
3. `POST /businesses/{businessId}/documents/{documentId}/complete` with `{ uploadToken, docType, title, issueDate, expiryDate }` checks that the file arrived, then creates the document and logs activity. No document row exists until this step.
4. `GET /businesses/{businessId}/documents/{id}/download-url` returns a link valid for 5 minutes.

Maximum file size 20 MB; images are compressed in the browser first.

### Money entry with duplicate check

`POST /businesses/{businessId}/money-entries`

```json
{
  "id": "0193b0d1-...",
  "entryDate": "2026-12-15",
  "direction": "out",
  "amount": "45000.00",
  "currency": "ETB",
  "channel": "bank",
  "categoryId": "cat-clearing",
  "contactId": "c-agent-1",
  "related": { "recordType": "pipeline_record", "recordId": "rec-sh012" },
  "referenceNo": "CBE-88812",
  "description": "Clearing agent fee SH-012",
  "source": { "type": "owner" }
}
```

If an entry of the same business with the same date, direction and amount exists (and the same related record, when one is given), the response is `409 DUPLICATE_SUSPECTED` with `details.matches`. The check covers every entry of the business; `details.matches` lists only entries the user may see, and `details.hiddenMatches` counts the rest. Sending the same body with `"confirmDuplicate": true` saves it. If the amount is above an approval rule's limit, the response is `403 APPROVAL_REQUIRED` and an approval escalation is created.

## 7. Pipelines (EV shipments and any staged flow)

| Method | Path | Purpose |
| --- | --- | --- |
| GET, POST | `/businesses/{businessId}/pipelines` | Pipeline definitions (EV shipment, dealer onboarding, ...) with `name`, `recordLabel`, `codePrefix`. `POST` with `{ "readyMade": "import_from_china" }` or `"local_assembler"` adds a ready-made pipeline with its stages |
| PATCH | `/businesses/{businessId}/pipelines/{pipelineId}` | Rename, edit |
| GET, PUT | `/businesses/{businessId}/pipelines/{pipelineId}/stages` | Read or replace the ordered stage list (`id` for existing stages, `name`, `maxDays`, `isOptional`, `isFinal`, `requiredDocTypes`, `appliesToSourcing`). Stages left out of the new list are archived, not deleted, so history keeps them |
| GET, POST | `/businesses/{businessId}/records` | Pipeline records; filters `pipelineId`, `stageId`, `status`, `overdueStage=true`, `q` |
| GET, PATCH, DELETE | `/businesses/{businessId}/records/{recordId}` | One record (includes current stage, stage history, documents, costs, units, activity) |
| GET | `/businesses/{businessId}/records/{recordId}/stage-events` | Stage history, newest first |
| POST | `/businesses/{businessId}/records/{recordId}/stage-events` | Record that a stage was reached. Stages may be skipped or recorded out of order; the response lists `skippedStages` as a warning, never an error |
| POST | `/businesses/{businessId}/records/{recordId}/change-pipeline` | Move a record to another pipeline (e.g. an order switched from import to local purchase); history is kept |
| GET, POST | `/businesses/{businessId}/records/{recordId}/access` | Outside parties who can reach this record, and giving access (owner only): `{ contactId }` invites the contact's phone as an outside party when needed (built-in "Outside party" role with no module rights; a new login's `temporaryPassword` is returned once) and grants `["view","record_stage","add_files"]` on this record |
| DELETE | `/businesses/{businessId}/records/{recordId}/access/{grantId}` | Remove that access (owner only; kept in history) |
| POST | `/businesses/{businessId}/records/{recordId}/stage-events/{eventId}/confirm` | Confirm an entry (pending or made by someone else) |
| POST | `/businesses/{businessId}/records/{recordId}/stage-events/{eventId}/correct` | Correct an entry: creates a new entry, the old one becomes `corrected` |
| POST | `/businesses/{businessId}/records/{recordId}/stage-events/{eventId}/cancel` | Cancel a wrong entry (kept in history) |

### Recording a stage, and what happens if someone else already did

`POST /businesses/b-ev/records/rec-sh012/stage-events`

```json
{
  "id": "0193b0e4-...",
  "stageId": "stg-at-modjo",
  "occurredOn": "2026-12-14",
  "note": "Container MSKU1234567 arrived, agent called",
  "source": { "type": "outside_by_phone", "contactId": "c-agent-1" }
}
```

**201 Created** when the stage was not recorded yet:

```json
{
  "id": "0193b0e4-...",
  "stageId": "stg-at-modjo",
  "stageName": "At Modjo",
  "occurredOn": "2026-12-14",
  "status": "recorded",
  "enteredBy": { "id": "u-owner", "name": "Abebe Kebede" },
  "source": { "type": "outside_by_phone", "contactName": "Kidus Clearing" },
  "record": { "id": "rec-sh012", "code": "SH-012", "currentStage": "At Modjo", "version": 8 }
}
```

**409 STAGE_ALREADY_RECORDED** when the clearing agent saved it a minute earlier:

```json
{
  "error": {
    "code": "STAGE_ALREADY_RECORDED",
    "message": "\"At Modjo\" was already recorded by Kidus Clearing at 10:02.",
    "details": {
      "existing": {
        "id": "0193b0e3-...",
        "occurredOn": "2026-12-14",
        "status": "pending_confirmation",
        "enteredBy": { "name": "Kidus Clearing" },
        "createdAt": "2026-12-15T07:02:11Z"
      },
      "actions": ["confirm", "correct", "cancel"]
    }
  }
}
```

The app then calls `.../confirm` on the existing entry, or `.../correct` with the owner's details. When the business requires confirmation of outside entries, entries by outside parties start as `pending_confirmation` and appear in the owner's "Waiting for me".

### Costs and landed cost

| Method | Path | Purpose |
| --- | --- | --- |
| GET, POST | `/businesses/{businessId}/records/{recordId}/costs` | Costs of a shipment (`costType`, money, optional `moneyEntryId`) |
| PATCH, DELETE | `/businesses/{businessId}/records/{recordId}/costs/{costId}` | Edit or archive |
| POST | `/businesses/{businessId}/records/{recordId}/allocate-costs` | Allocate all costs to the shipment's units: `{ "method": "by_value" }` or `by_count`. Returns landed cost per unit |
| GET | `/businesses/{businessId}/records/{recordId}/landed-cost` | Breakdown per cost type and per unit |

## 8. Purchasing, products, units and stock

| Method | Path | Purpose |
| --- | --- | --- |
| GET, POST | `/businesses/{businessId}/purchase-orders` | Orders to suppliers, local assemblers or plants (with lines: `productId`, `quantity`, `unitPrice`; `total` is worked out from the lines). `sourcingType`: import, local_purchase, other. `pipelineId` starts a pipeline record (shipment) for the order in that pipeline; the app suggests "Import from China" for imports and "Local assembler" for local purchases, and any order may have none. Filters `status`, `supplierId`, `sourcingType` |
| GET, PATCH, DELETE | `/businesses/{businessId}/purchase-orders/{id}` | One order |
| POST | `/businesses/{businessId}/purchase-orders/{id}/receive` | Receive goods, all at once or in parts: `{ locationId?, receivedOn?, lines: [{ productId, quantity, units?: [{ serialNo?, motorNo?, batteryNo? }] }] }`. Each bajaj becomes one unit, `in_stock` at the location, linked to the order and its shipment; numbers can be filled in later. The order becomes `received` when every line has arrived, and its shipment is marked done. More than ordered → 422 `over_received`. (Stock movements for quantity products come with the stock module.) |
| GET, POST | `/businesses/{businessId}/products` | Products (bajaj models, spare parts, drink products) |
| PATCH, DELETE | `/businesses/{businessId}/products/{id}` | Edit or archive |
| GET, POST | `/businesses/{businessId}/units` | Tracked units; filters `status`, `locationId`, `holderContactId`, `recordId`, `q` (chassis, motor, battery numbers) |
| POST | `/businesses/{businessId}/units/bulk` | Add many units at once (e.g. from a shipment's packing list) |
| GET | `/businesses/{businessId}/units/summary` | Number of units per status (used by the Today card); `?locationId=` narrows it to one location |
| GET, PATCH | `/businesses/{businessId}/units/{id}` | One unit with movement history, cost, sale and service cases |
| POST | `/businesses/{businessId}/units/{id}/move` | Move a unit: `{ version, toLocationId?, toContactId?, newStatus, movedOn?, price?, currency?, note? }` (e.g. issue to a dealer, or mark sold with the buyer as `toContactId` and an optional sale price). Every move is kept in the unit's history |
| GET, POST | `/businesses/{businessId}/stock-movements` | Quantity movements: `receipt`, `dispatch`, `return`, `damage`, `expiry`, `adjustment`, `transfer` |
| GET | `/businesses/{businessId}/stock-balances` | Current quantity per product and location; `?belowReorder=true` |

## 9. Sales, transport, empties and partners

| Method | Path | Purpose |
| --- | --- | --- |
| GET, POST | `/businesses/{businessId}/sales` | Sales and deliveries (with lines). `saleType`: cash, installment, financed, dealer, credit. Installment and credit sales create receivables |
| GET, PATCH, DELETE | `/businesses/{businessId}/sales/{id}` | One sale |
| GET, POST | `/businesses/{businessId}/trips` | Hired truck trips. Filters `status`, `transporterId`, `from`, `to` |
| GET, PATCH | `/businesses/{businessId}/trips/{id}` | One trip with its deliveries, empties and payments |
| POST | `/businesses/{businessId}/trips/{id}/depart` | Mark loaded and on the road (creates dispatch stock movements) |
| POST | `/businesses/{businessId}/trips/{id}/reconcile` | Close the trip (see below) |
| GET | `/businesses/{businessId}/transporters/report` | Cost per case and per trip by transporter for a period |
| GET, POST | `/businesses/{businessId}/empties` | Empties entries (bottles and crates out, in, broken) |
| GET | `/businesses/{businessId}/empties/balances` | Outstanding empties and deposits per shop and per plant |
| GET, POST | `/businesses/{businessId}/agreements` | Agreements with dealers, agents, transporters, suppliers |
| GET, PATCH, DELETE | `/businesses/{businessId}/agreements/{id}` | One agreement |
| GET | `/businesses/{businessId}/partners/{contactId}/statement?from=&to=` | Dealer or agent statement: units issued, sold, returned, commissions, money owed both ways |
| GET | `/businesses/{businessId}/commissions` | Commissions earned; `POST /commissions/{id}/pay` links a money entry |
| GET, POST | `/businesses/{businessId}/receivables` | Money owed to the business. Filters `contactId`, `status`, `aging=30|60|90` |
| POST | `/businesses/{businessId}/receivables/{id}/payments` | Record a payment (creates the money entry and updates the balance in one transaction) |
| GET, POST | `/businesses/{businessId}/follow-ups` | Collection calls and promises; filters `due=today|overdue` |
| GET | `/businesses/{businessId}/receivables/aging` | Aging summary per contact |
| GET, POST | `/businesses/{businessId}/service-cases` | Maintenance and warranty cases (linked to a unit) |
| PATCH | `/businesses/{businessId}/service-cases/{id}` | Update status, supplier claim |
| POST | `/businesses/{businessId}/service-cases/{id}/parts` | Parts used (creates stock movements) |

### Trip reconciliation

`POST /businesses/b-drinks/trips/{id}/reconcile`

```json
{
  "version": 5,
  "casesReturned": 12,
  "cashCollected": { "amount": "118400.00", "currency": "ETB" },
  "transportPaid": { "amount": "9000.00", "currency": "ETB", "channel": "cash" },
  "note": "2 cases broken on the road"
}
```

The server checks that cases loaded = delivered + returned + damaged and that cash collected = cash sales on the trip. Response includes `differences` (cases and cash), `costPerCase`, and `status: "reconciled"`. A difference above the business's tolerance creates an escalation for the owner.

## 10. Activity, followers and notifications

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/businesses/{businessId}/activity` | Activity feed; filters `recordType`, `recordId`, `actorType=outside`, `from`. Each item has `source`: `type` (owner, staff, outside_by_phone, outside_direct) and `contact` (the outside party, if any) |
| GET | `/activity` | Combined feed across the user's businesses |
| GET, PUT | `/followers/{recordType}/{recordId}` | Your follow level on a record (`level`: all, outside_only, none; `automatic` is true while you follow it as the owner, its creator or a task's assignee without having chosen) and changing it: `{ "level": "all" | "outside_only" | "none" }` |
| GET | `/notifications` | The user's notifications, newest first, with `unreadCount`; `?unread=true`. Each item carries its activity (action, record, who, source) so the app shows it in the user's language |
| POST | `/notifications/{id}/read` | Mark one read |
| POST | `/notifications/read-all` | Mark all read |
| GET, PUT | `/notification-preferences` | The person's general setting: `{ "telegram": { "linked": true, "enabled": true, "bot": "<bot username>" }, "quietHours": { "from": "22:00", "to": "07:00" } \| null }`; PUT `{ "telegramEnabled": boolean, "quietHours": { "from", "to" } \| null }`. Per-business and per-event choices are P2 |
| GET | `/sync-conflicts` | Unresolved conflicts from offline entries |
| POST | `/sync-conflicts/{id}/resolve` | `{ "resolution": "kept_server" | "kept_mine" | "merged", "data": {...} }` |

Live updates come over the API's WebSocket at `/api/v1/live`. The first message must be `{ "type": "auth", "token": "<session token>" }` (the token never goes in the address); the connection closes if it does not arrive within 5 seconds. Then `{ "type": "join", "record": "pipeline_record:<id>" }` and `{ "type": "editing", "on": true | false }` share presence; the server sends `presence` (who is updating the record now) and `changed` (someone saved it: reload). The app keeps this connection open on every page: when a notification is saved for the user, the server sends `{ "type": "notification", "id": "<id>" }` (fed by PostgreSQL LISTEN/NOTIFY; see `Architecture.md`).

### Updating any record: version conflicts

`PATCH /businesses/b-ev/records/rec-sh012`

```json
{ "version": 7, "custom": { "billOfLadingNo": "MEDU1234567" } }
```

If someone saved since version 7, the response is:

```json
{
  "error": {
    "code": "VERSION_CONFLICT",
    "message": "This shipment was changed by Kidus Clearing at 10:05 after you opened it.",
    "details": {
      "current": { "id": "rec-sh012", "version": 8, "custom": { "billOfLadingNo": "MEDU1234560" } },
      "changedFields": ["custom.billOfLadingNo"]
    }
  }
}
```

The app shows both values; the user resends with `"version": 8` and the value they choose.

## 11. Reports and exports

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/reports/weekly-summary?weekStart=` | The owner's weekly summary across businesses |
| GET | `/businesses/{businessId}/reports/{reportKey}` | Business reports: `shipments`, `landed-cost`, `dealer-statements`, `transport-costs`, `empties`, `receivables-aging`, `stock`, `money`, `report-trend` (SACCO figures over time). Query `from`, `to`, filters per report |
| POST | `/exports` | Request an export: `{ "reportKey": "money", "businessId": "...", "format": "xlsx" | "pdf", "from": "...", "to": "..." }`; returns `{ exportId, status: "queued" }` |
| GET | `/exports/{exportId}` | Status and, when ready, a download link valid for 5 minutes |

## 12. Webhooks and server-to-server endpoints

Not for the web app; protected by shared secrets or signatures.

| Method | Path | Caller | Purpose |
| --- | --- | --- | --- |
| POST | `/hooks/telegram` | Telegram | Bot updates, checked with the `X-Telegram-Bot-Api-Secret-Token` header: `/start <code>` links a chat to a user, `/stop` disconnects; replies such as "Approve" on an escalation come in a later phase |
| POST | `/hooks/sms/delivery` | SMS provider | Delivery receipts |
| GET | `/health` | Uptime monitor | `{ "status": "ok", "db": "ok", "version": "1.4.2" }` |

## 13. Permissions summary

Each endpoint requires a module and an action. The API checks the user's role in that business; row-level security in the database checks again.

| Module | view | create / edit | approve / decide | settings |
| --- | --- | --- | --- | --- |
| businesses, members, roles, rules, custom fields | Owner, Manager (own business) | Owner | – | Owner |
| escalations | Members of the business | Members | Owner, or approver set in an approval rule | Owner |
| tasks, calendar, notes, documents, contacts | Members | Members | – | Owner |
| reports | Owner, Manager, Accountant, Board (agreed forms) | Submitter role of the form | Owner (review) | Owner |
| money, receivables, commissions | Users with `canSeeMoney`; a user without it sees only the money entries they recorded and the totals of those entries | Create: the module's create right (money visibility not needed). Edit: `canSeeMoney` and the module's edit right | Owner | Owner |
| pipelines, units, stock, trips, sales, empties, partners | Members with the module | Members with the module; outside parties only on granted records | Owner (reconcile); stage entries: see below | Owner |

Attachments: a user may attach a document to a record they can see if they have the documents create right or the create right of that record's module (for example `money.create` for a money entry). Documents on the business itself (licenses, contracts) need the documents create right. A document follows its record: on a money entry or a task it is visible only to users who can see that record. The uploader, or a user with the documents edit right, may change or archive it.

Notes and decisions follow their record the same way: a note on a money entry, task, escalation, contact, pipeline record (shipment) or purchase order is visible only to users who can see that record, and notes on the business itself (or in the General space) to its members (the owner). Writing one needs the notes create right; its author, or a user with the notes edit right, may change or archive it. Quick logs are notes too but are listed separately (see §6 "Quick log"); the `/notes` list leaves them out.

Stage entries: anyone who may record stages on a record (the pipelines edit right, or a grant on that record) may confirm someone else's entry, and correct or cancel their own; the owner may correct or cancel any entry (PRD CNF-4). Corrected and cancelled entries stay in the record's history.

Outside parties (e.g. the clearing agent) see only records listed in their access grants, and only the actions granted.

Role permissions carry a scope: `all` covers every record of that module in the business, `own` only records the user created or is assigned to, and `assigned` only records assigned to them. Whatever their role, the assignee of a task can always see it, change its status and complete it. Scope is enforced for tasks first; other modules follow as they are built.

## 14. Versioning and change policy

- The version is in the path (`/api/v1`). Adding fields or endpoints does not change the version; removing or renaming does, and the old version is kept for at least 6 months.
- The OpenAPI file is generated on every build and published at `/api/docs` (staging) for the front-end team.
- Request and response schemas live in `packages/shared` (Zod) and are used by both the web app and the API.
