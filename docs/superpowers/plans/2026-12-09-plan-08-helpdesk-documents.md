# Plan 08: Helpdesk, Documents, Dashboards and Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every workspace a helpdesk (tickets with `HD-####` references, SLA due dates, comments, internal notes, a timeline, attachments and ratings), a document library (folders, versions, signed downloads), a storage quota, an employee and an admin dashboard, and a global search. The plan finishes the API (milestone M1) with contract fixtures for the mobile app.

**Architecture:** There are two new modules, `src/modules/helpdesk/` and `src/modules/documents/`, each split route → service → repository like `leave/`. Also new:
- `src/modules/dashboard/` and `src/modules/search/`, read-only.
- `src/lib/file-type.ts`, which detects file types by their bytes.
- `src/modules/files/storage-quota.ts`, which serialises uploads per workspace with an advisory lock and refuses any upload past `organizations.storage_quota_bytes`.

Every new table is a tenant table with the usual shape. Files live under `orgs/<orgId>/tickets/…` and `orgs/<orgId>/documents/…`, so the existing workspace purge removes them.

**Tech Stack:** Node 22, TypeScript strict, Express 5, pg, Postgres 18 (RLS, generated tsvector, `NULLS NOT DISTINCT`), dbmate, zod 4 + zod-to-openapi, multer (memory storage), Jest 30 + Supertest on a real database.

**Spec:**
- `docs/superpowers/specs/2026-12-02-staffhub-design.md`: §7.5 helpdesk, §7.6 documents, §7.7 dashboards, search and notifications, §8 data model.
- As amended by `docs/superpowers/specs/2026-12-05-multi-organisation-design.md`:
  - §5.2: a per-organisation `HD-####` counter;
  - §6.3: a 500 MB storage quota and 20 MB per file;
  - §7: sandboxes take only small uploads;
  - §8: `ticket_categories` per organisation, seeded from the template;
  - §11: the Plan 08 row.

## Global Constraints

- Every new table holding organisation data:
  - has `org_id uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE` and `UNIQUE (org_id, id)`;
  - uses composite `(org_id, x_id)` foreign keys, with `SET NULL (col)` where a reference may go;
  - has `ENABLE` and `FORCE ROW LEVEL SECURITY` with the `tenant_isolation` and `platform_access` policies, `GRANT SELECT, INSERT, UPDATE, DELETE … TO staffhub_app` and `GRANT SELECT … TO staffhub_platform`, exactly as in `db/migrations/20261211090000_leave.sql`;
  - joins `TENANT_TABLES` in `test/tenancy.db.test.ts`.
- Every request query runs through `db.forOrg(orgId)`. Date columns are read as `::text` and numeric columns as `::float8`. Byte sizes are `bigint`, read as `::float8`.
- Ticket SLA (base spec §7.5, roadmap): `due_at = created_at + urgent 4 h | high 1 day | medium 3 days | low 5 days`. Changing the priority recomputes `due_at` from `created_at`. A ticket is overdue when its status is `open` or `in_progress` and `due_at < now`.
- Ticket references are `HD-` followed by the number padded to 4 digits. Each workspace counts from 1001 (`HD-1001`, `HD-1002`, …; then `HD-10000`).
- Ticket statuses are `open`, `in_progress`, `resolved` and `closed`. The allowed transitions are exactly:
  - `open → in_progress | resolved`;
  - `in_progress → open | resolved`;
  - `resolved → open | closed`;
  - `closed` is final.

  Any other transition answers 409 `TICKET_INVALID_TRANSITION`.
- Accepted files, detected from their bytes and never from the name or declared type: `pdf`, `docx`, `xlsx`, `pptx`, `png`, `jpeg` (stored as `.jpg`) and `webp`. Anything else answers 415 `UNSUPPORTED_FILE_TYPE`.
- File size limits:
  - at most 20 MB per file (`MAX_FILE_BYTES = 20 * 1024 * 1024`), otherwise 413 `FILE_TOO_LARGE`;
  - in a sandbox, at most `SANDBOX_MAX_UPLOAD_BYTES` (1 MB) per file, otherwise 413 `FILE_TOO_LARGE`;
  - ticket attachments and document versions together may not exceed `storage_quota_bytes`, otherwise 413 `STORAGE_QUOTA_EXCEEDED`.
- Signed download links last `DOWNLOAD_URL_TTL_SECONDS = 300` and carry the original file name. The files route serves every non-image type as `attachment`.
- Admin means role `admin` or `owner`. Admin writes are audited with `recordAudit` in the same transaction. Notifications are created with `notify` in the same transaction.
- Errors are RFC 9457 problems with a stable `code`. Lists are `{ items, page, pageSize, total }` with `pageSize` at most 100.
- Commits use the user's account. No tool or AI attribution appears anywhere.

## Review Focus

1. **Who sees what:**
   - a requester sees only their own tickets (others answer 404) and never internal notes, even through the timeline or notifications;
   - a non-admin never sees a folder or document scoped to another department, by id, by listing or by search;
   - deleting a department that still has folders answers 409, so scoped documents can never become workspace-wide.

   *Tests: Tasks 4, 6, 8, 9 and 11.*
2. **Storage under concurrency:**
   - two uploads at once that together pass the quota: one succeeds and the other answers 413 `STORAGE_QUOTA_EXCEEDED`;
   - a failed upload leaves no stored file behind;
   - a sandbox refuses a 1.5 MB file.

   *Tests: Tasks 2, 7 and 9.*
3. **Ticket numbering under concurrency:** two tickets created at once get consecutive, distinct numbers, and two workspaces both start at `HD-1001`. *Tests: Tasks 1 and 4.*
4. **Assignment going stale:** demoting, deactivating or deleting an admin unassigns their unclosed tickets (with an `assigned` event to none), and only an active admin can be assigned. *Test: Task 7.*
5. **Hostile files:**
   - an HTML or SVG file renamed `.pdf` answers 415;
   - a file name with path parts or control characters is stored cleaned;
   - a document link opens as a download, never inline.

   *Tests: Tasks 2 and 9.*

---

## File Structure

| File | Responsibility |
|---|---|
| `api/db/migrations/20261212090000_helpdesk.sql` | `ticket_categories`, `ticket_counters`, `tickets`, `ticket_comments`, `ticket_events`, `ticket_attachments` |
| `api/db/migrations/20261212100000_documents.sql` | `document_folders`, `documents`, `document_versions` |
| `api/db/migrations/20261212110000_leave_indexes.sql` | carry-forward indexes on `leave_requests` |
| `api/src/lib/file-type.ts` | `detectFileType`, `FILE_TYPES`, `safeFileName` |
| `api/src/lib/sla.ts` | `dueAtFor`, `isOverdue`, `ticketReference` |
| `api/src/middleware/upload.ts` | adds `createFileUpload` next to `createImageUpload` |
| `api/src/modules/files/storage-quota.ts` | `checkUploadSize`, `reserveStorage`, `storageUsedBytes` |
| `api/src/modules/files/files.routes.ts` | content types for office files and PDF; `attachment` for non-images |
| `api/src/modules/helpdesk/*` | `helpdesk.repository.ts`, `helpdesk.schemas.ts`, `helpdesk.presenter.ts`, `helpdesk.service.ts` (employee side), `helpdesk.admin.service.ts`, `helpdesk-notifications.ts`, `helpdesk.routes.ts`, `helpdesk.admin.routes.ts`, `helpdesk.openapi.ts` |
| `api/src/modules/documents/*` | `documents.repository.ts`, `documents.schemas.ts`, `documents.presenter.ts`, `documents.service.ts`, `documents.admin.service.ts`, `documents.routes.ts`, `documents.admin.routes.ts`, `documents.openapi.ts` |
| `api/src/modules/dashboard/*` | `dashboard.repository.ts`, `dashboard.service.ts`, `dashboard.routes.ts`, `dashboard.schemas.ts`, `dashboard.openapi.ts` |
| `api/src/modules/search/*` | `search.repository.ts`, `search.service.ts`, `search.routes.ts`, `search.schemas.ts`, `search.openapi.ts` |
| `api/src/platform/demo-data/tickets.ts`, `documents.ts` | deterministic demo tickets and documents |
| `api/test/contracts/fixtures.ts`, `api/scripts/export-contracts.ts`, `api/test/fixtures/contracts/*.json` | contract fixtures for the mobile app |

---

### Task 1: Helpdesk and document tables

**Files:**
- Create: `api/db/migrations/20261212090000_helpdesk.sql`, `api/db/migrations/20261212100000_documents.sql`.
- Modify:
  - `api/test/tenancy.db.test.ts`: `TENANT_TABLES` gains the nine tables; `seedOrg` adds one row to each;
  - `api/test/tenancy.sweep.test.ts`: `seedBravo` adds one row to each table, its ids join `Bravo`, and `BRAVO_ROW_COUNTS` is updated;
  - `api/test/helpers/db.ts`, if `truncateAll` lists tables.

**Interfaces:**
- Produces these tables (all tenant-shaped):
  - **`ticket_categories`:**
    - `name text` 1–60;
    - `position int NOT NULL DEFAULT 0`;
    - `is_active boolean NOT NULL DEFAULT true`;
    - `created_at`, `updated_at`;
    - unique index `ticket_categories_name_key ON (org_id, lower(name))`.
  - **`ticket_counters`:** `org_id uuid PRIMARY KEY DEFAULT app_current_org() REFERENCES organizations ON DELETE CASCADE`, `last_number int NOT NULL CHECK (last_number >= 1001)`. It has no `id` column, but it has RLS and grants like the others.
  - **`tickets`:**
    - `number int NOT NULL` with `CONSTRAINT tickets_number_key UNIQUE (org_id, number)`;
    - `requester_id` → users `ON DELETE CASCADE`;
    - `assignee_id` → users `ON DELETE SET NULL (assignee_id)`;
    - `category_id` → `ticket_categories`, with no ON DELETE action;
    - `priority text CHECK IN ('low','medium','high','urgent')`;
    - `status text DEFAULT 'open' CHECK IN ('open','in_progress','resolved','closed')`;
    - `subject text` 1–200 and `description text` 1–5000;
    - `due_at timestamptz NOT NULL`, `resolved_at timestamptz`;
    - `satisfaction smallint CHECK (satisfaction BETWEEN 1 AND 5)`, `rated_at timestamptz`;
    - `created_at`, `updated_at`;
    - `search tsvector GENERATED ALWAYS AS (to_tsvector('simple', subject || ' ' || description)) STORED` with a GIN index;
    - indexes `(org_id, requester_id, created_at DESC)` and `(org_id, status, due_at)`.
  - **`ticket_comments`:**
    - `ticket_id` → tickets `ON DELETE CASCADE`;
    - `author_id` → users `SET NULL (author_id)`;
    - `body text` 1–5000;
    - `is_internal boolean NOT NULL DEFAULT false`;
    - `created_at`;
    - index `(org_id, ticket_id, created_at)`.
  - **`ticket_events`:**
    - `ticket_id` (cascade) and `actor_id` (`SET NULL`);
    - `type text CHECK IN ('created','status_changed','priority_changed','category_changed','assigned','attachment_added','rated')`;
    - `from_value text`, `to_value text`;
    - `created_at`;
    - index `(org_id, ticket_id, created_at)`.
  - **`ticket_attachments`:**
    - `ticket_id` (cascade) and `uploaded_by` (`SET NULL`);
    - `storage_key text NOT NULL UNIQUE`;
    - `file_name text` 1–255 and `mime text`;
    - `size_bytes bigint CHECK (size_bytes > 0)`;
    - `created_at`.
  - **`document_folders`:**
    - `name text` 1–100;
    - `parent_id` → `document_folders` and `department_id` → departments, neither with an ON DELETE action;
    - `created_at`, `updated_at`;
    - `CREATE UNIQUE INDEX document_folders_name_key ON document_folders (org_id, parent_id, lower(name)) NULLS NOT DISTINCT`.
  - **`documents`:**
    - `folder_id` → `document_folders` and `department_id` → departments, neither with an ON DELETE action;
    - `title text` 1–200 and `description text NOT NULL DEFAULT ''` up to 2000;
    - `created_by` → users `SET NULL`;
    - `created_at`, `updated_at`;
    - `search tsvector GENERATED (to_tsvector('simple', title || ' ' || description))` with a GIN index.
  - **`document_versions`:**
    - `document_id` (cascade) and `uploaded_by` (`SET NULL`);
    - `version_no int CHECK (version_no >= 1)` with `UNIQUE (org_id, document_id, version_no)`;
    - `storage_key text NOT NULL UNIQUE`;
    - `file_name`, `mime`, `size_bytes` as on attachments;
    - `created_at`.
  - The current version of a document is its highest `version_no`; there is no `current_version_id` column (spec §8 lists one; a max avoids a circular foreign key).
  - Every table with `updated_at` gets the `set_updated_at` trigger.
- Produces in `test/tenancy.sweep.test.ts`: `Bravo` gains `ticketCategoryId`, `ticketId`, `ticketCommentId`, `ticketAttachmentId`, `folderId`, `documentId` and `documentVersionId`.

- [ ] **Step 1: Write the failing tests.** In `tenancy.db.test.ts`:
  - add the nine tables to `TENANT_TABLES`;
  - add `two tickets in one workspace get distinct numbers; each workspace starts at 1001`: run `insert into ticket_counters (last_number) values (1001) on conflict (org_id) do update set last_number = ticket_counters.last_number + 1 returning last_number` twice in A and once in B, expecting `[1001, 1002]` and `[1001]`;
  - add `a ticket cannot point at another workspace's category`: inserting a ticket in A with B's category id fails with 23503;
  - add `a folder name is unique per parent, including at the root`: two root folders named `Policies` and `policies` → 23505 `document_folders_name_key`; the same name under two different parents succeeds.
- [ ] **Step 2: Run them.** Run: `cd api && npx jest --runInBand test/tenancy.db.test.ts`. Expected: FAIL (relation "ticket_categories" does not exist).
- [ ] **Step 3: Write the two migrations,** each with a full `-- migrate:down`. Run `npm run db:migrate:test`, then `npm run db:rollback` twice against the test database and migrate again, to prove the down sections work.
- [ ] **Step 4: Extend the seeds.**
  - `seedOrg` and `seedBravo` add a category `'Bravo IT'`, a counter at 1001, a ticket number 1001 (requester: B's report; assignee: B's admin), a comment, an event `created`, an attachment row (`storage_key 'orgs/<bravoOrgId>/tickets/<ticketId>/seed.pdf'`, size 10), a folder `'Bravo Policies'`, a document `'Bravo Handbook'` in it and its version 1.
  - Update `BRAVO_ROW_COUNTS` (one each; `ticket_counters: 1`).
- [ ] **Step 5: Run.** Run: `npx jest --runInBand test/tenancy.db.test.ts test/tenancy.sweep.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): add helpdesk and document tables"`

---

### Task 2: File types, SLA, upload limits and the storage quota

**Files:**
- Create: `api/src/lib/file-type.ts`, `api/src/lib/sla.ts`, `api/src/modules/files/storage-quota.ts`.
- Modify:
  - `api/src/middleware/upload.ts`, `api/src/modules/files/files.routes.ts`;
  - `api/src/lib/errors.ts`: adds `STORAGE_QUOTA_EXCEEDED`, `TICKET_CATEGORY_EXISTS`, `TICKET_CATEGORY_IN_USE`, `TICKET_INVALID_TRANSITION`, `TICKET_CLOSED`, `TICKET_ALREADY_RATED`, `TICKET_ATTACHMENT_LIMIT`, `FOLDER_EXISTS`, `FOLDER_NOT_EMPTY`, `DEPARTMENT_HAS_DOCUMENTS`.
- Test: `api/test/file-type.test.ts`, `api/test/sla.test.ts`, `api/test/storage-quota.test.ts`, `api/test/files.routes.test.ts`.

**Interfaces:**
- `type FileType = 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'png' | 'jpeg' | 'webp'`.
- `FILE_TYPES: Record<FileType, { extension: string; contentType: string }>`. The office content types are `application/vnd.openxmlformats-officedocument.wordprocessingml.document`, `….spreadsheetml.sheet` and `….presentationml.presentation`; `pdf` is `application/pdf`; the images reuse `IMAGE_FILE_TYPES`.
- `detectFileType(buf: Buffer): FileType | null`:
  - `pdf`: the buffer starts with `%PDF-`;
  - office files: the buffer starts with `PK\x03\x04`, its latin1 text contains `[Content_Types].xml`, and then `word/document.xml` → `docx`, `xl/workbook.xml` → `xlsx`, `ppt/presentation.xml` → `pptx` (checked in that order);
  - otherwise `detectImageType`.
- `safeFileName(name: string | undefined, type: FileType): string`:
  - keep the part after the last `/` or `\`;
  - remove control characters (`\p{Cc}`) and trim;
  - cut to 255 characters, keeping the extension;
  - if nothing is left, use `file.<extension>`.
- `type Priority = 'low' | 'medium' | 'high' | 'urgent'`.
- `SLA_HOURS: Record<Priority, number> = { urgent: 4, high: 24, medium: 72, low: 120 }`.
- `dueAtFor(createdAt: Date, priority: Priority): Date`.
- `isOverdue(t: { status: string; dueAt: Date }, now: Date): boolean`.
- `ticketReference(n: number): string` returns `HD-${String(n).padStart(4, '0')}`.
- `MAX_FILE_BYTES = 20 * 1024 * 1024`.
- `createFileUpload(field: string, opts: { textFields: number }): RequestHandler`:
  - memory storage, `fileSize: MAX_FILE_BYTES`, `files: 1`, `fields: opts.textFields`, `fieldSize: 5000`;
  - errors map as in `createImageUpload`, with the message "The file must be 20 MB or smaller".
- `DOWNLOAD_URL_TTL_SECONDS = 300` (in `storage-quota.ts`; Tasks 7 and 9 import it).
- `checkUploadSize(q: Queryable, orgId: string, bytes: number): Promise<void>`: in a sandbox, more than `SANDBOX_MAX_UPLOAD_BYTES` answers 413 `FILE_TOO_LARGE` "In a demo workspace files must be 1 MB or smaller". It looks the organisation up only when `bytes > SANDBOX_MAX_UPLOAD_BYTES`.
- `storageUsedBytes(q: Queryable): Promise<number>`: the sum of `size_bytes` over `ticket_attachments` and `document_versions`, read through RLS.
- `reserveStorage(tx: Queryable, orgId: string, bytes: number): Promise<void>`:
  1. take `select pg_advisory_xact_lock(hashtextextended('storage:' || $1, 0))`;
  2. read `storage_quota_bytes` through `findOrganization`;
  3. if `used + bytes > quota`, answer 413 `STORAGE_QUOTA_EXCEEDED` "This workspace has used its <quota in MB> MB of storage".

  Callers run it in the transaction that inserts the file's row.
- `files.routes.ts`:
  - `CONTENT_TYPES` gains `.pdf`, `.docx`, `.xlsx` and `.pptx`;
  - for any key whose extension is not an image, `Content-Disposition` is `attachment`, using the `name` query parameter when present and the key's base name otherwise;
  - images keep today's behaviour.

- [ ] **Step 1: Write the failing tests.**
  - **`file-type.test.ts`:**
    - each of the seven types is detected from a minimal buffer, for example `Buffer.concat([Buffer.from('PK\x03\x04','latin1'), Buffer.from('[Content_Types].xml word/document.xml','latin1')])` for `docx`;
    - `<html>`, `<svg …>`, an empty buffer, a zip without `[Content_Types].xml`, and `PK\x03\x04` with `[Content_Types].xml` but no known part all give null;
    - `safeFileName('../../etc/pass\u0007wd.pdf','pdf')` is `'passwd.pdf'`;
    - `safeFileName('C:\\Users\\a\\report.docx','docx')` is `'report.docx'`;
    - `safeFileName('   ','png')` is `'file.png'`;
    - a 300-character name is cut to 255 and ends `.pdf`.
  - **`sla.test.ts`:**
    - `dueAtFor` for each priority from `2026-12-09T09:00:00Z` gives `13:00`, the 10th at `09:00`, the 12th at `09:00` and the 14th at `09:00`;
    - `isOverdue` is true only for `open`/`in_progress` past due, and false at exactly `dueAt`;
    - `ticketReference(1001)` is `'HD-1001'`, `ticketReference(7)` is `'HD-0007'`, `ticketReference(10000)` is `'HD-10000'`.
  - **`storage-quota.test.ts`** (real database):
    - `checkUploadSize` refuses 1.5 MB in a sandbox and accepts it in a real workspace;
    - `reserveStorage` passes at exactly the quota and answers 413 one byte over, after setting the workspace's `storage_quota_bytes` to 1000 through the platform pool and inserting attachment rows of 400 and 500 bytes;
    - `two reservations at once that together pass the quota: one succeeds and one answers 413`: two transactions each reserve 600 against a quota of 1000, and each inserts a 600-byte attachment row before committing.
  - **`files.routes.test.ts`:**
    - a signed `.pdf` key with `name=Policy.pdf` is served as `application/pdf` with `attachment; filename="Policy.pdf"`;
    - a signed `.docx` key without a name is served as an attachment named after the key;
    - a `.png` is still served without `attachment`.
- [ ] **Step 2: Run them.** Run: `cd api && npx jest --runInBand test/file-type.test.ts test/sla.test.ts test/storage-quota.test.ts test/files.routes.test.ts`. Expected: FAIL (modules missing; the attachment header is absent).
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4: Run them again.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): detect office files, compute ticket SLAs and enforce the storage quota"`

---

### Task 3: Ticket categories

**Files:**
- Create: `api/src/modules/helpdesk/helpdesk.repository.ts` (categories part), `helpdesk.schemas.ts`, `helpdesk.presenter.ts`, `helpdesk.admin.service.ts`, `helpdesk.admin.routes.ts`, `helpdesk.openapi.ts`.
- Modify:
  - `api/src/app.ts`: mounts `/api/v1/admin/helpdesk`;
  - `api/src/openapi/document.ts`: imports `helpdesk.openapi`;
  - `api/src/platform/signup/signup.service.ts`: inserts `TEMPLATES[template].helpdeskCategories` with `position` equal to their index.
- Test: `api/test/admin-helpdesk-categories.test.ts`, `api/test/signup.test.ts`.

**Interfaces:**
- `TicketCategoryView { id, name, position, isActive, createdAt }`.
- `TicketCategoryRef { id, name }`.
- `insertTicketCategory(q, { name, position }): Promise<string>`; Task 12 reuses it.
- `createHelpdeskAdminService({ db, clock, storage, logger })`: Task 5 adds the ticket methods to it.
- Routes under `/api/v1/admin/helpdesk` (admin only):

  | Route | Answer | Statuses |
  |---|---|---|
  | `GET /categories` | `{ items: TicketCategoryView[] }` by position, then name | 200, 401, 403 |
  | `POST /categories` `{ name, position? }` | 201 view; `position` defaults to the current maximum + 1 | 201, 400, 401, 403, 409 |
  | `PATCH /categories/{id}` `{ name?, position?, isActive? }` | view; an unchanged PATCH writes no audit row | 200, 400, 401, 403, 404, 409 |
  | `DELETE /categories/{id}` | 204; any ticket → 409 `TICKET_CATEGORY_IN_USE` | 204, 400, 401, 403, 404, 409 |

- A duplicate name (any case) answers 409 `TICKET_CATEGORY_EXISTS`.
- The audit actions are `ticket_category.created`, `.updated` and `.deleted`.

- [ ] **Step 1: Write the failing tests.**
  - **`admin-helpdesk-categories.test.ts`:**
    - create, list in order, rename, reorder and deactivate;
    - a duplicate name in another case → 409;
    - deleting a category that has a ticket (inserted with SQL) → 409 `TICKET_CATEGORY_IN_USE`; one without tickets → 204;
    - an employee → 403;
    - every write leaves one audit row;
    - an unchanged PATCH leaves none.
  - **`signup.test.ts`:** `a healthcare workspace starts with its five helpdesk categories in template order`, expecting `['IT','HR','Facilities','Biomedical equipment','Finance']` with positions 0–4.
- [ ] **Step 2: Run them.** Run: `cd api && npx jest --runInBand test/admin-helpdesk-categories.test.ts test/signup.test.ts`. Expected: FAIL (404 on the routes; no categories after sign-up).
- [ ] **Step 3: Implement** the categories, the routes, the OpenAPI entries (tag `Helpdesk (admin)`) and the sign-up insert.
- [ ] **Step 4: Update the sweep.**
  - In `tenancy.sweep.test.ts`, `ID_FIELDS` gains `categoryId: 'ticketCategory'` (extend `IdKind`; `aRefs` gains an A category seeded in `beforeAll`).
  - `POST /api/v1/admin/helpdesk/categories` goes to `SKIP` ("creates a category in the caller's own workspace; takes no ids").
  - The PATCH and DELETE routes go to `VALID_BODIES`.
- [ ] **Step 5: Run.** Run the step 2 command plus `test/tenancy.sweep.test.ts test/rbac.test.ts test/openapi.test.ts`. Expected: PASS once `npm run openapi:export` has been run.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): let admins manage helpdesk categories and seed them at sign-up"`

---

### Task 4: Employees raise and track tickets

**Files:**
- Modify: `helpdesk.repository.ts`, `helpdesk.schemas.ts`, `helpdesk.presenter.ts`, `helpdesk.openapi.ts`, `api/src/app.ts` (mounts `/api/v1/helpdesk`).
- Create: `helpdesk.service.ts`, `helpdesk.routes.ts`.
- Test: `api/test/helpdesk-tickets.test.ts`.

**Interfaces:**
- **Repository:**
  - `TicketRow`: every column, plus `requester`/`assignee` as `UserSummarySource | null` and `category: TicketCategoryRef`;
  - `nextTicketNumber(tx): Promise<number>`, using the counter upsert from Task 1;
  - `insertTicket(tx, NewTicket): Promise<string>`;
  - `findTicket(q, id): Promise<TicketRow | null>`;
  - `lockTicket(tx, id): Promise<boolean>`;
  - `listOwnTickets(q, userId, { status?, page, pageSize })`;
  - `insertTicketEvent(tx, { ticketId, actorId, type, fromValue, toValue, at })`.
- **`TicketView`:**
  - `{ id, reference, subject, description, category: TicketCategoryRef, priority, status, requester: UserSummary, assignee: UserSummary | null, dueAt, isOverdue, resolvedAt, satisfaction, ratedAt, createdAt, updatedAt }`;
  - plus the flags `canComment` (status not `closed`), `canReopen`, `canClose`, `canRate` (each true only for the requester, by the rules in Task 6) and `canManage` (the caller is an admin).
  - `TicketListItem` is the view without `description`.
- **`HelpdeskViewer { orgId, userId, role }`**, with `canSeeTicket(viewer, row)`: the requester, or any admin.
- Routes under `/api/v1/helpdesk`:

  | Route | Answer | Statuses |
  |---|---|---|
  | `GET /categories` | `{ items: TicketCategoryRef[] }`, active only, by position | 200, 401 |
  | `GET /tickets?status&page&pageSize` | `Page<TicketListItem>`: the caller's own, newest first | 200, 400, 401 |
  | `POST /tickets` `{ categoryId, priority?, subject, description }` | 201 `TicketView`; `priority` defaults to `medium`; an unknown or inactive category → 422 at `categoryId` | 201, 400, 401, 422 |
  | `GET /tickets/{id}` | `TicketView` for the requester or an admin, otherwise 404 | 200, 400, 401, 404 |

- Creating a ticket, in one transaction:
  1. `nextTicketNumber`;
  2. insert with `due_at = dueAtFor(now, priority)`;
  3. event `created` (`to_value` = the priority).

  It sends no notification: the admin queue is the inbox.

- [ ] **Step 1: Write the failing tests** in `helpdesk-tickets.test.ts`:
  - `a new ticket gets HD-1001, the medium SLA and a created event`;
  - `an urgent ticket is due in 4 hours, and is overdue after that while open`, moving the `FixedClock` 4 h 1 min;
  - `two tickets created at once get consecutive numbers` (`Promise.all` of two POSTs → `HD-1001` and `HD-1002` in some order);
  - `an inactive or unknown category answers 422 at categoryId`;
  - `subject over 200 or description over 5000 characters answers 400`;
  - `the list shows only the caller's own tickets, newest first, filtered by status`;
  - `the requester and an admin can read a ticket; a colleague gets 404`;
  - `categories lists active ones in position order`.
- [ ] **Step 2: Run them.** Run: `cd api && npx jest --runInBand test/helpdesk-tickets.test.ts`. Expected: FAIL (404).
- [ ] **Step 3: Implement** the repository, service, presenter, routes and OpenAPI entries (tag `Helpdesk`).
- [ ] **Step 4: Update the sweep.** `POST /api/v1/helpdesk/tickets` goes to `VALID_BODIES` as `{ categoryId: B_REF, subject: 'Sweep', description: 'Sweep' }`, expecting 422. Add a `queryVariants` entry for `GET /api/v1/helpdesk/tickets`: `[{}, { status: 'open' }]`.
- [ ] **Step 5: Run.** Run the step 2 command plus `test/tenancy.sweep.test.ts test/rbac.test.ts test/openapi.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): let employees raise and track helpdesk tickets"`

---

### Task 5: The admin queue: status, priority, category and assignment

**Files:**
- Modify: `helpdesk.repository.ts`, `helpdesk.admin.service.ts`, `helpdesk.admin.routes.ts`, `helpdesk.schemas.ts`, `helpdesk.openapi.ts`.
- Create: `helpdesk-notifications.ts`.
- Test: `api/test/admin-helpdesk-tickets.test.ts`.

**Interfaces:**
- Shared with Task 6, both in `helpdesk.service.ts`:
  - `ALLOWED_TRANSITIONS: Record<TicketStatus, TicketStatus[]>` (Global Constraints);
  - `assertTransition(from, to)`, which throws 409 `TICKET_INVALID_TRANSITION` "A <from> ticket cannot become <to>".
- `isAssignable(q, userId): Promise<boolean>`: active, with role `admin` or `owner`.
- `listQueue(q, filter: QueueFilter, page)`:
  - `QueueFilter { status?, priority?, categoryId?, assigneeId?, unassigned?, overdue?, q? }`;
  - `q` searches `tickets.search` with `toPrefixTsQuery`, or matches the reference: `^HD-?\d+$`, case-insensitive, compares `number`;
  - order: unclosed and unresolved first, then by `due_at` ascending, then `created_at` descending.
- Notifications, each with link `/helpdesk/tickets/<id>`:
  - `notifyStatusChanged(tx, row, actorId, now)` → the requester, unless they are the actor. Title "HD-1042 is now resolved" (the status with `_` replaced by a space), body = the subject.
  - `notifyAssigned(tx, row, actorId, now)` → the new assignee, unless they are the actor. Title "HD-1042 was assigned to you".
- Routes under `/api/v1/admin/helpdesk`:

  | Route | Answer | Statuses |
  |---|---|---|
  | `GET /tickets?status&priority&categoryId&assigneeId&unassigned&overdue&q&page&pageSize` | `Page<TicketListItem>` in queue order. `unassigned` and `overdue` are `'true'`/`'false'` | 200, 400, 401, 403 |
  | `PATCH /tickets/{id}` `{ status?, priority?, categoryId?, assigneeId? }` (`assigneeId: null` unassigns) | `TicketView` | 200, 400, 401, 403, 404, 409, 422 |

- **PATCH rules** (one transaction, ticket locked):
  - each field that actually changes writes one event: `status_changed`, `priority_changed` (and recomputes `due_at`), `category_changed` (values are category ids) or `assigned` (values are user ids or null);
  - the whole change writes one audit row, `ticket.updated`, with `diffFields`;
  - a status change to `resolved` sets `resolved_at = now`, and any change away from `resolved` clears it;
  - an assignee who is not an active admin → 422 at `assigneeId`;
  - an inactive or unknown category → 422 at `categoryId`;
  - an empty or unchanged PATCH returns the view and writes nothing.

- [ ] **Step 1: Write the failing tests** in `admin-helpdesk-tickets.test.ts`:
  - `the queue puts open and in-progress tickets first by due date, and filters by every field`;
  - `q finds a ticket by words in its subject and by HD-1001 or hd1001`;
  - `an admin moves a ticket open → in_progress → resolved → closed, each step an event, and closed → open answers 409`;
  - `resolved sets resolvedAt and reopening clears it`;
  - `raising the priority to urgent recomputes dueAt from createdAt`;
  - `assigning an employee or an inactive admin answers 422; assigning an admin notifies them, and assigning yourself does not`;
  - `a status change notifies the requester, but not when the requester is the admin who changed it`;
  - `one PATCH changing two fields writes two events and one audit row`;
  - `an unchanged PATCH writes no event and no audit row`;
  - `an employee gets 403 on the queue`.
- [ ] **Step 2: Run them.** Run: `cd api && npx jest --runInBand test/admin-helpdesk-tickets.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4: Update the sweep.**
  - `ID_FIELDS` gains `assigneeId: 'user'`.
  - `PATCH /api/v1/admin/helpdesk/tickets/{id}` goes to `VALID_BODIES` as `{ priority: 'high' }`.
  - Add `queryVariants` for the queue: `[{}, { categoryId: b.ticketCategoryId }, { assigneeId: b.adminId }, { q: 'Bravo' }, { q: 'HD-1001' }]`.
- [ ] **Step 5: Run.** Run the step 2 command plus `test/tenancy.sweep.test.ts test/rbac.test.ts test/openapi.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): add the admin helpdesk queue with status, priority and assignment"`

---

### Task 6: Comments, internal notes, the timeline, reopen, close and rating

**Files:**
- Modify: `helpdesk.repository.ts`, `helpdesk.service.ts`, `helpdesk.routes.ts`, `helpdesk.schemas.ts`, `helpdesk.presenter.ts`, `helpdesk-notifications.ts`, `helpdesk.openapi.ts`.
- Test: `api/test/helpdesk-comments.test.ts`.

**Interfaces:**
- `TicketComment { id, author: UserSummary | null, body, isInternal, createdAt }`.
- `TicketEvent { id, type, actor: UserSummary | null, from: string | null, to: string | null, createdAt }`:
  - for `category_changed`, `from` and `to` are the category names at read time (left join);
  - for `assigned`, they are the users' full names at read time;
  - otherwise they are the stored values.
- `notifyCommented(tx, row, comment, actorId, now)`:
  - a non-internal comment by anyone but the requester → the requester, title "New reply on HD-1042";
  - any comment by anyone but the assignee → the assignee, title "New comment on HD-1042";
  - the body is the comment cut to 200 characters.
- Requester actions:
  - **reopen:** only from `resolved`, to `open`; clears `resolved_at`.
  - **close:** only from `resolved`, to `closed`.
  - **rate** `{ rating: 1..5 }`: only when `resolved` or `closed`, and only once (`TICKET_ALREADY_RATED` 409). It sets `satisfaction` and `rated_at` and writes event `rated` (`to_value` = the rating).

  The view's `canReopen`/`canClose`/`canRate` follow these rules for the requester. An admin who is not the requester gets 403 on these three routes; anyone else gets 404.
- Routes under `/api/v1/helpdesk`:

  | Route | Answer | Statuses |
  |---|---|---|
  | `GET /tickets/{id}/comments` | `{ items: TicketComment[] }`, oldest first; internal notes only for admins | 200, 400, 401, 404 |
  | `POST /tickets/{id}/comments` `{ body, isInternal? }` | 201 comment; `isInternal: true` from a non-admin → 403; a closed ticket → 409 `TICKET_CLOSED` | 201, 400, 401, 403, 404, 409 |
  | `GET /tickets/{id}/events` | `{ items: TicketEvent[] }`, oldest first | 200, 400, 401, 404 |
  | `POST /tickets/{id}/reopen` | `TicketView` | 200, 400, 401, 403, 404, 409 |
  | `POST /tickets/{id}/close` | `TicketView` | 200, 400, 401, 403, 404, 409 |
  | `POST /tickets/{id}/rating` `{ rating }` | `TicketView` | 200, 400, 401, 403, 404, 409 |

- Reopen and close write a `status_changed` event and call `notifyStatusChanged`, which tells the assignee instead when the requester is the actor. Extend Task 5's helper with that rule.

- [ ] **Step 1: Write the failing tests** in `helpdesk-comments.test.ts`:
  - `the requester and an admin comment; the requester never sees internal notes`;
  - `an employee sending isInternal answers 403 and stores nothing`;
  - `a comment on a closed ticket answers 409 TICKET_CLOSED`;
  - `a public reply notifies the requester, and a requester's comment notifies the assignee; an internal note never notifies the requester`;
  - `the timeline lists created, assigned and status changes with names, oldest first`;
  - `the requester reopens a resolved ticket and closes another; from open both answer 409`;
  - `rating works once on a resolved ticket: 1..5, then 409 TICKET_ALREADY_RATED; 0 or 6 answers 400; rating an open ticket answers 409`;
  - `an admin who is not the requester gets 403 on reopen, close and rating; a colleague gets 404`;
  - `the view's flags match: canRate only for the requester of an unrated resolved or closed ticket`.
- [ ] **Step 2: Run them.** Run: `cd api && npx jest --runInBand test/helpdesk-comments.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4: Update the sweep.** `VALID_BODIES` gains the comment POST (`{ body: 'Sweep' }`), reopen and close (`null`), and rating (`{ rating: 5 }`).
- [ ] **Step 5: Run.** Run the step 2 command plus `test/helpdesk-tickets.test.ts test/admin-helpdesk-tickets.test.ts test/tenancy.sweep.test.ts test/openapi.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): add ticket comments, internal notes, the timeline and ratings"`

---

### Task 7: Ticket attachments, and unassigning people who leave the admin role

**Files:**
- Modify:
  - `helpdesk.repository.ts`, `helpdesk.service.ts`, `helpdesk.routes.ts`, `helpdesk.presenter.ts`, `helpdesk.openapi.ts`;
  - `api/src/modules/users/admin-users.service.ts`: the role change and deactivation;
  - `api/src/modules/users/me.service.ts`: account deletion.
- Test: `api/test/helpdesk-attachments.test.ts`, `api/test/admin-users-lifecycle.test.ts`, `api/test/account-deletion.test.ts`.

**Interfaces:**
- `MAX_ATTACHMENTS_PER_TICKET = 10`; one more answers 409 `TICKET_ATTACHMENT_LIMIT`.
- `TicketAttachment { id, fileName, mime, sizeBytes, uploadedBy: UserSummary | null, createdAt, downloadUrl }`, where `downloadUrl` is `storage.signedUrl(key, { ttlSeconds: DOWNLOAD_URL_TTL_SECONDS, now, downloadName: fileName })`.
- **Upload order:**
  1. `checkUploadSize`;
  2. `detectFileType` (415 when null);
  3. `storage.put(\`orgs/${orgId}/tickets/${ticketId}/${randomUUID()}.${ext}\`)`;
  4. in a transaction: lock the ticket, re-check that it is visible and not closed, count attachments, `reserveStorage`, insert the row, write event `attachment_added` (`to_value` = the file name);
  5. if anything throws after the put, delete the file quietly and rethrow.
- Uploading notifies the assignee when the uploader is the requester, and the requester when the uploader is someone else. Both use `notifyCommented`'s titles with "New attachment on HD-1042".
- `unassignTicketsOf(tx, userId, actorId: string | null, now): Promise<number>`: every ticket not `closed` assigned to the user gets `assignee_id = null` and an `assigned` event (`from_value` = the user's id, `to_value` null). It is called:
  - by `admin-users.service` when a role changes from `admin` to `employee`, and on deactivation;
  - by `me.service` on account deletion.
- Routes under `/api/v1/helpdesk`:

  | Route | Answer | Statuses |
  |---|---|---|
  | `GET /tickets/{id}/attachments` | `{ items: TicketAttachment[] }`, oldest first | 200, 400, 401, 404 |
  | `POST /tickets/{id}/attachments` multipart `file` | 201 attachment; an unknown or invisible ticket answers 404 whatever was sent; no file → 400 at `file` | 201, 400, 401, 404, 409, 413, 415 |

- [ ] **Step 1: Write the failing tests.**
  - **`helpdesk-attachments.test.ts`:**
    - `the requester attaches a PDF; the list gives a signed download link with the file name`;
    - `an HTML file named report.pdf answers 415 and stores nothing`;
    - `a file over 20 MB answers 413 FILE_TOO_LARGE`;
    - `in a sandbox a 1.5 MB file answers 413`;
    - `the eleventh attachment answers 409 TICKET_ATTACHMENT_LIMIT`;
    - `an upload past the workspace quota answers 413 STORAGE_QUOTA_EXCEEDED and leaves no file in storage` (use `createTestStorage()` and check its files under the ticket's prefix);
    - `a colleague's upload to someone else's ticket answers 404 and stores nothing`;
    - `a closed ticket refuses attachments with 409 TICKET_CLOSED`;
    - `a file name with path parts is stored cleaned`.
  - **`admin-users-lifecycle.test.ts`:** `demoting or deactivating an admin unassigns their open tickets with an event`; a closed ticket keeps its assignee.
  - **`account-deletion.test.ts`:** `deleting an admin's account unassigns their open tickets`.
- [ ] **Step 2: Run them.** Run: `cd api && npx jest --runInBand test/helpdesk-attachments.test.ts test/admin-users-lifecycle.test.ts test/account-deletion.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4: Update the sweep.** `POST /api/v1/helpdesk/tickets/{id}/attachments` goes to `VALID_BODIES` as `null`: a JSON call with B's ticket id must answer 404.
- [ ] **Step 5: Run.** Run the step 2 command plus `test/tenancy.sweep.test.ts test/openapi.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): add ticket attachments and unassign people who stop being admins"`

---

### Task 8: Document folders, and keeping department scope safe

**Files:**
- Create: `api/src/modules/documents/documents.repository.ts` (folders part), `documents.schemas.ts`, `documents.presenter.ts`, `documents.service.ts`, `documents.admin.service.ts`, `documents.routes.ts`, `documents.admin.routes.ts`, `documents.openapi.ts`.
- Modify:
  - `api/src/app.ts`: mounts `/api/v1/documents` and `/api/v1/admin/documents`;
  - `api/src/openapi/document.ts`;
  - `api/src/modules/departments/departments.service.ts` and `.repository.ts`: `departmentHasDocuments`;
  - `api/src/modules/departments/departments.openapi.ts`: the delete summary becomes "Delete a department with no members, posts or folders".
- Test: `api/test/document-folders.test.ts`, `api/test/departments.test.ts`.

**Interfaces:**
- `FolderView { id, name, parentId, department: { id, name } | null, documentCount, createdAt }`.
- `DocumentViewer { orgId, userId, role, departmentId: string | null }`.
- `documentScopeSql(alias: string, departmentParam: string): string`: `(${alias}.department_id is null or ${alias}.department_id = ${departmentParam}::uuid)`. Admins skip the check (pass `isAdmin` to the repository and leave the clause out).
- **Department scope** is set on a top-level folder and inherited:
  - creating a subfolder copies its parent's `department_id`;
  - sending `departmentId` for a subfolder → 422 at `departmentId`;
  - changing a top-level folder's department updates it, every descendant folder and their documents in one statement, using a recursive CTE.
- Routes:

  | Route | Answer | Statuses |
  |---|---|---|
  | `GET /api/v1/documents/folders` | `{ items: FolderView[] }`: the folders the caller may see, by name; `documentCount` counts visible documents | 200, 401 |
  | `POST /api/v1/admin/documents/folders` `{ name, parentId?, departmentId? }` | 201; an unknown parent or department → 422 at that path | 201, 400, 401, 403, 409, 422 |
  | `PATCH /api/v1/admin/documents/folders/{id}` `{ name?, departmentId? }` | view | 200, 400, 401, 403, 404, 409, 422 |
  | `DELETE /api/v1/admin/documents/folders/{id}` | 204; with subfolders or documents → 409 `FOLDER_NOT_EMPTY` | 204, 400, 401, 403, 404, 409 |

- A duplicate name under the same parent answers 409 `FOLDER_EXISTS`.
- The audit actions are `document_folder.created`, `.updated` and `.deleted`.
- Deleting a department that has folders answers 409 `DEPARTMENT_HAS_DOCUMENTS` "Move or delete this department's folders first". It is checked after the posts check.

- [ ] **Step 1: Write the failing tests.**
  - **`document-folders.test.ts`:**
    - `an admin builds a tree; a subfolder inherits its parent's department`;
    - `departmentId on a subfolder answers 422`;
    - `a duplicate name under one parent answers 409; the same name elsewhere is fine`;
    - `changing a top-level folder's department moves its whole subtree and their documents` (documents inserted with SQL);
    - `an employee sees workspace-wide folders and their own department's, never another department's`;
    - `deleting a folder with a subfolder or a document answers 409; an empty one is deleted`;
    - `an employee gets 403 on the admin routes`.
  - **`departments.test.ts`:** `a department with folders cannot be deleted (409 DEPARTMENT_HAS_DOCUMENTS)`.
- [ ] **Step 2: Run them.** Run: `cd api && npx jest --runInBand test/document-folders.test.ts test/departments.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4: Update the sweep.**
  - `ID_FIELDS` gains `parentId: 'folder'` and `folderId: 'folder'`.
  - The folder POST goes to `VALID_BODIES` as `{ name: 'Sweep', parentId: B_REF }` (422), and PATCH and DELETE as `{ name: 'Sweep' }` and `null`.
- [ ] **Step 5: Run.** Run the step 2 command plus `test/tenancy.sweep.test.ts test/rbac.test.ts test/openapi.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): add document folders with inherited department scope"`

---

### Task 9: Documents and versions

**Files:**
- Modify: `documents.repository.ts`, `documents.service.ts`, `documents.admin.service.ts`, `documents.routes.ts`, `documents.admin.routes.ts`, `documents.schemas.ts`, `documents.presenter.ts`, `documents.openapi.ts`.
- Test: `api/test/documents.test.ts`.

**Interfaces:**
- `DocumentVersionView { id, versionNo, fileName, mime, sizeBytes, uploadedBy: UserSummary | null, createdAt }`.
- `DocumentListItem { id, title, description, folder: { id, name } | null, department: { id, name } | null, current: DocumentVersionView, updatedAt }`.
- `DocumentView extends DocumentListItem { versions: DocumentVersionView[] }`, newest first.
- `documentVisible(viewer, row)` uses the same rule as `documentScopeSql`.
- **Uploads** follow Task 7's order: check the size, detect the type, put the file at `orgs/<orgId>/documents/<documentId>/<uuid>.<ext>`, then a transaction with `reserveStorage`, then quiet deletion on failure.
  - **New document:** insert the document with `department_id` = its folder's (null at the root) and version 1.
  - **New version:** lock the document and insert `max(version_no) + 1`.
- Moving a document (`folderId`, which may be null) re-copies the target folder's department.
- **Deleting** removes the row (versions cascade), commits, then deletes every version's file quietly.
- The audit actions are `document.created`, `.updated`, `.version_added` and `.deleted`.
- Routes:

  | Route | Answer | Statuses |
  |---|---|---|
  | `GET /api/v1/documents?folderId&q&page&pageSize` | `Page<DocumentListItem>`: visible documents. `folderId` alone lists one folder, `q` searches everywhere visible (ranked), and neither lists the root | 200, 400, 401 |
  | `GET /api/v1/documents/{id}` | `DocumentView`, or 404 when not visible | 200, 400, 401, 404 |
  | `GET /api/v1/documents/{id}/download?versionId` | `{ url, fileName, expiresAt }` for the current version or the one named; a version of another document → 404 | 200, 400, 401, 404 |
  | `POST /api/v1/admin/documents` multipart `file`, `title`, `description?`, `folderId?` | 201 `DocumentView`; an unknown folder → 422 at `folderId` | 201, 400, 401, 403, 413, 415, 422 |
  | `PATCH /api/v1/admin/documents/{id}` `{ title?, description?, folderId? }` | `DocumentView` | 200, 400, 401, 403, 404, 422 |
  | `POST /api/v1/admin/documents/{id}/versions` multipart `file` | 201 `DocumentView`; an unknown document → 404 whatever was sent | 201, 400, 401, 403, 404, 413, 415 |
  | `DELETE /api/v1/admin/documents/{id}` | 204 | 204, 400, 401, 403, 404 |

- The multipart text fields are validated with zod after multer (`validate({ body })` placed after `createFileUpload('file', { textFields: 3 })`).

- [ ] **Step 1: Write the failing tests** in `documents.test.ts`:
  - `an admin uploads a PDF into a folder; everyone allowed lists it, reads it and gets a download link that opens as an attachment`;
  - `a new version keeps the old ones: versions 2 and 1, newest first, and download?versionId gives version 1`;
  - `an employee of another department gets 404 on a scoped document, its download, and never sees it in lists or q`;
  - `q ranks by title and description`;
  - `moving a document into a scoped folder scopes it`;
  - `deleting a document removes its row and every version's file`;
  - `an unsupported file answers 415, a file over 20 MB 413, a sandbox file over 1 MB 413, and an upload past the quota 413 STORAGE_QUOTA_EXCEEDED, all leaving no file`;
  - `a missing title answers 400 at title; an unknown folder answers 422 at folderId`;
  - `download with a versionId from another document answers 404`;
  - `download with another workspace's versionId answers 404`;
  - `an employee gets 403 on every admin document route`.
- [ ] **Step 2: Run them.** Run: `cd api && npx jest --runInBand test/documents.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4: Update the sweep.**
  - `POST /api/v1/admin/documents` goes to `SKIP` ("multipart; its folderId is covered by documents.test.ts").
  - PATCH (`{ title: 'Sweep' }`), versions (`null`) and DELETE (`null`) go to `VALID_BODIES`.
  - Add `queryVariants` for `GET /api/v1/documents`: `[{}, { folderId: b.folderId }, { q: 'Bravo' }]`.
  - The sweep's query variants only reach routes without path parameters, so the download route's `versionId` gets its own case in `documents.test.ts`: `download with another workspace's versionId answers 404`. Seed a second organisation with `createOrg` and a version there.
- [ ] **Step 5: Run.** Run the step 2 command plus `test/tenancy.sweep.test.ts test/rbac.test.ts test/openapi.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): add documents with versions and signed downloads"`

---

### Task 10: Dashboards

**Files:**
- Create: `api/src/modules/dashboard/dashboard.repository.ts`, `dashboard.service.ts`, `dashboard.routes.ts`, `dashboard.schemas.ts`, `dashboard.openapi.ts`.
- Modify: `api/src/app.ts` (mounts `/api/v1/dashboard` and `/api/v1/admin/dashboard`), `api/src/openapi/document.ts`.
- Test: `api/test/dashboard.test.ts`.

**Interfaces:**
- **`EmployeeDashboard`:**
  - `leaveBalances: LeaveBalanceView[]`: this year's, active types that track a balance, reusing `balancesFor` and `presentBalance`;
  - `tickets: { open, inProgress, resolved, overdue }`: the caller's own;
  - `pinnedPosts: { id, kind, title, publishedAt }[]`: up to 3 the caller may see (`postVisibleSql`), newest first;
  - `upcomingHolidays: HolidayView[]`: the next 3 on or after today;
  - `pendingApprovals: number`: the total of `listApprovals` for the caller;
  - `unreadNotifications: number`.
- **`AdminDashboard`:**
  - `pendingLeave: number`: every pending request;
  - `ticketsByStatus: { open, inProgress, resolved, closed }`;
  - `openTicketsByPriority: { low, medium, high, urgent }`: open and in progress;
  - `overdueTickets: number`;
  - `unassignedTickets: number`: open and in progress;
  - `headcountByDepartment: { department: { id, name } | null; count: number }[]`: active users, by department name, with "no department" last;
  - `leaveTrend: { month: string; workingDays: number }[]`: the last 6 months including the current one, `YYYY-MM`, approved working days by start month, zero-filled, oldest first;
  - `storage: { usedBytes, quotaBytes }`;
  - `users: { active, max }`.
- Every count comes from one SQL aggregate per group; there are no per-row loops.
- Routes:

  | Route | Answer | Statuses |
  |---|---|---|
  | `GET /api/v1/dashboard` | `EmployeeDashboard` | 200, 401 |
  | `GET /api/v1/admin/dashboard` | `AdminDashboard` | 200, 401, 403 |

- [ ] **Step 1: Write the failing tests** in `dashboard.test.ts` (FixedClock `2026-12-09T09:00:00Z`):
  - `the employee dashboard shows balances, own ticket counts, three pinned posts, the next three holidays and unread notifications`;
  - `a manager sees their pending approvals count; an employee without reports sees 0`;
  - `pinned posts for another department never appear`;
  - `the admin dashboard counts tickets by status and priority, overdue and unassigned`;
  - `headcount groups active people by department with no-department last`;
  - `the leave trend has six zero-filled months ending 2026-12`;
  - `storage and users report usage against the workspace limits`;
  - `an employee gets 403 on the admin dashboard`.
- [ ] **Step 2: Run them.** Run: `cd api && npx jest --runInBand test/dashboard.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4: Run them again,** plus `test/rbac.test.ts test/openapi.test.ts test/tenancy.sweep.test.ts`. Add `LIST_MARKERS` entries in Task 14. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): add the employee and admin dashboards"`

---

### Task 11: Global search

**Files:**
- Create: `api/src/modules/search/search.repository.ts`, `search.service.ts`, `search.routes.ts`, `search.schemas.ts`, `search.openapi.ts`.
- Modify: `api/src/app.ts` (mounts `/api/v1/search`), `api/src/openapi/document.ts`.
- Test: `api/test/global-search.test.ts`.

**Interfaces:**
- `searchQuery`: `q` (1–100 characters, required) and `limit` (1–20, default 5).
- `SearchResults`:
  - `people: (UserSummary & { department: { id, name } | null })[]`;
  - `posts: { id, kind, title, summary, publishedAt }[]`;
  - `documents: { id, title, folder: { id, name } | null, updatedAt }[]`.
- Each group is ranked with `ts_rank` on its `search` column, using `toPrefixTsQuery(q)`. When that returns null, every group is empty.
  - **People:** active users only.
  - **Posts:** `postVisibleSql`.
  - **Documents:** `documentScopeSql`; admins see all.
- Route:

  | Route | Answer | Statuses |
  |---|---|---|
  | `GET /api/v1/search?q&limit` | `SearchResults` | 200, 400, 401 |

- [ ] **Step 1: Write the failing tests** in `global-search.test.ts`:
  - `one query finds a person, a post and a document`;
  - `inactive people, drafts, scheduled posts and another department's posts and documents never appear`;
  - `an admin finds a scoped document that an employee cannot`;
  - `limit caps each group; q with no letters gives empty groups; a missing q answers 400`.
- [ ] **Step 2: Run them.** Run: `cd api && npx jest --runInBand test/global-search.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4: Update the sweep.** Add `queryVariants` for `GET /api/v1/search`: `[{ q: 'Alpha' }, { q: 'Bravo' }, { q: 'bravo' }]`. Every response must contain no B id and no `Bravo` text. The sweep's existing B-leak check covers this.
- [ ] **Step 5: Run.** Run the step 2 command plus `test/tenancy.sweep.test.ts test/openapi.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(api): add a global search across people, posts and documents"`

---

### Task 12: Demo tickets and documents

**Files:**
- Create: `api/src/platform/demo-data/tickets.ts`, `api/src/platform/demo-data/documents.ts`.
- Modify:
  - `api/src/platform/demo-data/seed-workspace.ts`;
  - `api/db/seed/seed.ts`;
  - `api/src/platform/sandboxes/sandboxes.service.ts` and `api/src/platform/platform.routes.ts`: they pass `storage`.
- Test: `api/test/seed.test.ts`, `api/test/sandboxes.test.ts`.

**Interfaces:**
- **`generateTickets(seed, now, people: SeedPerson[]): SeedTicket[]`**: deterministic.
  - About 40 tickets created over the last 90 days, at least 1 hour before `now`, in the template's healthcare categories (the demo departments are a hospital's).
  - Status mix: about 10 `open`, 8 `in_progress`, 12 `resolved` and 10 `closed`. Priorities: low 25%, medium 40%, high 25%, urgent 10%.
  - Each ticket has 0–3 comments, some by the demo admin and about a quarter of the admin's comments internal. All times fall between creation and `now`.
  - Every resolved or closed ticket is assigned to the demo admin, and about 70% are rated 3–5. About half of the open ones are unassigned.
  - Events are consistent with the final state: `created`, then `assigned` when assigned, then each `status_changed` step along an allowed path.
  - The demo employee has exactly two tickets: one `in_progress` with a public reply from the demo admin, and one `resolved` and unrated (so the demo shows "rate this ticket").
- **`generateDocuments(seed, now): SeedDocuments`** returns these folders, documents and files:
  - **Folders:** `Policies` (workspace-wide) with a subfolder `HR policies`; `IT guides`, scoped to `it-services`; `People & Culture forms`, scoped to `people-culture`.
  - **Documents:** six of them, one with 2 versions.
  - **Files:** each version's file is `samplePdf(title)`, a valid one-page PDF under 2 KB that `detectFileType` reports as `pdf`.
- `SeedResult` gains `tickets: number`, `documents: number` and `files: { key: string; body: Buffer; contentType: string }[]`.
  - `seedWorkspace` inserts the rows (bulk `unnest` inserts; `ticket_counters` set to the highest number) but writes no files.
  - `seedOrganization` and the sandbox service call `writeSeedFiles(storage, result.files)` after the transaction commits. It logs and continues on a failed put.
  - Both steps run only on a workspace with no tickets (or no documents) yet.
- The seed script prints the ticket and document counts.

- [ ] **Step 1: Write the failing tests.**
  - **`seed.test.ts`:**
    - `generateTickets is deterministic and keeps the rules`: allowed status paths, `rated` only on resolved or closed, every time between creation and now, and the demo employee's two tickets as described;
    - `seeding twice creates no new tickets or documents`, with the `SeedResult` shape gaining `tickets: 0, documents: 0, files: []` on the second run;
    - `every seeded document version has its file in storage and it is a PDF`;
    - `the ticket counter continues after the seeded numbers`: the next real ticket gets the highest seeded number + 1;
    - `an employee of another department sees no scoped folder`.
  - **`sandboxes.test.ts`:** `a new sandbox has tickets and downloadable documents`, and the existing `sandbox creation finishes in under 3 seconds` still passes.
- [ ] **Step 2: Run them.** Run: `cd api && npx jest --runInBand test/seed.test.ts test/sandboxes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4: Run them again.** Expected: PASS. Plan 06's notification counts are unchanged, because seeded tickets create no notifications.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): seed demo and sample workspaces with tickets and documents"`

---

### Task 13: Contract fixtures for the mobile app

**Files:**
- Create: `api/test/contracts/fixtures.ts`, `api/test/contracts.test.ts`, `api/scripts/export-contracts.ts`, `api/test/fixtures/contracts/*.json`.
- Modify: `api/package.json` (adds `"contracts:export": "tsx scripts/export-contracts.ts"`).

**Interfaces:**
- **`CONTRACTS`**: an array of `{ name, method: 'get', path, as: 'admin' | 'employee', schema: ZodType }` covering what the mobile app reads:
  - `auth-me`, `posts-feed`, `post-detail`, `notifications`, `notifications-unread-count`;
  - `directory`, `directory-profile`, `departments`;
  - `leave-types`, `leave-balances`, `leave-requests`, `leave-request`, `leave-approvals`, `leave-calendar`, `leave-holidays`;
  - `helpdesk-categories`, `helpdesk-tickets`, `helpdesk-ticket`, `helpdesk-comments`, `helpdesk-events`, `helpdesk-attachments`, `admin-helpdesk-queue`;
  - `dashboard`, `admin-dashboard`, `search`.

  Paths with ids use a placeholder (`{postId}`, `{ticketId}`, …) that `buildContractFixtures` fills from the seeded workspace.
- **`buildContractFixtures(): Promise<Record<string, unknown>>`**:
  1. truncates the test database;
  2. seeds one workspace with `seedWorkspace` (seed `20261209`, now `2026-12-09T09:00:00Z`);
  3. builds the app with that `FixedClock`;
  4. calls each contract as the demo admin or the demo employee;
  5. returns the bodies keyed by name.
- `scripts/export-contracts.ts` writes each body to `api/test/fixtures/contracts/<name>.json`, pretty-printed with a trailing newline.
- Fixtures are checked for shape, not compared byte for byte: ids and times differ between runs. The mobile tests decode them.

- [ ] **Step 1: Write the failing tests** in `contracts.test.ts`:
  - `every contract answers 200 and its body parses with its response schema` (build in memory, then `schema.parse`);
  - `every contract has a committed fixture that parses with its schema, and there are no extra fixture files`.
- [ ] **Step 2: Run them.** Run: `cd api && npx jest --runInBand test/contracts.test.ts`. Expected: FAIL (module missing, then no fixture files).
- [ ] **Step 3: Implement** `fixtures.ts` and the script, then run `npm run contracts:export`.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "test(api): export contract fixtures for the mobile app"`

---

### Task 14: Carry-forward fixes, sweep markers, API pins and documentation

**Files:**
- Create: `api/db/migrations/20261212110000_leave_indexes.sql`.
- Modify:
  - `api/src/modules/leave/leave.service.ts`, `leave.repository.ts`;
  - `api/jest.config.js`;
  - `api/test/tenancy.sweep.test.ts`, `api/test/openapi.test.ts`, `api/test/leave-requests.test.ts`;
  - `README.md`;
  - `docs/superpowers/specs/2026-12-05-multi-organisation-design.md` (§11: mark Plan 08 "(done)");
  - `docs/superpowers/plans/2026-12-02-staffhub-roadmap.md` (a dated status line);
  - `api/openapi.json`.

**Interfaces:**
- Carry-forward from the Plan 07 review:
  - indexes `leave_requests (org_id, leave_type_id)` and `leave_requests (org_id, decided_by)`;
  - `submit` re-reads the caller after `lockUser` and answers 401 `ACCOUNT_DISABLED` when they were deactivated meanwhile;
  - `insertRequest` maps 23503 on `leave_requests_leave_type_id_fkey` to 422 at `leaveTypeId`.
- `jest.config.js` gains `testTimeout: 15000`. The carried-forward flaky 5 s timeouts were all database hooks under full-suite load.

- [ ] **Step 1: Write the failing tests.**
  - **`leave-requests.test.ts`:**
    - `a submit by someone deactivated meanwhile answers 401` (deactivate between token issue and submit);
    - `a leave type deleted while a request is submitted answers 422 at leaveTypeId`. Simulate with a type deleted after the active check, through a repository-level test of `insertRequest` with a missing type id.
  - **The sweep's `LIST_MARKERS`:**

    | Route | Marker |
    |---|---|
    | `GET /api/v1/helpdesk/categories`, `GET /api/v1/admin/helpdesk/categories` | `Alpha IT` |
    | `GET /api/v1/helpdesk/tickets`, `GET /api/v1/admin/helpdesk/tickets` | `Alpha printer` (a ticket subject the owner raised) |
    | `GET /api/v1/documents/folders` | `Alpha Policies` |
    | `GET /api/v1/documents` | `Alpha Handbook` (at the root) |
    | `GET /api/v1/dashboard`, `GET /api/v1/admin/dashboard` | `Alpha Leave` (the dashboard balance) and `Alpha Front Office` (headcount) respectively |
    | `GET /api/v1/search` | `Alpha Owner` (with `q=Alpha`; see Task 11) |

    Seed these rows for A in the sweep's `beforeAll`. Allow a marker check on the first non-empty variant where a route requires a query.
  - **`openapi.test.ts`:** `documents every Plan 08 route with the statuses it can answer`. It pins every route and status list in the tables of Tasks 3–11 and asserts that the documented helpdesk, documents, dashboard and search paths equal that set.
- [ ] **Step 2: Run them.** Run: `cd api && npx jest --runInBand test/leave-requests.test.ts test/tenancy.sweep.test.ts test/openapi.test.ts`. Expected: the leave tests fail. The sweep and pins pass if Tasks 3–11 documented and isolated everything; a failure there is a bug in that task, so fix the code, not the sweep.
- [ ] **Step 3: Implement** the leave fixes, the migration and the Jest timeout. Then update the documentation:
  - **`README.md`:**
    - add `helpdesk`, `admin/helpdesk`, `documents`, `admin/documents`, `dashboard`, `admin/dashboard` and `search` entries in the existing style, stating who sees what, the SLA table, the file types, the 20 MB, 1 MB (sandbox) and 500 MB limits, and that department scope is set on top-level folders;
    - add `npm run contracts:export` under tests;
    - add "the helpdesk, document library, dashboards and search pages" to "Still to come in the web plans".
  - **The spec's §11 row and the roadmap status line.**
- [ ] **Step 4: Run the full gate.** Run: `cd api && npx prettier --write src test db && npx tsc --noEmit -p . && npx eslint src test scripts db && npm run openapi:export && npm test -- --runInBand`. Expected: everything passes, and `git diff --stat api/openapi.json` is empty after the export.
- [ ] **Step 5: Commit.** `git commit -m "test(api): sweep helpdesk and document routes, pin Plan 08 and document it"`

---

## Out of scope (recorded so nobody adds them)

- Ticket auto-close after N days resolved, SLA pauses, business-hours SLAs and escalation. The SLA counts calendar hours from creation.
- Agents who are not admins (a helpdesk role), and ticket deletion.
- Moving folders (only documents move), deleting a single old version, document comments, and previews.
- Counting avatars and post covers toward the storage quota. Each is capped at 2 MB, one per person or post, and the quota counts ticket attachments and document versions.
- Byte-for-byte drift checks of the contract fixtures (they are shape-checked).
- The web and mobile screens for all of the above (Plans 09–12).
