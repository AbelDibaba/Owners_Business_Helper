## Day Summary — Day 12 (Week 3): Documents and receipt photos

- What I worked on today
  - Today's focus was files. Anyone allowed to can now attach photos and PDFs to a money entry (a receipt), an escalation, a task, or to a business itself (a license or contract with an issue date and an expiry date). Files go straight from the phone to Cloudflare R2, a private file store, without passing through our server, and photos are shrunk on the phone first. A new Documents page lists what expires in the next 60 days across all businesses. With this, the Week 3 goal ("record a day's money and attach a receipt photo in under 30 seconds") can be met: the receipt photo is picked on the same form as the money entry.

## Tasks completed

| # | Task | Linked to | Status |
| --- | --- | --- | --- |
| 1 | Upload flow: upload link → file to storage → complete | API §6 "Documents (file upload)"; Architecture "File storage"; Database Design `document` | ✅ Done |
| 2 | Download links that last 5 minutes | Architecture §9 "Files are private" | ✅ Done |
| 3 | Receipt photo on new and existing money entries | Roadmap Week 3 "Done when"; PRD MNY-1, NFR "photos of receipts accepted" | ✅ Done |
| 4 | Attachments on escalations | PRD ESC-1 ("attachments") | ✅ Done |
| 5 | Attachments on tasks | Roadmap Week 3 "upload … to any record" | ✅ Done |
| 6 | Business documents with issue and expiry dates, "Expiring soon" list | PRD DOC-1; API §6 filter `expiringWithinDays` | ✅ Done |
| 7 | Who sees and who attaches (follows the record) | API §13 "Attachments"; Database Design `document` | ✅ Done |
| 8 | Local and CI file store (SeaweedFS) | Architecture "File storage" (R2 stand-in) | ✅ Done |
| 9 | Expiry reminders by message | PRD DOC-1 "create reminders" | 🟡 Week 5 (with notifications) |

## Decisions made (with your input)

- **Storage library:** the AWS S3 SDK (`@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`), as the Architecture doc names it. You approved the new dependency.
- **Local stand-in for R2:** first MinIO; its free Docker images are no longer published (Docker Hub and quay.io both refused), so you chose **SeaweedFS** (`chrislusf/seaweedfs:4.58`). It runs locally and in CI, so tests need no internet or secrets.
- **Unfinished uploads:** the document row is created **only on "complete"**, after the API checks that the file arrived. The upload link comes with a signed ticket, so the browser cannot change what was promised. No table change. Files whose upload was never completed stay unused in storage; a cleanup job can come later.
- **Who sees a document:** it **follows its record**. A receipt on Abebe's money entry is visible only to people who can see that entry; task files follow the task.
- **Who attaches:** the documents "create" right, **or the create right of the record's module** (for example `money.create` for a money entry), so Abebe can add receipts to his own sales. Business-level files (licenses, contracts) still need the documents "create" right. The uploader or the documents "edit" right may change or archive a file.
- **Reminders:** Day 12 stores the dates, adds the `expiringWithinDays` filter and the "Expiring soon" list. The daily reminder job (pg-boss) comes in Week 5 with notifications.
- **Screens:** money entry, escalation, business documents and the task page (all four, as you chose).
- **File path and types:** the file name in storage starts with the document id, so two "receipt.jpg" files never overwrite each other. Allowed: JPEG, PNG, WebP, HEIC and PDF, at most 20 MB.

### Design doc changes

- **Docs/Owners_Business_Helper_Database_Design.md, documents paragraph (under Shared building blocks)**, now reads: "Files are kept in a private Cloudflare R2 bucket (`obh-documents-staging` for staging, `obh-documents-prod` for production; a local SeaweedFS container in development and CI), at the path `{account_id}/{business_id}/{record_type}/{record_id}/{document_id}-{file name}`; the database stores only `file_key` (that path) and metadata. The API checks membership and grants (the same checks as the tables) before it issues a short-lived signed URL; the bucket itself is never public. A document attached to a money entry is visible only to users who can see that entry. A document with an `expiry_date` creates reminders through the notification jobs." Reason: the real bucket names, the local store, file names that cannot clash, and receipt visibility.
- **Docs/Owners_Business_Helper_API_Documentation.md, §6 "Documents (file upload)", step 1**, now reads: "1. `POST /businesses/{businessId}/documents/upload-url` with `{ recordType, recordId, fileName, mimeType, sizeBytes }` returns `{ documentId, uploadUrl, uploadToken, expiresAt }`. Allowed types are photos (JPEG, PNG, WebP, HEIC) and PDF." Reason: the signed ticket.
- **Same section, step 3**, now reads: "3. `POST /businesses/{businessId}/documents/{documentId}/complete` with `{ uploadToken, docType, title, issueDate, expiryDate }` checks that the file arrived, then creates the document and logs activity. No document row exists until this step." Reason: the row is created only when the upload is complete.
- **Docs/Owners_Business_Helper_API_Documentation.md, §13**, new paragraph: "Attachments: a user may attach a document to a record they can see if they have the documents create right or the create right of that record's module (for example `money.create` for a money entry). Documents on the business itself (licenses, contracts) need the documents create right. A document follows its record: on a money entry or a task it is visible only to users who can see that record. The uploader, or a user with the documents edit right, may change or archive it." Reason: who attaches and who sees.

## What each thing does, explained simply

- **What I did:** I let people add photos and PDF files to things in the app, such as a photo of a shop receipt on a sale, or the trade license of a business with the date it runs out.
- **Why I did it:** the owner wants proof next to each money entry, and wants to know before a license or permit expires.
- **Tools/files I touched:** Cloudflare R2 (a private online cupboard for files), SeaweedFS (a copy of that cupboard that runs on this computer for testing), the AWS S3 SDK (a ready-made toolkit for talking to such cupboards), the database (the app's filing cabinet), the API (the app's back office) and the web screens.
- **How it helps the project:** it completes the Week 3 goal of recording money with a receipt photo, gives escalations their attachments (ESC-1), and starts the document side of the app (DOC-1).
- **Baby-version explanation:**
  - Imagine the business has a locked storeroom for papers. Before today, the app had a list of what *should* be in it, but no door.
  - **The upload link** is like the back office handing you a one-time key that opens one exact shelf for 15 minutes. You carry the box (the photo) to the storeroom yourself, so the office clerk never has to lift it. That keeps the server light and fast on slow phone connections.
  - **The signed ticket** is a receipt from the clerk saying "Abebe may put one 2 MB photo called receipt.jpg on shelf X". It has a wax seal: if anyone changes a word, the seal breaks and the clerk refuses it.
  - **"Complete"** is coming back to the clerk with that ticket. The clerk walks to the shelf, checks the box is really there and the right size, and only then writes it in the register. A box that never arrived is never written down.
  - **Download links** are like a visitor's pass that expires after 5 minutes, so a link copied into a chat stops working soon after.
  - **"Follows its record"**: a receipt is filed in the same folder as its sale. If Kebede is not allowed to open Abebe's sales folder, he cannot see the receipt inside it either.
  - **Shrinking photos** is like folding a big poster before posting it: a 4 MB phone photo becomes a few hundred KB that is still easy to read, so it sends quickly over mobile data.
  - **SeaweedFS** is a practice storeroom in our own office, so we can test all of this without touching the real one.
  - **"Expiring soon"** is a calendar on the storeroom door listing every license or permit that runs out within 60 days, with the ones already expired in red.

## What's blocked / waiting on you

- **Merging the Day 12 PR** (I don't merge).
- **Staging needs R2 set up before uploads work there** (README "Staging", step 6):
  1. On bucket `obh-documents-staging`, add a CORS rule (a rule that lets the web app's address upload to the bucket): origin = the Worker address, methods PUT/GET/HEAD, headers `*`.
  2. Create an R2 API token with "Object Read & Write" on that bucket.
  3. Add these to the Render settings: `S3_ENDPOINT` (`https://<account id>.r2.cloudflarestorage.com`), `S3_REGION=auto`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET=obh-documents-staging`.
  4. After merging: run the dbmate migration with `.env.staging`, then "Manual Deploy" on Render.

  Without these settings the API still starts, but uploads answer with a clear error.
- **Amharic review** of the new words (`documents.*`, `activity.document_added/removed`).

## What I plan to do next

- mapped to Roadmap: Week 3, Day 13. Contacts: suppliers, assemblers, clearing agents, transporters, dealers, shops.
- mapped to PRD: CON-1 (contacts) and the contact links used by money entries and the quick log.

## Files changed today

- Docs/Owners_Business_Helper_Database_Design.md, Docs/Owners_Business_Helper_API_Documentation.md: the approved edits above.
- db/migrations/20261220000000_documents.sql: `private.document_record_visible()`; new select, insert and update rules for `document` (follows the record; attach with the module's create right); an index for the business list.
- db/migrations/20261219000000_money_log.sql: the undo step now clears entry categories before deleting them. This fixes `pnpm db:check` when local money entries exist.
- packages/shared/src/documents.ts: record types, allowed file types, the 20 MB limit, request and response shapes.
- apps/api/src/storage.ts: the S3 client (upload and download links, file check, removal, local bucket setup), signed upload tickets, safe file names.
- apps/api/src/routes/documents.ts: upload-url, complete, list (with `expiringWithinDays`), one document, download-url, change, archive.
- apps/api/src/config.ts, index.ts, app.ts, openapi.ts: `S3_*` settings (optional), wiring, and a "Documents" section in the API reference.
- apps/api/scripts/setup-storage.ts, package.json (`storage:up`, `storage:setup`), docker-compose.yml (`storage` service), scripts/seaweedfs-s3.json (local-only keys), .env.example, .github/workflows/ci.yml (starts storage), README.md (local and staging steps).
- apps/api/test/documents.test.ts: 14 tests (flow, same-name files, repeated complete, changed and stolen tickets, wrong type and size, size mismatch, Abebe/Kebede/accountant/board visibility, business files need documents.create, change and archive rights, escalation and task files, module off, expiry list).
- apps/web/src/lib/api.ts: document calls and `uploadDocument()` with progress.
- apps/web/src/features/documents/: `common.ts` (rights, photo shrinking, days left), `Attachments.tsx` (files on a record, pending files on a form), `DocumentsPage.tsx` (business files, dates, "Expiring soon").
- Money (new and entry pages), escalation (raise and view), task page: attachments; App.tsx, AppLayout.tsx, MorePage.tsx: the `/documents` page and links.
- apps/web/src/locales/en.json, am.json: `documents.*` and the two activity words (same keys in both).
- e2e/documents.spec.ts (2 tests), scripts/e2e-cleanup.sql (archives `E2E` documents).

Checks: `pnpm db:check` (14 migrations apply, undo and reapply), type checks clean, 19 shared + 142 API tests (14 new), 15/15 browser tests, web build 195 kB gzipped.
