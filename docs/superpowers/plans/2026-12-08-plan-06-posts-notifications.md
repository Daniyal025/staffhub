# Plan 06: Posts and Notifications Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins write news and announcements, which they can schedule, pin, target at one department, give a cover image and mark as needing acknowledgement. Employees see a feed of what is published for them, can search it, and can acknowledge announcements. Everyone has an in-app notification list with an unread count, and every new announcement notifies its audience. All of this is per organisation from the start.

**Architecture:**
- **Tables:** three new tenant tables: `posts`, `post_acknowledgements` and `notifications`. Each follows the Plan 03 tenancy pattern: `org_id`, `UNIQUE (org_id, id)`, composite foreign keys, forced RLS, and both policies.
- **Modules:** `src/modules/posts/` and `src/modules/notifications/`, mounted at:
  - `/api/v1/admin/posts`, for admin writes and read statistics;
  - `/api/v1/posts`, the feed for every signed-in user;
  - `/api/v1/notifications`.
- **Who sees a post:** one SQL predicate, `postVisibleSql`, decides this. A post is visible when it is `published`, `published_at <= now` and its `department_id` is null or equals the caller's current department. The feed list, the feed detail and acknowledge all use it, so they cannot disagree.
- **Notifications:** `notify(q, input, now)` inserts notification rows inside the caller's transaction.
  - Publishing an announcement whose time has come notifies its audience in the same transaction, and stamps `posts.notified_at`.
  - A scheduled announcement is notified by a small job, `deliver-scheduled-announcements`. It runs every minute on its own runner: it finds due posts through the platform pool (read only), then claims and notifies each one through the app pool scoped to that post's organisation. The platform role therefore gets no new grants. The claim is an `UPDATE … WHERE notified_at IS NULL`, so two instances never notify twice.
- **Cover images:** they reuse the avatar upload path, magic-byte checks and the signed file URLs. They are stored under `orgs/<orgId>/posts/<postId>/`, so a workspace purge already removes them.
- **Demo data:** the sandbox and sample-workspace seed gains about three months of posts, acknowledgements and a few notifications.

**Tech Stack:** Node 22, TypeScript strict, Express 5, pg, dbmate SQL migrations, zod 4 with @asteasolutions/zod-to-openapi, multer, and Jest 30 with Supertest against real Postgres 18. No new dependencies.

**Spec:**
- `docs/superpowers/specs/2026-12-02-staffhub-design.md`: §7.3, §7.7 (notifications), §7.8 and §8 (the `posts`, `post_acknowledgements` and `notifications` rows).
- `docs/superpowers/specs/2026-12-05-multi-organisation-design.md`: §5.2–§5.6, §6.3 (the per-file and sandbox upload limits), §7 (sandboxes hold "months of posts") and §11 (the Plan 06 row).
- The roadmap entry is "Plan 03: Posts and notifications (API)" in `docs/superpowers/plans/2026-12-02-staffhub-roadmap.md`. Its exit criteria are this plan's exit criteria.

## Global Constraints

- **Plan 03–05 rules still apply:**
  - Roles: `staffhub_app` and `staffhub_platform`. Neither is a superuser or has `BYPASSRLS`.
  - Hand-written parameterised SQL.
  - Request code (`src/modules/**`, `src/middleware/**`, `src/app.ts`) never imports `src/platform/**`, and only `src/db` and `src/platform` import `pg`. ESLint already enforces both.
  - Every new table and function is granted explicitly.
- **Tenant table shape (spec §5.2–§5.4), for each new table:**
  - `org_id uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE`;
  - `UNIQUE (org_id, id)`, and an `id uuid` primary key, which the sweep snapshot orders by;
  - every reference to another tenant table is a composite foreign key that includes `org_id`;
  - `ENABLE` and `FORCE ROW LEVEL SECURITY`, with the policies `tenant_isolation` (the exact expression the other tables use) and `platform_access`;
  - `GRANT SELECT, INSERT, UPDATE, DELETE … TO staffhub_app` and `GRANT SELECT … TO staffhub_platform`, and nothing else;
  - the table goes into `TENANT_TABLES` in `test/tenancy.db.test.ts`, and `seedOrg` there inserts one row in it.
- **Post fields:**

  | Field | Rule |
  |---|---|
  | `kind` | `news` or `announcement`; fixed at creation |
  | `title` | trimmed, 1–200 characters |
  | `summary` | trimmed, 0–500 characters, default `''` |
  | `bodyMd` | 0–50 000 characters, default `''`; stored and returned verbatim (clients sanitise when rendering) |
  | `departmentId` | null means everyone; otherwise a department in this workspace, or 422 `VALIDATION_FAILED` at path `departmentId` |
  | `isPinned` | allowed on both kinds, default false |
  | `requiresAck` | announcements only (DB `CHECK`, and 422 at path `requiresAck`), default false |
  | `status` | `draft`, `published` or `archived`; a published post always has `published_at` (DB `CHECK`) |

- **Status changes** answer 409 `POST_INVALID_TRANSITION` from any other status:
  - `publish`: draft → published. The optional `publishedAt` must be no earlier than now and at most 365 days ahead; it defaults to now. A future time is a schedule.
  - `unpublish`: published or archived → draft. It keeps `notified_at`.
  - `archive`: published → archived.
- **Visibility (exit criteria):** `published`, `published_at <= now`, and `department_id IS NULL OR department_id = <the caller's department>`. A boundary post with `published_at = now` is visible. The caller's department is read from the database on each request: `req.auth.departmentId` already comes from `findActor`. A post that is not visible answers 404 `NOT_FOUND`, never 403. This rule is the same for every role; admins use the admin routes to see everything.
- **Feed order:** pinned first, then `published_at` descending, then `id`. Text search uses `toPrefixTsQuery` (`src/lib/search.ts`) against a generated `search` tsvector (`'simple'` config) over title, summary and body. A query with no letters or digits applies no text filter, as the directory does. `q` is at most 100 characters.
- **Acknowledgement:**
  - Only for visible posts with `requires_ack`. Any other post answers 409 `ACK_NOT_REQUIRED`.
  - It is idempotent: a repeat returns the first `acknowledgedAt` (`INSERT … ON CONFLICT DO NOTHING`), and two racing requests never answer 500.
- **Notifications:**

  | Field | Rule |
  |---|---|
  | `type` | matches `^[a-z]+(\.[a-z_]+)+$`, as a DB `CHECK` |
  | `title` | 1–200 characters |
  | `body` | 0–1000 characters |
  | `link` | null, or a path starting with `/`, at most 500 characters |

  - The only type in this plan is `announcement.published`, with title = the post title, body = the post summary and link = `/posts/<id>`. News never notifies.
  - **Audience:** the active users who can see the post (everyone, or that department's members), minus the author.
  - Each announcement notifies at most once, guarded by `posts.notified_at`.
- **Cover images:**
  - PNG, JPEG or WebP, checked by magic bytes (`detectImageType`). Anything else answers 415 `UNSUPPORTED_FILE_TYPE`.
  - At most 2 MB, or 1 MB in a sandbox (`SANDBOX_MAX_UPLOAD_BYTES`). Too large answers 413 `FILE_TOO_LARGE`.
  - Sent in the multipart field `cover`.
  - Key: `orgs/<orgId>/posts/<postId>/<uuid>.<ext>`.
  - Signed URL TTL: 86 400 s.
  - The new file is stored before the transaction. The old file is deleted after the commit, and so is a deleted post's cover. A failed delete is only logged.
  - Storage quota checks stay in Plan 08 (spec §11 puts them there).
- **Paging:** `pageQuery` from `src/lib/pagination.ts` (default 20, maximum 100) on every list.
- **Audit:** every admin write records an `audit_log` row in its own transaction:
  - `post.created`, `post.updated` (with `diffFields`), `post.published`, `post.unpublished`, `post.archived`, `post.deleted`, `post.cover_updated` and `post.cover_removed`;
  - `entityType` is `'post'`;
  - the `changes` field never holds the Markdown body, only `{ bodyChanged: true }`.
- **Scheduled delivery:**
  - `SCHEDULED_POSTS_INTERVAL_MS` defaults to 60 000, with a minimum of 10 000;
  - at most 25 posts per pass (`JOB_BATCH_SIZE`);
  - it runs only when `LIFECYCLE_JOBS_ENABLED` is true.
- **The sweep stays green after every task:**
  - A task that adds a mutating route adds its `VALID_BODIES` or `SKIP` entry in `test/tenancy.sweep.test.ts` in the same task.
  - Task 1 seeds organisation B's rows in the new tables.
- **Migration file:** `api/db/migrations/20261210090000_posts_notifications.sql`, with a full `-- migrate:down`. Rollback is checked in Task 1.

## Review Focus

1. **A person moved to another department, or with no department:** the feed, detail and acknowledge must follow their current department straight away. Someone with no department sees only posts for everyone. *Test: Task 5.*
2. **The scheduled boundary:** a post is invisible one millisecond before `published_at`, visible at exactly `published_at`, and notifies only once it is due. *Tests: Tasks 5 and 6.*
3. **Acknowledging what you cannot see:** a draft, a scheduled post, an archived post, another department's post or another workspace's post all answer 404. Two acknowledgements sent at once both answer 200 with one row. *Test: Task 5.*
4. **Who gets notified:** deactivated users, the author, and members of other departments get no notification. Re-publishing an announcement after unpublishing it does not notify again. *Tests: Tasks 3 and 6.*
5. **Deleting a department that posts target:** this answers 409 `DEPARTMENT_HAS_POSTS` and changes nothing. It must never answer 500, and never silently widen a post's audience to everyone. *Test: Task 3.*

---

### Task 1: Tables for posts, acknowledgements and notifications

**Files:**
- Create: `api/db/migrations/20261210090000_posts_notifications.sql`
- Modify:
  - `api/test/tenancy.db.test.ts`
  - `api/test/tenancy.sweep.test.ts`

**Interfaces:**
- Produces:
  - **Table `posts`:**
    - `id uuid pk default gen_random_uuid()`
    - `org_id` (see Global Constraints)
    - `kind text not null check (kind in ('news','announcement'))`
    - `title text not null check (length(title) between 1 and 200)`
    - `summary text not null default '' check (length(summary) <= 500)`
    - `body_md text not null default '' check (length(body_md) <= 50000)`
    - `cover_key text null`
    - `department_id uuid null`, a composite FK `(org_id, department_id) → departments (org_id, id)`, with the default `NO ACTION`
    - `is_pinned boolean not null default false`
    - `requires_ack boolean not null default false`, with `check (kind = 'announcement' or not requires_ack)`
    - `status text not null default 'draft' check (status in ('draft','published','archived'))`
    - `published_at timestamptz null`, with `check (status <> 'published' or published_at is not null)`
    - `notified_at timestamptz null`
    - `author_id uuid null`, a composite FK `→ users`, `ON DELETE SET NULL (author_id)`
    - `search tsvector generated always as (to_tsvector('simple', title || ' ' || summary || ' ' || body_md)) stored`
    - `created_at` and `updated_at timestamptz not null default now()`, with the `set_updated_at` trigger

    Indexes:
    - `(org_id, status, published_at desc)`;
    - GIN on `search`;
    - partial `(published_at) where kind = 'announcement' and status = 'published' and notified_at is null`.
  - **Table `post_acknowledgements`:**
    - `id uuid pk`
    - `org_id`
    - `post_id uuid not null`, a composite FK `→ posts`, `ON DELETE CASCADE`
    - `user_id uuid not null`, a composite FK `→ users`, `ON DELETE CASCADE`
    - `acknowledged_at timestamptz not null`
    - `unique (org_id, post_id, user_id)`
  - **Table `notifications`:**
    - `id uuid pk`
    - `org_id`
    - `user_id uuid not null`, a composite FK `→ users`, `ON DELETE CASCADE`
    - `type text not null` (with the regex check)
    - `title text not null check (length between 1 and 200)`
    - `body text not null default '' check (length <= 1000)`
    - `link text null check (link is null or (link like '/%' and length(link) <= 500))`
    - `read_at timestamptz null`
    - `created_at timestamptz not null`

    Indexes:
    - `(org_id, user_id, created_at desc, id desc)`;
    - partial `(org_id, user_id) where read_at is null`.

- [ ] **Step 1: Write the failing tests**
  - `tenancy.db.test.ts`:
    - Add the three tables to `TENANT_TABLES`.
    - `seedOrg` inserts one post (a published announcement with `requires_ack`), one acknowledgement by its user and one notification for that user. The existing loops then prove forced RLS, the policies, the grants, zero rows with no organisation set, cross-organisation `WITH CHECK` failures and cascade on organisation delete.
    - New test: `a post cannot target another organisation's department, and acknowledgements and notifications cannot point at another organisation's user`. As A, insert a post with B's `department_id`, an acknowledgement with B's `user_id`, and a notification with B's `user_id`. Each rejects with `23503`.
    - New test: `posts reject requires_ack on news, a published post without published_at, and a notification link that is not a path`. Each rejects with `23514`.
  - `tenancy.sweep.test.ts`:
    - `seedBravo` adds a published B announcement titled `Bravo Notice`, scoped to B's department with `requires_ack`; an acknowledgement by B's report; and a notification for B's report titled `Bravo notice`.
    - Add their ids to `Bravo` and `bIds`.
    - `BRAVO_ROW_COUNTS` gains `posts: 1`, `post_acknowledgements: 1` and `notifications: 1`.

- [ ] **Step 2: Run them and confirm they fail**

  Run: `cd api && npx jest test/tenancy.db.test.ts test/tenancy.sweep.test.ts`
  Expected: FAIL, because `relation "posts" does not exist`.

- [ ] **Step 3: Write the migration**

  Follow `20261205100000_tenancy.sql` for the policy and FK forms. The down section drops the three tables in reverse order.

- [ ] **Step 4: Migrate and run the tests**

  Run: `cd api && npm run db:migrate:test && npx jest test/tenancy.db.test.ts test/tenancy.sweep.test.ts`
  Expected: PASS.

- [ ] **Step 5: Check the rollback**

  Run: `cd api && npx dbmate --env TEST_MIGRATION_DATABASE_URL --migrations-dir db/migrations --no-dump-schema rollback && npm run db:migrate:test`
  Expected: both succeed.

- [ ] **Step 6: Commit**

  `git commit -m "feat(api): add posts, acknowledgements and notifications tables with row-level security"`

---

### Task 2: Notifications

**Files:**
- Create:
  - `api/src/modules/notifications/notify.ts`
  - `notifications.repository.ts`
  - `notifications.service.ts`
  - `notifications.routes.ts`
  - `notifications.schemas.ts`
  - `notifications.openapi.ts` (all in the same folder)
  - `api/test/notifications.test.ts`
- Modify:
  - `api/src/app.ts`
  - `api/src/openapi/document.ts` (import the new openapi file, as the others are imported)
  - `api/src/modules/users/me.service.ts`
  - `api/test/account-deletion.test.ts`
  - `api/test/tenancy.sweep.test.ts`
  - `api/openapi.json`

**Interfaces:**
- Produces:
  - **`interface NotifyInput { userIds: string[]; type: string; title: string; body?: string; link?: string | null }`**
  - **`notify(q: Queryable, input: NotifyInput, now: Date): Promise<number>`**
    - It deduplicates `userIds` and inserts one row per id with a single `insert … select from unnest($1::uuid[])`.
    - It returns the number of rows inserted. Empty `userIds` returns 0 without a query.
    - `created_at = now`.
  - **`interface NotificationView { id: string; type: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string }`** (ISO strings).
  - **Routes:** all are under `createRequireAuth` and act only on the caller's own rows.

    | Route | Answer | OpenAPI responses |
    |---|---|---|
    | `GET /api/v1/notifications?page&pageSize&unread=true` | `Page<NotificationView>`, newest first | 200, 400, 401 |
    | `GET /api/v1/notifications/unread-count` | `{ count: number }` | 200, 401 |
    | `POST /api/v1/notifications/{id}/read` | 204; idempotent; someone else's or unknown id → 404 `NOT_FOUND` | 204, 400, 401, 404 |
    | `POST /api/v1/notifications/read-all` | `{ updated: number }` | 200, 401 |

  - **`deleteAccount`** (Plan 05) also deletes the person's notifications, in its existing transaction.

- [ ] **Step 1: Write the failing tests** in `notifications.test.ts`. Use `FixedClock('2026-12-10T09:00:00.000Z')`.
  - `notify inserts one row per distinct user and returns the count` (ids `[a, a, b]` → 2);
  - `notify with no users inserts nothing`;
  - `lists only the caller's notifications, newest first, and filters unread`: seed 3 for the caller (one read) and 1 for another user; `?unread=true` → 2;
  - `unread-count counts only the caller's unread notifications`;
  - `marking one read sets readAt, a second call changes nothing, and another user's id answers 404`: the other user's row stays unread;
  - `read-all marks every unread notification of the caller and returns how many`: another user's rows stay unread;
  - `account deletion removes the person's notifications` (in `account-deletion.test.ts`).
  - In the sweep: add `'POST /api/v1/notifications/{id}/read': null`, and a `SKIP` entry for `POST /api/v1/notifications/read-all` with the reason "marks only the caller's own notifications; takes no ids".

- [ ] **Step 2: Run them and confirm they fail**

  Run: `cd api && npx jest test/notifications.test.ts test/account-deletion.test.ts test/tenancy.sweep.test.ts`
  Expected: FAIL, because the module is missing and the routes answer 404.

- [ ] **Step 3: Implement the module, mount it in `app.ts` at `/api/v1/notifications`, register the OpenAPI paths with `bearerSecurity`, and add the delete to `deleteAccount`**

  `read` uses `update … where id = $1 and user_id = $2 and read_at is null`. When no row changes, it checks whether the row exists for that user, to tell "already read" (204) from "not yours" (404).

- [ ] **Step 4: Run the tests, then export the OpenAPI document**

  Run: `cd api && npx jest test/notifications.test.ts test/account-deletion.test.ts test/tenancy.sweep.test.ts test/rbac.test.ts && npm run openapi:export`
  Expected: PASS. `openapi.json` gains the four paths.

- [ ] **Step 5: Commit**

  `git commit -m "feat(api): add in-app notifications with unread count and mark read"`

---

### Task 3: Admin posts: create, edit, publish, archive, delete

**Files:**
- Create:
  - `api/src/modules/posts/posts.repository.ts`
  - `posts.schemas.ts`
  - `posts.admin.service.ts`
  - `posts.admin.routes.ts`
  - `post-presenter.ts`
  - `posts.openapi.ts`
  - `announcement-notifications.ts` (all in the same folder)
  - `api/test/admin-posts.test.ts`
- Modify:
  - `api/src/app.ts`
  - `api/src/openapi/document.ts`
  - `api/src/modules/departments/departments.service.ts`
  - `departments.repository.ts`
  - `departments.openapi.ts`
  - `api/test/departments.test.ts`
  - `api/test/tenancy.sweep.test.ts`
  - `api/openapi.json`

**Interfaces:**
- Consumes: `notify` (Task 2).
- Produces:
  - **`interface PostDepartment { id: string; name: string; slug: string }`**
  - **`interface AdminPostListItem`:**
    - `id`, `kind`, `title`, `summary`, `coverUrl: string | null`, `department: PostDepartment | null`;
    - `isPinned`, `requiresAck`, `status`, `publishedAt: string | null`, `author: UserSummary | null`;
    - `acknowledgedCount: number`, `createdAt`, `updatedAt`.
  - **`interface AdminPost extends AdminPostListItem { bodyMd: string }`**
  - **`notifyAnnouncementIfDue(tx: Queryable, postId: string, now: Date): Promise<number>`**, in `announcement-notifications.ts`.
    - It claims with `update posts set notified_at = $now where id = $1 and kind = 'announcement' and status = 'published' and published_at <= $now and notified_at is null returning department_id, author_id, title, summary`.
    - When it claims a row, it calls `notify` for the audience (active users, in the department when one is set, minus the author) and returns the count. Otherwise it returns 0.
    - Task 6 reuses it.
  - **Routes under `/api/v1/admin/posts`,** behind `createRequireAuth` and `requireAdmin()`:

    | Route | Answer | OpenAPI responses |
    |---|---|---|
    | `GET /?status=draft\|scheduled\|published\|archived&kind&departmentId&q&page&pageSize` | `Page<AdminPostListItem>`, newest `created_at` first. `scheduled` means published with `published_at > now`; `published` means published with `published_at <= now` | 200, 400, 401, 403 |
    | `POST /` with `{ kind, title, summary?, bodyMd?, departmentId?, isPinned?, requiresAck? }` | 201 `AdminPost`, always a draft | 201, 400, 401, 403, 422 |
    | `GET /{id}` | `AdminPost` | 200, 400, 401, 403, 404 |
    | `PATCH /{id}` with `{ title?, summary?, bodyMd?, departmentId? (nullable), isPinned?, requiresAck? }` | `AdminPost` | 200, 400, 401, 403, 404, 422 |
    | `DELETE /{id}` | 204 | 204, 400, 401, 403, 404 |
    | `POST /{id}/publish` with `{ publishedAt? }` | `AdminPost` | 200, 400, 401, 403, 404, 409, 422 |
    | `POST /{id}/unpublish` | `AdminPost` | 200, 400, 401, 403, 404, 409 |
    | `POST /{id}/archive` | `AdminPost` | 200, 400, 401, 403, 404, 409 |

  - **Writes:** each write locks the post row (`for update`), records the audit row, and runs in one `db.forOrg(orgId).withTransaction`. `publish` calls `notifyAnnouncementIfDue` inside that transaction.
  - **Department deletion:** `DELETE /api/v1/admin/departments/{id}` answers 409 `DEPARTMENT_HAS_POSTS` when any post targets the department. It checks this after `DEPARTMENT_NOT_EMPTY`.

- [ ] **Step 1: Write the failing tests** in `admin-posts.test.ts`. Use `FixedClock('2026-12-10T09:00:00.000Z')`, an admin, an employee in department D, an employee in department E, a deactivated employee in D, and one more admin.
  - `creates a draft announcement and records post.created`: 201, `status: 'draft'`, `publishedAt: null`, author is the admin, and an audit row exists with action `post.created`;
  - `validates the fields`: title of 201 characters → 400; `requiresAck` on news → 422 at path `requiresAck`; an unknown `departmentId` → 422 at path `departmentId`; a title of only spaces → 400;
  - `edits a post and records only the changed fields`: the PATCH changes the title and body; the audit `changes` hold the title before and after, plus `bodyChanged: true`, and do not hold the body text;
  - `publishing an announcement for everyone notifies every active user except the author, once`: the deactivated user gets nothing; `notified_at` is set; unpublish then publish again → no new notifications;
  - `publishing a department announcement notifies only that department's active members`;
  - `publishing news notifies nobody`;
  - `a scheduled publish stores the time and notifies nobody yet`: `publishedAt` = now + 1 day → 200, and there are 0 notifications;
  - `publish refuses a time in the past or more than 365 days ahead with 422, and a published post with 409 POST_INVALID_TRANSITION`;
  - `archive only from published, unpublish from published or archived; each records its audit action`;
  - `the list filters by status, including scheduled, by kind, by department and by text`;
  - `an employee gets 403 on every admin posts route`;
  - `delete removes the post and its acknowledgements and records post.deleted`;
  - in `departments.test.ts`: `deleting a department that a post targets answers 409 DEPARTMENT_HAS_POSTS and keeps both` (Review Focus 5).
  - Sweep `VALID_BODIES`:
    - `POST /api/v1/admin/posts`: `{ kind: 'announcement', title: 'Sweep Post', departmentId: B_REF }`;
    - `PATCH …/{id}`: `{ title: 'Changed by the sweep' }`;
    - `DELETE …/{id}`, `POST …/{id}/unpublish` and `POST …/{id}/archive`: `null`;
    - `POST …/{id}/publish`: `{}`.

- [ ] **Step 2: Run them and confirm they fail**

  Run: `cd api && npx jest test/admin-posts.test.ts test/departments.test.ts test/tenancy.sweep.test.ts`
  Expected: FAIL, because the routes answer 404 and the department delete answers 500.

- [ ] **Step 3: Implement the repository, presenter, schemas, service, routes and OpenAPI; mount the router in `app.ts`; add the department check**

  The presenter signs cover URLs with the storage, the same way `presentUserSummary` signs avatars.

- [ ] **Step 4: Run the tests and export the OpenAPI document**

  Run: `cd api && npx jest test/admin-posts.test.ts test/departments.test.ts test/tenancy.sweep.test.ts test/rbac.test.ts && npm run openapi:export`
  Expected: PASS.

- [ ] **Step 5: Commit**

  `git commit -m "feat(api): let admins write, schedule, publish and archive posts"`

---

### Task 4: Cover images

**Files:**
- Modify:
  - `api/src/middleware/upload.ts`
  - `api/src/lib/image-type.ts`
  - `api/src/modules/users/me.service.ts`
  - `api/src/modules/posts/posts.admin.service.ts`
  - `posts.admin.routes.ts`
  - `posts.openapi.ts`
  - `api/test/tenancy.sweep.test.ts`
  - `api/openapi.json`
- Create: `api/test/post-covers.test.ts`

**Interfaces:**
- Produces:
  - **`createImageUpload(field: string): RequestHandler`** has the same limits and error mapping as the avatar upload today, with the field name in the messages. `createAvatarUpload()` becomes `createImageUpload('avatar')`, and the avatar tests keep passing unchanged.
  - **`IMAGE_FILE_TYPES: Record<ImageType, { extension: string; contentType: string }>`** moves from `me.service.ts` to `image-type.ts`, and both services use it.
  - **`PUT /api/v1/admin/posts/{id}/cover`** (multipart, field `cover`) → `AdminPost` with `coverUrl` set. OpenAPI responses: 200, 400, 401, 403, 404, 413, 415.
  - **`DELETE /api/v1/admin/posts/{id}/cover`** → 204. Having no cover is fine. OpenAPI responses: 204, 400, 401, 403, 404.
  - **Deleting a post** now deletes its cover file after the commit.

- [ ] **Step 1: Write the failing tests** in `post-covers.test.ts`. Check files on disk under `TEST_STORAGE_DIR` from `test/helpers/storage.ts`.
  - `uploads a PNG cover, returns a signed URL and stores it under the post's folder`: the key matches `^orgs/<orgId>/posts/<postId>/[0-9a-f-]{36}\.png$`; there is a `post.cover_updated` audit row;
  - `replacing a cover deletes the old file after the new one is saved`;
  - `a text file answers 415 UNSUPPORTED_FILE_TYPE and stores nothing`;
  - `a file over 2 MB answers 413`, and `in a sandbox a 1.5 MB cover answers 413`;
  - `removing the cover clears it, deletes the file and records post.cover_removed`;
  - `deleting a post deletes its cover file`;
  - `a cover for an unknown post answers 404 and leaves no file behind`: the file is stored before the transaction, so this proves it is deleted again when the transaction fails;
  - `an admin of another workspace cannot set or remove this post's cover`: 404, and the file and key are unchanged.
  - Sweep: add `'DELETE /api/v1/admin/posts/{id}/cover': null`, and a `SKIP` entry for `PUT /api/v1/admin/posts/{id}/cover` with the reason "multipart upload; isolation is covered in post-covers.test.ts".

- [ ] **Step 2: Run them and confirm they fail**

  Run: `cd api && npx jest test/post-covers.test.ts`
  Expected: FAIL, because the routes answer 404.

- [ ] **Step 3: Implement the upload refactor, the routes and the cover service methods**

  Follow `setAvatar` and `removeAvatar`: check the sandbox size before detecting the type, store before the transaction, and delete quietly after it.

- [ ] **Step 4: Run the cover tests, the avatar tests and the sweep, then export the OpenAPI document**

  Run: `cd api && npx jest test/post-covers.test.ts test/me.test.ts test/sandboxes.test.ts test/tenancy.sweep.test.ts && npm run openapi:export`
  Expected: PASS.

- [ ] **Step 5: Commit**

  `git commit -m "feat(api): add cover images to posts"`

---

### Task 5: The feed, acknowledgements and read statistics

**Files:**
- Create:
  - `api/src/modules/posts/posts.feed.service.ts`
  - `api/src/modules/posts/posts.routes.ts`
  - `api/test/posts-feed.test.ts`
- Modify:
  - `api/src/modules/posts/posts.repository.ts`
  - `posts.admin.service.ts`
  - `posts.admin.routes.ts`
  - `posts.openapi.ts`
  - `api/src/app.ts`
  - `api/test/tenancy.sweep.test.ts`
  - `api/openapi.json`

**Interfaces:**
- Consumes: the presenter and repository (Task 3).
- Produces:
  - **`postVisibleSql(alias: string, nowParam: string, departmentParam: string): string`** in `posts.repository.ts`. It is the single source of the visibility rule, and every feed query and the acknowledge path embed it.
  - **`interface FeedPost`:**
    - `id`, `kind`, `title`, `summary`, `coverUrl`, `department: PostDepartment | null`;
    - `isPinned`, `requiresAck`, `publishedAt: string`, `author: UserSummary | null`;
    - `acknowledgedAt: string | null`, which is the caller's own acknowledgement.
  - **`interface FeedPostDetail extends FeedPost { bodyMd: string }`**
  - **Feed routes** under `/api/v1/posts`, behind `createRequireAuth`:

    | Route | Answer | OpenAPI responses |
    |---|---|---|
    | `GET /?kind&q&page&pageSize` | `Page<FeedPost>` | 200, 400, 401 |
    | `GET /{id}` | `FeedPostDetail`; not visible → 404 | 200, 400, 401, 404 |
    | `POST /{id}/acknowledge` | `{ acknowledgedAt: string }`; not visible → 404; no ack needed → 409 `ACK_NOT_REQUIRED` | 200, 400, 401, 404, 409 |

  - **`GET /api/v1/admin/posts/{id}/acknowledgements`** answers:
    ```
    {
      audienceCount: number,
      acknowledgedCount: number,
      acknowledged: { user: UserSummary, acknowledgedAt: string }[],
      pending: UserSummary[]
    }
    ```
    - `audienceCount` counts active users who can see the post today.
    - `acknowledged` lists every acknowledgement, oldest first, including people since deactivated.
    - `pending` lists the active audience members without one, by name.
    - OpenAPI responses: 200, 400, 401, 403, 404.

- [ ] **Step 1: Write the failing tests** in `posts-feed.test.ts`. Use `FixedClock('2026-12-10T09:00:00.000Z')`. Set up departments D and E, employees `d1` (in D), `e1` (in E) and `n1` (no department), and an admin. Insert posts through the admin service, or with direct inserts where noted.
  - `shows only published posts for everyone or the caller's department, pinned first, then newest` (exit criterion): `d1` sees the everyone posts and the D post, but not the E post, the draft or the archived post, in the expected order;
  - `a scheduled post is invisible until published_at and visible at exactly published_at` (exit criterion, Review Focus 2): publish for now + 1 hour; it is absent; `clock.advance(3_599_999)` → still absent; `advance(1)` → present, and the detail answers 200;
  - `a department post is invisible to other departments in the list, the detail and acknowledge` (exit criterion): `e1` gets 404 on the D post's detail and acknowledge;
  - `someone without a department sees only posts for everyone, and moving department changes the feed at once` (Review Focus 1): move `d1` to E through the admin users API; the D post disappears and the E post appears;
  - `filters by kind and searches title, summary and body by prefix`: `q: 'quarter'` matches a body containing "quarterly"; `q: '&|!'` returns the unfiltered list;
  - `acknowledging records the time once; a repeat returns the first time; two at once both answer 200 with one row` (Review Focus 3);
  - `acknowledging a draft, a scheduled post, an archived post or another workspace's post answers 404; a post that needs no acknowledgement answers 409 ACK_NOT_REQUIRED`;
  - `the list shows the caller's own acknowledgement only`;
  - `read statistics count the active audience, list acknowledgements oldest first and the active members still pending`: `d1` has acknowledged; another D member is pending; a deactivated D member who acknowledged earlier is in `acknowledged` but not in `audienceCount`;
  - `an employee gets 403 on the read statistics`.
  - Sweep: add `'POST /api/v1/posts/{id}/acknowledge': null`.

- [ ] **Step 2: Run them and confirm they fail**

  Run: `cd api && npx jest test/posts-feed.test.ts`
  Expected: FAIL, because the routes answer 404.

- [ ] **Step 3: Implement the feed service, routes, statistics and OpenAPI; mount `/api/v1/posts` in `app.ts`**

  Acknowledge runs in one transaction:
  1. select the post with `postVisibleSql … for share`;
  2. insert `on conflict (org_id, post_id, user_id) do nothing`;
  3. select the stored `acknowledged_at`.

- [ ] **Step 4: Run the tests and export the OpenAPI document**

  Run: `cd api && npx jest test/posts-feed.test.ts test/admin-posts.test.ts test/tenancy.sweep.test.ts test/rbac.test.ts && npm run openapi:export`
  Expected: PASS.

- [ ] **Step 5: Commit**

  `git commit -m "feat(api): add the post feed, acknowledgements and read statistics"`

---

### Task 6: Notifying scheduled announcements when they go live

**Files:**
- Create:
  - `api/src/platform/scheduled-announcements.ts`
  - `api/test/scheduled-announcements.test.ts`
- Modify:
  - `api/src/config/env.ts`
  - `api/src/server.ts`
  - `api/test/config.test.ts`
  - `api/.env.example` (add `SCHEDULED_POSTS_INTERVAL_MS=60000` under the lifecycle settings)

**Interfaces:**
- Consumes: `notifyAnnouncementIfDue` (Task 3), `createJobRunner` and `JOB_BATCH_SIZE` (Plan 05).
- Produces:
  - **`deliverScheduledAnnouncements(deps: { platform: PlatformDb; db: Db; logger: Logger }, now: Date, limit: number): Promise<number>`**
    - It reads `select org_id, id from posts where kind = 'announcement' and status = 'published' and published_at <= $1 and notified_at is null order by published_at limit $2` through the platform pool.
    - For each row, it runs `db.forOrg(orgId).withTransaction((tx) => notifyAnnouncementIfDue(tx, id, now))`.
    - An error on one post is logged with the post id, and the pass carries on.
    - It returns the number of posts it notified.
  - **`createScheduledAnnouncementJobs(deps): LifecycleJob[]`** returns the one job, `deliver-scheduled-announcements`.
  - **Env:** `SCHEDULED_POSTS_INTERVAL_MS`, an int with a minimum of 10 000 and a default of 60 000.
  - **`server.ts`:** a second `createJobRunner` with this interval, started and stopped beside the lifecycle runner, only when `LIFECYCLE_JOBS_ENABLED` is true.

- [ ] **Step 1: Write the failing tests** in `scheduled-announcements.test.ts`. Use a `FixedClock`, and two workspaces A and B, each with a scheduled announcement due at T.
  - `before the time nothing is notified; at the time each workspace's audience is notified once` (Review Focus 2): one pass at T − 1 ms → 0; a pass at T → 2, with A's users notified about A's post only and B's about B's; another pass → 0;
  - `two passes at once notify each announcement once`: `Promise.all` of two passes → the counts sum to 2, and there is one notification per user per post;
  - `news, drafts, and announcements unpublished before their time are skipped`;
  - `an announcement re-published after unpublishing is not notified again` (Review Focus 4);
  - `one failing workspace does not stop the others`: a `Db` proxy whose `forOrg(A)` rejects → B is still notified, and the error is logged;
  - in `config.test.ts`: `SCHEDULED_POSTS_INTERVAL_MS defaults to 60000 and refuses 9999`.

- [ ] **Step 2: Run them and confirm they fail**

  Run: `cd api && npx jest test/scheduled-announcements.test.ts test/config.test.ts`
  Expected: FAIL, because the module is missing.

- [ ] **Step 3: Implement the job, the env setting and the runner in `server.ts`**

- [ ] **Step 4: Run the tests and the lint-boundary test**

  Run: `cd api && npx jest test/scheduled-announcements.test.ts test/config.test.ts test/lint-boundaries.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**

  `git commit -m "feat(api): notify scheduled announcements when they go live"`

---

### Task 7: Posts in demo and sample workspaces

**Files:**
- Create: `api/src/platform/demo-data/posts.ts`
- Modify:
  - `api/src/platform/demo-data/seed-workspace.ts`
  - `api/src/platform/sandboxes/sandboxes.service.ts`
  - `api/db/seed/seed.ts`
  - `api/test/seed.test.ts`
  - `api/test/sandboxes.test.ts`

**Interfaces:**
- Produces:
  - **`interface SeedPost`:**
    - `kind`, `title`, `summary`, `bodyMd`;
    - `departmentSlug: string | null`;
    - `isPinned`, `requiresAck`;
    - `status: 'draft' | 'published'`;
    - `publishedAt: Date | null`.
  - **`generatePosts(seed: number, now: Date): SeedPost[]`.** It is deterministic for one seed and one time, and gives:
    - 10 news and 10 announcements, published between 90 days and 1 hour before `now`;
    - 2 pinned announcements, one of them for everyone;
    - 3 announcements that require acknowledgement, one of them in `it-services` (the demo employee's department);
    - 4 posts scoped to departments, among them `it-services` and `people-culture`;
    - 1 announcement scheduled for `now` + 6 hours;
    - 1 draft.

    Titles and bodies are generic workplace copy, with no real organisation names.
  - **`SeedWorkspaceInput` gains `now: Date`, and `SeedResult` gains `posts: number`.**
    - **Authorship:** the demo admin writes every post.
    - **Past announcements:** they get `notified_at = published_at`, so the job does not notify the whole back catalogue. Instead, the demo employee gets a notification for each of the 3 newest visible announcements, with the newest unread.
    - **Acknowledgements:** about half of each ack post's active audience, chosen from the seed, at times after `published_at`.
    - **Re-running:** posts are seeded only when the workspace has none, so a second run creates nothing.
  - **Callers:**
    - The sandbox service passes `clock.now()`.
    - `db/seed/seed.ts` passes `new Date()`.

- [ ] **Step 1: Write the failing tests**
  - `seed.test.ts`:
    - `generatePosts is deterministic for one seed and time, and varies with the seed`;
    - `generated posts are well formed`: every field is within the Global Constraints limits; `requiresAck` only on announcements; published dates fall within the 90 days before `now` except the one scheduled post; exactly one draft;
    - `seeding twice creates no new posts`;
    - `the demo employee's feed shows pinned posts first and at least one post that needs acknowledgement`: call the feed service for the demo employee in a seeded sample workspace.
  - `sandboxes.test.ts`:
    - `a new sandbox has posts and the demo employee has notifications`;
    - the existing `sandbox creation finishes in under 3 seconds` still passes.

- [ ] **Step 2: Run them and confirm they fail**

  Run: `cd api && npx jest test/seed.test.ts test/sandboxes.test.ts`
  Expected: FAIL, because `generatePosts` is missing.

- [ ] **Step 3: Implement the generator and the seeding step**

  Insert all posts with one multi-row insert, and use the same approach for the acknowledgements, to stay within the 3-second sandbox budget.

- [ ] **Step 4: Run the tests**

  Run: `cd api && npx jest test/seed.test.ts test/sandboxes.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**

  `git commit -m "feat(api): seed demo and sample workspaces with posts"`

---

### Task 8: Coverage sweep, API pins and documentation

**Files:**
- Modify:
  - `api/test/tenancy.sweep.test.ts`
  - `api/test/openapi.test.ts`
  - `README.md`
  - `docs/superpowers/specs/2026-12-05-multi-organisation-design.md` (§11: mark the Plan 06 row "(done)")
  - `docs/superpowers/plans/2026-12-02-staffhub-roadmap.md` (a dated status line, like the existing ones)
  - `api/openapi.json`

**Interfaces:**
- Consumes: every route from Tasks 2–5.

- [ ] **Step 1: Write the failing tests**
  - **Sweep, `beforeAll`:** organisation A gets a published announcement for everyone, titled `Alpha Notice`, and a notification for A's owner, titled `Alpha notice`.
  - **Sweep, `LIST_MARKERS`:**
    - `GET /api/v1/posts`: `Alpha Notice`;
    - `GET /api/v1/admin/posts`: `Alpha Notice`;
    - `GET /api/v1/notifications`: `Alpha notice`.
  - **Sweep, `queryVariants`:**
    - `GET /api/v1/posts`: `[{}, { q: 'Bravo' }, { q: 'bravo' }, { kind: 'announcement' }]`;
    - `GET /api/v1/admin/posts`: the same, plus `{ departmentId: b.departmentId }` and `{ status: 'published' }`.
  - **`openapi.test.ts`:** `documents every Plan 06 route with the statuses it can answer`. It pins every route and status list from the Interfaces tables of Tasks 2–5, plus the existing 409 on `DELETE /api/v1/admin/departments/{id}`.

- [ ] **Step 2: Run them**

  Run: `cd api && npx jest test/tenancy.sweep.test.ts test/openapi.test.ts`
  Expected: the new assertions pass if Tasks 2–5 documented and isolated everything. Any failure is a bug in those tasks: fix the code, not the sweep.

- [ ] **Step 3: Update the documentation**
  - In `README.md`:
    - add the posts, feed and notifications API sections, in the style of the existing ones;
    - add `SCHEDULED_POSTS_INTERVAL_MS` to the settings list;
    - move "posts and notifications" from "what is still to come" to built.
  - Update the spec's §11 row and the roadmap status line.

- [ ] **Step 4: Run the full suite, the type check, lint and the export**

  Run: `cd api && npx prettier --write src test && npx tsc --noEmit -p . && npx eslint src test scripts && npm run openapi:export && npm test -- --runInBand`
  Expected: everything passes, and `git diff --stat api/openapi.json` is empty after the export.

- [ ] **Step 5: Commit**

  `git commit -m "test(api): sweep posts and notifications routes and document Plan 06"`
