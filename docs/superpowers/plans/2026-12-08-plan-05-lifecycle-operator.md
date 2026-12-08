# Plan 05: Lifecycle and Operator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Workspaces and accounts can be deleted. Abandoned, unverified, expired and deleted workspaces are cleaned up on a schedule, files included. The deployment's operator can sign in with two-factor authentication, see workspace metadata, suspend and reactivate workspaces, and handle abuse reports. Every operator action and every clean-up is recorded.

**Architecture:**
- **Clean-up jobs:** an in-process runner in `src/platform/lifecycle/` runs hourly on the platform pool.
  - Every job is idempotent and safe to run on two instances at once.
  - A workspace is claimed with `FOR UPDATE SKIP LOCKED`. Its files under `orgs/<orgId>/` are deleted while the row lock is held, and then the row is deleted, so tenant rows cascade.
  - An owner's cancel waits on that same row lock. So the cancel either wins, and nothing is deleted, or loses and finds no workspace. A workspace is never left active with its files gone.
- **Request-side changes:** workspace deletion and cancellation run as `staffhub_app` through two `SECURITY DEFINER` functions. Each function allows exactly one status change and is scoped to `app_current_org()`. So the app role still holds only `UPDATE (last_active_at)` on `organizations`, and the platform role gets no new privileges on tenant tables (ruling R2).
- **Operators:** operator accounts, the platform audit log and abuse reports are platform-only tables.
  - Only `staffhub_platform` may touch them; `staffhub_app` holds no privileges on them.
  - Operator routes live in `src/platform/operator/` and are mounted by the existing platform router.
  - Operators get their own JWT secret and audience, so a workspace token never opens an operator route and an operator token never opens a workspace route.

**Tech Stack:** Node 22, TypeScript strict, Express 5, pg, dbmate SQL migrations, zod 4 with @asteasolutions/zod-to-openapi, @node-rs/argon2, jsonwebtoken, express-rate-limit, and Jest 30 with Supertest against real Postgres 18. TOTP (RFC 6238) is implemented with `node:crypto`, with no new dependency.

**Spec:** `docs/superpowers/specs/2026-12-05-multi-organisation-design.md`, which amends `docs/superpowers/specs/2026-12-02-staffhub-design.md`.
- Sections used: §6.2, §6.3 (unverified, inactive and abuse rows), §6.5, §7 (hourly sandbox clean-up), §9, §11 (Plan 05 row) and §13 (job scheduler and anonymisation fields, both left to the builder).
- Carry-forward items from the Plan 02–04 reviews are placed in Tasks 3, 9 and 10 and named there.

## Global Constraints

- **Plan 03 and Plan 04 rules still apply:**
  - Roles: `staffhub_app` and `staffhub_platform`. Neither is a superuser or has `BYPASSRLS`.
  - Tenant tables carry `org_id`, `UNIQUE (org_id, id)`, forced RLS, and the policies `tenant_isolation` and `platform_access`.
  - Hand-written parameterised SQL.
  - Request code (`src/modules/**`, `src/middleware/**`, `src/app.ts`) never imports `src/platform/**`, and `pg` is imported only in `src/db` and `src/platform`. Both rules are already enforced by ESLint.
  - Every new table or function is granted explicitly.
  - `api/test/tenancy.db.test.ts` keeps passing and is extended for each new table.
- **No new platform grants on tenant tables (R2).** The platform role already holds SELECT on every table, and INSERT/UPDATE/DELETE on `organizations`. That covers every job in this plan.
- **Platform-only tables:** `platform_operators`, `platform_audit_log` and `abuse_reports`.
  - `staffhub_app` has no privilege on them.
  - `platform_audit_log` is append-only: the platform role gets SELECT and INSERT, and no UPDATE or DELETE.
  - The catalogue test's exception list (today `PLATFORM_MAIL_TABLES = ['email_outbox']`) becomes `PLATFORM_TABLES`, and it lists every table that has `org_id` but is not a tenant table.
- **Limits and timings, kept in `api/src/lib/lifecycle-policy.ts` (request code reads them too) and tested at these values:**

  | Control | Value |
  |---|---|
  | Unverified workspace deleted | 7 days after `created_at` |
  | Workspace deletion grace period | 7 days after `deletion_requested_at` |
  | Inactivity warning | 180 days after `coalesce(last_active_at, created_at)` |
  | Inactive workspace deleted | 30 days after `inactivity_warned_at`, unless activity came after the warning |
  | Expired sandbox deleted | first job pass after `expires_at` |
  | Outbox retention | rows not `pending` are deleted 30 days after `created_at` |
  | Job pass | every hour (`LIFECYCLE_JOB_INTERVAL_MS` 3600000); at most 25 workspaces per job per pass |
  | Operator token | 30 minutes (`OPERATOR_TOKEN_TTL_SECONDS` 1800), with no refresh token |
  | Operator sign-in | 5 attempts per 15 minutes per IP, and 5 per email |
  | TOTP | SHA-1, 6 digits, 30-second steps, ±1 step accepted, each step usable once per operator |
  | Abuse reports | 5 per IP per hour; `details` 1–2000 characters |

- **Clean-up order for one workspace:**
  1. Open one platform transaction.
  2. `select … for update skip locked`, re-checking the due condition in the query.
  3. Insert a `platform_audit_log` row: action `workspace.purged`, `operator_id` null, details `{slug, reason}`.
  4. Insert the prefix `orgs/<id>/` into `storage_purge_queue`.
  5. Delete the `organizations` row.
  6. Commit.
  7. After the commit, `storage.deletePrefix('orgs/<id>/')`, then delete the queue row.

  If the database work fails, the transaction rolls back and every file stays. If a file deletion throws after the commit, the error is logged, the queue row stays with `attempts` raised, and the `purge-stored-files` job retries it on a later pass. *Changed in the final review: deleting files before the commit could leave a live workspace with no files when the commit failed.*
- **Inactivity applies only to `active`, non-sandbox workspaces.** A suspended workspace stays until the operator reactivates it. A pending-deletion workspace follows the grace period. *Ruling: §6.3 says "no sign-in"; a suspended workspace cannot sign in, so counting that time would delete it behind the operator's back.*
- **`updated_at` is not an activity or edit marker.** `touchLastActive` bumps it. Jobs read `last_active_at`, `created_at`, `inactivity_warned_at` and `deletion_requested_at` only.
- **Operators see metadata only (§9):**
  - They can see slug, name, template, status, sandbox flag, user count, storage used and the quota, the user limit, and the created, last-active, deletion-requested and warned dates.
  - They never see any user's name, email or profile (the owner's included), or any post, ticket, document or file.
- **Platform audit actions:**
  - `operator.login`, `operator.login_failed` (only when the email belongs to an operator), `workspace.suspended`, `workspace.reactivated`, `abuse_report.resolved` and `workspace.purged`.
  - Reads are not audited. *Ruling: §9 says "every operator action"; reads change nothing, and logging every page view would bury the actions that matter.*
- **New error codes:**

  | Code | Status |
  |---|---|
  | `WORKSPACE_PENDING_DELETION` | 403 |
  | `WORKSPACE_NOT_PENDING_DELETION` | 409 |
  | `CONFIRMATION_MISMATCH` | 422 |
  | `SANDBOX_NOT_DELETABLE` | 403 |
  | `OWNER_MUST_TRANSFER` | 409 |
  | `USER_DELETED` | 409 |
  | `WORKSPACE_STATE_CONFLICT` | 409 |

  These existing codes are reused:
  - `PASSWORD_INCORRECT` (400) for a wrong confirmation password;
  - `INVALID_CREDENTIALS` (401) for every operator sign-in failure;
  - `UNAUTHENTICATED` (401) for a missing or invalid operator token;
  - `BOT_CHECK_FAILED` (403).
- **Mail:**
  - New outbox kind `inactivity_warning`, with the subject `Your StaffHub workspace will be deleted in 30 days`.
  - The dispatcher also suppresses every queued row of a `pending_deletion` workspace, except kind `reset`.
- **Copy:** product copy says "workspace", never "tenant".
- **Commits:**
  - conventional messages;
  - made as the repository owner;
  - no AI or tool attribution and no `Co-Authored-By` lines.
- **OpenAPI:** `api/openapi.json` is regenerated and committed in every task that changes routes or schemas.
- **Tests:**
  - Jest always runs under a timeout.
  - Iterate with `--forceExit` if needed, but the final full suite runs without it and must exit on its own.
  - A test that holds a row lock releases its gate in `finally`.
- **Out of scope:**
  - Plan 08: storage quota enforcement on upload. Plan 05 only reports usage.
  - Plan 13: a real mail transport and multi-instance rate limits.
  - Web plans: the privacy-policy wording, the public deletion page and the operator console UI.

## Review Focus

1. **The owner cancels deletion while the purge job is running on that workspace:** either the cancel wins (the workspace is `active` and its files are intact) or the purge wins (the cancel answers 401 or 409 `WORKSPACE_NOT_PENDING_DELETION`, never 200). The workspace is never active with its files gone. *Test:* Task 3.
2. **Two job passes run at once** (two instances, or a pass that overruns the interval): each due workspace is deleted exactly once, neither pass throws, and the two passes' counts add up to the number due. *Test:* Task 2.
3. **An employee deletes their account, and an admin later invites the same email:** the invite succeeds, because the old row's email was anonymised. The old row stays as "Deleted user", inactive, and its audit rows still point at it. *Test:* Task 5.
4. **An operator's TOTP code is replayed within its 30-second window, or two sign-ins race with the same code:** exactly one sign-in succeeds, and the other answers 401 `INVALID_CREDENTIALS`. *Test:* Task 6.
5. **A warned workspace where someone signs in on day 29:** it is not deleted, its warning is cleared on the next pass, and after another 180 idle days it is warned again. *Test:* Task 4.

---

### Task 1: Lifecycle schema and storage primitives

**Files:**
- Create:
  - `api/db/migrations/20261208090000_lifecycle.sql`
  - `api/src/lib/lifecycle-policy.ts`
- Modify:
  - `api/src/lib/storage.ts`
  - `api/src/lib/local-storage.ts`
  - `api/test/storage.test.ts`
  - `api/test/tenancy.db.test.ts`
  - `api/test/db-roles.test.ts` (only if it lists table grants)

**Interfaces:**
- Produces:
  - **Column changes:**
    - `users.deleted_at timestamptz null`
    - `organizations.inactivity_warned_at timestamptz null`
  - **CHECK changes:**
    - `refresh_tokens.revoked_reason` gains `'account_deleted'`;
    - `email_outbox.kind` gains `'inactivity_warning'`.
  - **Trigger `organizations_immutable_keys`:** `BEFORE UPDATE` on `organizations`. It raises `check_violation` with the message `organization id and slug are permanent` when `NEW.id <> OLD.id` or `NEW.slug <> OLD.slug`. It applies to every role. (Carry-forward: the platform role could change the slug or id.)
  - **Indexes:**
    - `email_outbox (sent_at) WHERE status = 'sent'`
    - `email_outbox (created_at) WHERE status <> 'pending'`
    - `users (email) WHERE role = 'owner'`
    - `password_tokens (org_id, purpose, created_at)`
  - **Table `platform_audit_log`:**
    - `id uuid pk default gen_random_uuid()`
    - `operator_id uuid null` (its foreign key is added in Task 6)
    - `action text not null`
    - `target_type text null`
    - `target_id uuid null`
    - `details jsonb not null default '{}'`
    - `ip inet null`
    - `created_at timestamptz not null default now()`

    It has an index on `(created_at desc)` and no foreign key to `organizations`, because purged workspaces must keep their audit rows. Grants: `staffhub_platform` gets SELECT and INSERT; `staffhub_app` gets nothing.
  - **`lifecycle-policy.ts` constants:**
    - `UNVERIFIED_TTL_DAYS = 7`
    - `DELETION_GRACE_DAYS = 7`
    - `INACTIVITY_WARN_DAYS = 180`
    - `INACTIVITY_DELETE_AFTER_WARN_DAYS = 30`
    - `OUTBOX_RETENTION_DAYS = 30`
    - `JOB_BATCH_SIZE = 25`
    - `addDays(at: Date, days: number): Date`
  - **`FileStorage` additions:**
    - `deletePrefix(prefix: string): Promise<void>`: removes every object under the prefix. It is a no-op when nothing is there.
    - `usage(prefix: string): Promise<number>`: total bytes under the prefix, 0 when nothing is there.
  - **`orgPrefix(orgId: string): string`** returns `orgs/<orgId>/`.
  - **`assertValidOrgPrefix(prefix: string): void`** throws unless the prefix matches `^orgs/[0-9a-f-]{36}/$`. Both new methods call it first, so `deletePrefix('')` or `deletePrefix('orgs/')` can never wipe the store.

- [ ] **Step 1: Write the failing tests**
  - In `storage.test.ts`:
    - `deletePrefix removes every file under one workspace and leaves another workspace's files`;
    - `deletePrefix on an empty prefix is a no-op`;
    - `usage sums file sizes under the prefix` (put 3 files of 10, 20 and 30 bytes → 60);
    - `deletePrefix and usage refuse '', 'orgs/' and 'orgs/../'`, each rejecting.
  - In `tenancy.db.test.ts`:
    - `platform_audit_log is platform-only and append-only`: asserts with `has_table_privilege` that `staffhub_app` has none of SELECT, INSERT, UPDATE or DELETE, and that `staffhub_platform` has SELECT and INSERT but not UPDATE or DELETE;
    - `organization id and slug cannot change`: as the platform role, `update organizations set slug = 'other'` rejects with `check_violation`, and `set name = 'x'` succeeds.

- [ ] **Step 2: Run them and confirm they fail**

  Run: `cd api && npx jest test/storage.test.ts test/tenancy.db.test.ts --forceExit`
  Expected: FAIL. `deletePrefix` is not a function, and the table and trigger are missing.

- [ ] **Step 3: Write the migration with a full `-- migrate:down`, the policy module, and the storage methods**

  The local storage resolves the prefix under its root, uses `fs.rm(dir, { recursive: true, force: true })`, and walks the directory with `fs.readdir(..., { recursive: true, withFileTypes: true })` plus `stat` for `usage`.

- [ ] **Step 4: Migrate the test database and run the tests**

  Run: `cd api && npm run db:migrate:test && npx jest test/storage.test.ts test/tenancy.db.test.ts`
  Expected: PASS.

- [ ] **Step 5: Run the rollback and migrate again, to check the down migration**

  Run: `cd api && npx dbmate --env TEST_MIGRATION_DATABASE_URL --migrations-dir db/migrations --no-dump-schema rollback && npm run db:migrate:test`
  Expected: both succeed.

- [ ] **Step 6: Commit**

  `git commit -m "feat(api): add lifecycle columns, platform audit log and prefix storage"`

---

### Task 2: Job runner and the first clean-up jobs

**Files:**
- Create:
  - `api/src/platform/lifecycle/job-runner.ts`
  - `api/src/platform/lifecycle/purge.ts`
  - `api/src/platform/lifecycle/jobs.ts`
  - `api/src/platform/platform-audit.ts`
  - `api/test/lifecycle-jobs.test.ts`
- Modify:
  - `api/src/config/env.ts`
  - `api/src/server.ts`
  - `api/.env.example`
  - `api/test/helpers/*` (env defaults: jobs disabled in tests)

**Interfaces:**
- Consumes:
  - Task 1: `FileStorage.deletePrefix`, `orgPrefix`, `JOB_BATCH_SIZE`, `UNVERIFIED_TTL_DAYS`, `OUTBOX_RETENTION_DAYS`, `addDays`, `platform_audit_log`.
- Produces:
  - **`recordPlatformAudit(q: Queryable, entry: { operatorId: string | null; action: string; targetType?: string; targetId?: string; details?: Record<string, unknown>; ip?: string | null; at: Date }): Promise<void>`**, in `platform-audit.ts`.
  - **`type PurgeReason = 'sandbox_expired' | 'unverified' | 'deletion_requested' | 'inactive'`**
  - **`purgeDueWorkspaces(deps: { platform: PlatformDb; storage: FileStorage; logger: Logger }, reason: PurgeReason, now: Date, limit: number): Promise<number>`**
    - It follows the Global Constraints clean-up order, one transaction per workspace, and excludes ids that failed earlier in the same call.
    - Each reason maps to a due condition kept in one `const` map in `purge.ts`.
    - Task 2 fills in `sandbox_expired` (`is_sandbox and expires_at <= $now`, which also catches empty sandboxes stranded between claim and seed) and `unverified` (`status = 'pending_verification' and created_at <= $now - 7 days`).
    - Tasks 3 and 4 add the other two reasons.
  - **`interface LifecycleJob { name: string; run(now: Date): Promise<number> }`**
  - **`createLifecycleJobs(deps: { platform: PlatformDb; storage: FileStorage; logger: Logger }): LifecycleJob[]`**, in order:
    - `purge-expired-sandboxes`
    - `purge-unverified-workspaces`
    - `prune-outbox`: deletes rows with `status <> 'pending' and created_at <= now - 30 days`, in batches of 1000, and returns the count. *Carry-forward: outbox retention.*
  - **`interface JobRunner { start(): void; stop(): Promise<void>; runOnce(): Promise<Record<string, number>> }`**
  - **`createJobRunner(deps: { clock: Clock; logger: Logger; jobs: LifecycleJob[]; intervalMs: number }): JobRunner`**
    - `runOnce` runs the jobs in order with one `clock.now()`.
    - A job that throws is logged with its name, reported as `-1`, and does not stop the later jobs.
    - A call while a pass is running returns the running pass's promise, so passes in one process never overlap.
    - `start` runs a pass at once and then every `intervalMs`, using an `unref()`'d timer.
    - `stop` clears the timer and awaits any running pass.
  - **Env:**
    - `LIFECYCLE_JOBS_ENABLED`: `'true' | 'false'`, default `'true'`.
    - `LIFECYCLE_JOB_INTERVAL_MS`: integer ≥ 60000, default `3600000`.
  - **`server.ts`:** builds the runner when jobs are enabled, starts it after the dispatcher, and awaits `stop()` on shutdown, inside the existing 10-second hard exit.

- [ ] **Step 1: Write the failing tests in `lifecycle-jobs.test.ts`**

  Use real Postgres, the test storage under a temp root, and an injected clock.
  - `purges an expired sandbox and its files`: a sandbox past `expires_at` with one file → `runOnce()` returns `{'purge-expired-sandboxes': 1, …}`. The org row is gone, its users are gone (cascade), `usage(orgPrefix(id))` is 0, and one `platform_audit_log` row has `action = 'workspace.purged'`, `details = {slug, reason: 'sandbox_expired'}` and `operator_id` null.
  - `keeps a live sandbox and an active workspace`.
  - `purges an empty sandbox with no users`: insert an expired sandbox org row only.
  - `purges a pending workspace after 7 days and keeps one at 6 days 23 hours`.
  - `prunes sent, failed, suppressed and expired outbox rows older than 30 days, and keeps pending rows of any age`.
  - `a failing file deletion keeps that workspace and still purges the next`: a storage double whose `deletePrefix` throws for one id → that org remains, the other is purged, and the count is 1.
  - Review Focus 2: `two passes at once purge each workspace exactly once`. Make 6 expired sandboxes and call `Promise.all([runnerA.runOnce(), runnerB.runOnce()])` with two runners on two platform pools. The `purge-expired-sandboxes` counts add up to 6, there are 6 audit rows, no org rows remain, and neither pass rejects.
  - `runOnce during a running pass returns the same pass`.
  - `a job that throws is reported as -1 and later jobs still run`.

- [ ] **Step 2: Run and confirm the tests fail**

  Run: `cd api && npx jest test/lifecycle-jobs.test.ts --forceExit`
  Expected: FAIL, module not found.

- [ ] **Step 3: Implement `platform-audit.ts`, `purge.ts`, `jobs.ts` and `job-runner.ts`, and the env and server wiring**

- [ ] **Step 4: Run the tests**

  Run: `cd api && npx jest test/lifecycle-jobs.test.ts test/config.test.ts`
  Expected: PASS, and Jest exits on its own.

- [ ] **Step 5: Commit**

  `git commit -m "feat(api): run hourly clean-up of expired sandboxes, unverified workspaces and old mail"`

---

### Task 3: Workspace deletion by the owner

**Files:**
- Create:
  - `api/db/migrations/20261208100000_workspace_deletion.sql`
  - `api/test/workspace-deletion.test.ts`
- Modify:
  - `api/src/modules/organization/organization.routes.ts`, `.service.ts` (create if absent), `.repository.ts`, `.schemas.ts` and `.openapi.ts`
  - `api/src/modules/workspaces/resolve-workspace.ts`
  - `api/src/middleware/auth.ts`
  - `api/src/modules/auth/auth.service.ts` and `auth.routes.ts`
  - `api/src/modules/password-tokens/password-tokens.service.ts`
  - `api/src/platform/email-dispatcher.ts`
  - `api/src/platform/lifecycle/purge.ts` and `jobs.ts`
  - `api/src/lib/errors.ts`
  - `api/src/app.ts`
  - `api/openapi.json`

**Interfaces:**
- Consumes:
  - Task 2: `purgeDueWorkspaces`, `createLifecycleJobs`.
  - Task 1: `DELETION_GRACE_DAYS`, `addDays`.
- Produces:
  - **SQL functions**, `SECURITY DEFINER`, `SET search_path = public, pg_temp`, with EXECUTE granted to `staffhub_app` only:
    - `app_request_workspace_deletion(at timestamptz) returns timestamptz`:
      - It updates the `app_current_org()` row from `active` to `pending_deletion`, sets `deletion_requested_at = at`, and returns `deletion_requested_at`.
      - If the row is already `pending_deletion`, it returns the existing `deletion_requested_at` unchanged, so a repeat request does not restart the clock.
      - In any other status it returns null.
    - `app_cancel_workspace_deletion() returns boolean`: `pending_deletion` → `active`, clearing `deletion_requested_at`. It returns true only if a row changed.
  - **Routes**, on `createOrganizationAdminRouter`, all behind `requireRole('owner')`:
    - `POST /api/v1/admin/organization/deletion` with body `{ password: string, confirmSlug: string }`. It answers 200 `{ status: 'pending_deletion', deletionRequestedAt, deletionScheduledFor }`, where `deletionScheduledFor = requestedAt + 7 days`. Errors:
      - 400 `PASSWORD_INCORRECT`;
      - 422 `CONFIRMATION_MISMATCH` when `confirmSlug` differs from the slug (case-insensitive);
      - 403 `SANDBOX_NOT_DELETABLE` in a sandbox.

      It records the tenant audit action `organization.deletion_requested`.
    - `DELETE /api/v1/admin/organization/deletion` answers 200 `{ status: 'active' }`, or 409 `WORKSPACE_NOT_PENDING_DELETION`. It records the tenant audit action `organization.deletion_cancelled`.
  - **`sessionWorkspaceError(org: SessionWorkspace, now: Date, opts: { role: Role; allowOwnerDuringDeletion: boolean }): AppError | null`**
    - For `pending_deletion`: null when `role === 'owner' && allowOwnerDuringDeletion`, and otherwise 403 `WORKSPACE_PENDING_DELETION`.
    - The other branches are unchanged. *Carry-forward: `ACCOUNT_DISABLED` was misleading here.*
  - **`createRequireAuth(deps, options?: { allowOwnerDuringDeletion?: boolean })`**
    - The default is false.
    - It is true only on `GET /auth/me`, `POST /auth/logout-all` and `DELETE /admin/organization/deletion`.
    - Login and refresh pass true, so the owner can sign in and cancel. Everyone else is refused. Login checks this after the password check, so the deletion state is never shown to a caller without the password.
  - **`resolveActiveWorkspace`** also admits `pending_deletion` for login. The workspace lookup and find-my-workspace still hide it.
  - **Login, refresh and `GET /auth/me`** responses gain `workspaceStatus` and `deletionScheduledFor` (null unless pending), so clients can show a banner.
  - **Password tokens** (*carry-forward*): `inspect` and `complete` answer the same error as an unknown token when:
    - the workspace is suspended;
    - the workspace is an expired sandbox;
    - the workspace is `pending_deletion` and the token's user is not the owner.

    Reset requests for anyone but the owner of a pending-deletion workspace are accepted with the usual response, but queue nothing.
  - **Dispatcher suppression:** `org.is_sandbox or org.status = 'suspended' or (org.status = 'pending_deletion' and o.kind <> 'reset')`.
  - **Purge reason `deletion_requested`:** `status = 'pending_deletion' and deletion_requested_at <= $now - 7 days`, run by a new job `purge-pending-deletions`, placed after `purge-unverified-workspaces`.

- [ ] **Step 1: Write the failing tests in `workspace-deletion.test.ts`**
  - `owner schedules deletion`: 200; the body `deletionScheduledFor` is exactly 7 days after the clock; the DB status is `pending_deletion`; there is one tenant audit row.
  - `a repeat request keeps the first schedule`: advance the clock by 1 day and repeat → the same `deletionRequestedAt`.
  - `wrong password is 400 PASSWORD_INCORRECT and wrong slug is 422 CONFIRMATION_MISMATCH`, and the status stays `active`.
  - `admin and employee get 403 FORBIDDEN`.
  - `sandbox owner gets 403 SANDBOX_NOT_DELETABLE`.
  - `during the grace period the owner signs in, refreshes and reads /auth/me, but an admin's login and an existing employee session get 403 WORKSPACE_PENDING_DELETION`.
  - `owner cancels`: 200, status `active`, the employee session works again. A second cancel gets 409 `WORKSPACE_NOT_PENDING_DELETION`.
  - `the owner's other routes are refused during the grace period`: `GET /api/v1/admin/users` → 403 `WORKSPACE_PENDING_DELETION`.
  - `an invite token is refused and the owner's reset token still works during the grace period`.
  - `queued invite mail is suppressed and reset mail is sent during the grace period` (dispatcher with a fake mailer).
  - `the job purges after 7 days and not at 6 days 23 hours`: the org row and files are gone, and the audit reason is `deletion_requested`.
  - Review Focus 1: `cancel racing the purge never leaves an active workspace without files`.
    - Use a storage double whose `deletePrefix` waits on a gate promise.
    - Start `runOnce()`, wait until `deletePrefix` was entered, then fire the owner's `DELETE /deletion` without awaiting.
    - Release the gate in `finally` and await both.
    - Expect the purge count to be 1, the cancel to answer 401 or 409 (never 200), and the org row to be gone.
    - Then repeat with the cancel committed before `runOnce()`. Expect the purge count to be 0, the status `active`, and `usage > 0`.
  - `the app role still cannot update organizations.status directly`: as `staffhub_app` in `forOrg`, `update organizations set status = 'active'` rejects.

- [ ] **Step 2: Run and confirm the tests fail**

  Run: `cd api && npx jest test/workspace-deletion.test.ts --forceExit`
  Expected: FAIL, 404 on the routes.

- [ ] **Step 3: Write the migration, the routes and service, the gate changes, the token rules, the dispatcher condition and the job**

- [ ] **Step 4: Run this test file and the affected suites**

  Run: `cd api && npm run db:migrate:test && npx jest test/workspace-deletion.test.ts test/auth.routes.test.ts test/auth.middleware.test.ts test/password-tokens.test.ts test/email-outbox.test.ts test/organization.test.ts test/workspaces.test.ts`
  Expected: PASS.

- [ ] **Step 5: Regenerate OpenAPI and commit**

  `npm run openapi:export`, then `git commit -m "feat(api): let the owner delete the workspace with a 7-day grace period"`

---

### Task 4: Inactive workspaces

**Files:**
- Create:
  - `api/src/platform/lifecycle/inactivity.ts`
  - `api/test/inactivity.test.ts`
- Modify:
  - `api/src/platform/lifecycle/purge.ts` and `jobs.ts`

**Interfaces:**
- Consumes:
  - Task 2: `purgeDueWorkspaces`, `LifecycleJob`.
  - Task 1: the `inactivity_warning` kind, `INACTIVITY_WARN_DAYS`, `INACTIVITY_DELETE_AFTER_WARN_DAYS`.
  - The existing outbox insert in `src/modules/mail/outbox.repository.ts`, called with a platform transaction.
  - `env.APP_WEB_URL`.
- Produces:
  - **`warnInactiveWorkspaces(deps: { platform: PlatformDb; env: Pick<Env, 'APP_WEB_URL'> }, now: Date, limit: number): Promise<number>`**
    1. First, one statement clears `inactivity_warned_at` where `last_active_at > inactivity_warned_at`.
    2. Then it claims up to `limit` workspaces that are `active`, not sandboxes, idle since `coalesce(last_active_at, created_at) <= now - 180 days`, and not yet warned. It claims them one transaction each, with `for update skip locked`.
    3. For each, it reads the owner's email (`users where org_id = $1 and role = 'owner'`) and queues one outbox row:
       - kind `inactivity_warning`;
       - `org_id` = the workspace;
       - subject `Your StaffHub workspace will be deleted in 30 days`;
       - a body naming the workspace and its slug, the deletion date (`now + 30 days`), and the sign-in link `${APP_WEB_URL}/<slug>/login`;
       - `expires_at` = the deletion date.
    4. It sets `inactivity_warned_at = now`.
  - **Purge reason `inactive`:** `status = 'active' and not is_sandbox and inactivity_warned_at <= $now - 30 days and coalesce(last_active_at, created_at) <= inactivity_warned_at`.
  - **Jobs, appended in order:**
    - `warn-inactive-workspaces`
    - `purge-inactive-workspaces`

- [ ] **Step 1: Write the failing tests in `inactivity.test.ts`**
  - `warns the owner once at 180 days`: a pending outbox row exists with kind `inactivity_warning`, the owner's address, that subject, and a body containing the slug and the deletion date. `inactivity_warned_at` equals the clock. A second pass queues nothing.
  - `does not warn at 179 days, a sandbox, a suspended workspace or a pending workspace`.
  - `uses created_at when the workspace never had a sign-in`.
  - `deletes 30 days after the warning`: the org and files are gone, and the audit reason is `inactive`.
  - Review Focus 5: `a sign-in on day 29 cancels the deletion`. Warn, advance 29 days, sign in through `POST /auth/login` (which runs `touchLastActive`), then advance 2 days and run a pass. The workspace remains and `inactivity_warned_at` is null. Advance 180 more days and run a pass: it is warned again.

- [ ] **Step 2: Run and confirm the tests fail**

  Run: `cd api && npx jest test/inactivity.test.ts --forceExit`
  Expected: FAIL.

- [ ] **Step 3: Implement the warning job, the purge reason and the job registration**

- [ ] **Step 4: Run the tests**

  Run: `cd api && npx jest test/inactivity.test.ts test/lifecycle-jobs.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**

  `git commit -m "feat(api): warn and then delete workspaces idle for 180 days"`

---

### Task 5: Account self-deletion

**Files:**
- Create:
  - `api/test/account-deletion.test.ts`
- Modify:
  - `api/src/modules/users/me.routes.ts`, `me.service.ts`, `me.schemas.ts` and `me.openapi.ts`
  - `api/src/modules/users/users.repository.ts`
  - `api/src/modules/users/admin-users.service.ts` and `user-presenter.ts`
  - `api/src/modules/auth/refresh-tokens.repository.ts`
  - `api/src/lib/errors.ts`
  - `api/openapi.json`

**Interfaces:**
- Consumes:
  - Task 1: `users.deleted_at` and the `account_deleted` revoke reason.
- Produces:
  - **`DELETE /api/v1/me`** with body `{ password: string }`. It answers 204. Errors:
    - 400 `PASSWORD_INCORRECT`;
    - 409 `OWNER_MUST_TRANSFER` for the owner.

    It is allowed in sandboxes.
  - **`anonymiseUser(q: Queryable, userId: string, at: Date): Promise<{ avatarKey: string | null }>`** sets these fields and returns the old avatar key. *Ruling: §13 leaves the exact fields to the builder. These are every personal field on the row; the role, department and manager links stay so that records keep their shape.*

    | Field | Value |
    |---|---|
    | `full_name` | `'Deleted user'` |
    | `email` | `'deleted+' \|\| id \|\| '@deleted.invalid'` |
    | `job_title`, `phone`, `extension`, `location`, `avatar_key`, `hired_on` | null |
    | `password_hash` | a fresh argon2 hash of 32 random bytes that is never stored anywhere else |
    | `is_active` | false |
    | `deleted_at` | `at` |

  - **In the same transaction:**
    - revoke every live refresh token of the user with reason `account_deleted`;
    - mark every unused password token of the user as used;
    - record the tenant audit action `user.deleted`, with the user as actor and no `changes` (no personal data in the audit row).
  - **After commit:** `storage.delete(avatarKey)` when the old key was set. This is best effort: a failure is logged as a warning, never shown to the caller.
  - **Admin side:**
    - `AdminUser` gains `isDeleted: boolean`.
    - Reactivate, update, role change and email change on a deleted user answer 409 `USER_DELETED`.
  - **Public deletion page:** no new API. *Ruling: §6.5's "public deletion-request page" is a web page (web plans) that signs the person in and calls `DELETE /api/v1/me`. An unauthenticated deletion endpoint would let anyone delete anyone.* Add it to the web carry-forward in Task 10's docs.

- [ ] **Step 1: Write the failing tests in `account-deletion.test.ts`**
  - `an employee deletes their account`:
    - 204;
    - the row has `full_name 'Deleted user'`, the anonymised email and null contact fields;
    - `is_active` is false and `deleted_at` is set;
    - the avatar file is gone;
    - all refresh tokens have `revoked_reason = 'account_deleted'`;
    - the old access token gets 401 `ACCOUNT_DISABLED`;
    - signing in with the old email and password gets 401 `INVALID_CREDENTIALS`;
    - there is one `user.deleted` audit row whose `changes` is null.
  - `wrong password is 400 PASSWORD_INCORRECT and nothing changes`.
  - `the owner gets 409 OWNER_MUST_TRANSFER`.
  - `the directory no longer lists the user, and the admin list shows isDeleted true`.
  - `admin reactivate and update of a deleted user are 409 USER_DELETED`.
  - Review Focus 3: `the same email can be invited again`. After deletion, an admin invites the old email → 201. The new row's id differs. The old row is still "Deleted user", and audit rows whose `actor_id` is the old id still resolve to it.
  - `an unused reset token of the deleted user is refused`.

- [ ] **Step 2: Run and confirm the tests fail**

  Run: `cd api && npx jest test/account-deletion.test.ts --forceExit`
  Expected: FAIL, 404.

- [ ] **Step 3: Implement the route, the service, the repository function and the admin guards**

- [ ] **Step 4: Run the tests and the affected suites**

  Run: `cd api && npx jest test/account-deletion.test.ts test/me.test.ts test/admin-users.test.ts test/admin-users-lifecycle.test.ts test/directory.test.ts`
  Expected: PASS.

- [ ] **Step 5: Regenerate OpenAPI and commit**

  `git commit -m "feat(api): let a member delete their own account"`

---

### Task 6: Operator accounts and two-factor sign-in

**Files:**
- Create:
  - `api/db/migrations/20261209090000_platform_operators.sql`
  - `api/src/lib/totp.ts`
  - `api/src/platform/operator/operators.repository.ts`
  - `api/src/platform/operator/operator-auth.ts`
  - `api/src/platform/operator/operator-auth.routes.ts`
  - `api/src/platform/operator/operator.schemas.ts`
  - `api/src/platform/operator/operator.openapi.ts`
  - `api/src/platform/operator/create-operator.ts`
  - `api/scripts/create-operator.ts`
  - `api/test/totp.test.ts`
  - `api/test/operator-auth.test.ts`
- Modify:
  - `api/src/platform/platform.routes.ts`
  - `api/src/middleware/rate-limit.ts`
  - `api/src/config/env.ts`
  - `api/src/types/*` (`req.operator`)
  - `api/package.json` (`"operator:create": "tsx scripts/create-operator.ts"`)
  - `api/.env.example`
  - `api/test/tenancy.db.test.ts`
  - `api/openapi.json`

**Interfaces:**
- Consumes:
  - Task 2: `recordPlatformAudit`.
  - The existing `hashPassword`/`verifyPassword` and the login timing-safe dummy-hash pattern from `auth.service.ts`.
- Produces:
  - **Table `platform_operators`:**
    - `id uuid pk`
    - `email citext not null unique`
    - `password_hash text not null`
    - `totp_secret text not null` (base32)
    - `totp_last_step bigint null`
    - `is_active boolean not null default true`
    - `created_at timestamptz not null default now()`
    - `last_login_at timestamptz null`

    Grants: platform gets SELECT, INSERT and UPDATE; the app gets nothing. The migration also adds `platform_audit_log.operator_id REFERENCES platform_operators (id)`. *Ruling: the TOTP secret is stored as plain base32. It is a second factor behind an argon2 password, and the table is reachable only by the platform role. Encrypting it would need key management that Plan 13 owns.*
  - **`totp.ts`:**
    - `generateTotpSecret(): string`: 20 random bytes, RFC 4648 base32, no padding.
    - `totpAt(secretBase32: string, step: number, digits = 6): string`: HMAC-SHA1, RFC 4226 dynamic truncation, zero-padded.
    - `verifyTotp(secretBase32: string, code: string, now: Date, lastStep: number | null): number | null`: returns the matched step from `floor(now/30s) + {-1, 0, 1}` only when that step is greater than `lastStep`. It compares with `timingSafeEqual`, and a non-6-digit code returns null.
    - `otpauthUri(secretBase32: string, email: string): string`: `otpauth://totp/StaffHub:<email>?secret=…&issuer=StaffHub&algorithm=SHA1&digits=6&period=30`, URI-encoded.
  - **`createOperator(platform: PlatformDb, email: string): Promise<{ id: string; password: string; secret: string; uri: string }>`**
    - It generates a 24-character base64url password and a secret, and inserts the row.
    - A duplicate email is an error with the message `An operator with this email already exists`.
    - `scripts/create-operator.ts` parses `--email`, calls it, prints the password, the secret and the URI once, and exits non-zero on error.
  - **`POST /api/v1/operator/auth/login`** with body `{ email, password, totp }`. It answers 200 `{ accessToken, expiresIn: 1800 }`.
    - Unknown email, wrong password, wrong or replayed code and an inactive operator all answer 401 `INVALID_CREDENTIALS`.
    - The step is claimed with `update … set totp_last_step = $step, last_login_at = $now where id = $id and (totp_last_step is null or totp_last_step < $step)`. Zero rows changed counts as a replay.
    - It audits `operator.login`, or `operator.login_failed` when the email is an operator's.
  - **`createOperatorLoginRateLimiters(env)`** with the limits from the Global Constraints.
  - **`signOperatorToken(env, operatorId, now): string` and `createRequireOperator({ env, platform }): RequestHandler`**
    - The JWT is HS256 with `OPERATOR_JWT_SECRET`, `aud: 'staffhub-operator'`, `sub` = the operator id, and `typ: 'operator'`.
    - The middleware reloads the operator on every request and rejects inactive ones. It sets `req.operator = { id }`, and a failure answers 401 `UNAUTHENTICATED`.
  - **Env:**
    - `OPERATOR_JWT_SECRET`: at least 32 characters, and must differ from `JWT_ACCESS_SECRET` (a zod refine).
    - `OPERATOR_TOKEN_TTL_SECONDS`: default 1800.

- [ ] **Step 1: Write the failing TOTP tests in `totp.test.ts`**
  - With the RFC 6238 SHA-1 vectors: secret = base32 of the ASCII `12345678901234567890`, 8 digits.

    | T (seconds) | Code |
    |---|---|
    | 59 | `94287082` |
    | 1111111109 | `07081804` |
    | 1111111111 | `14050471` |
    | 1234567890 | `89005924` |
    | 2000000000 | `69279037` |

    The 6-digit codes are the last 6 digits of each.
  - `verifyTotp` accepts the previous, current and next step, and rejects two steps away.
  - It rejects a step ≤ `lastStep`.
  - It rejects `'12345'`, `'abcdef'` and `''`.
  - The `otpauthUri` contains `issuer=StaffHub` and `period=30`.

- [ ] **Step 2: Write the failing sign-in tests in `operator-auth.test.ts`**
  - `createOperator then sign in with a current code`: 200; the token verifies with `aud 'staffhub-operator'`; there is one `operator.login` audit row.
  - `wrong password, wrong code, unknown email and inactive operator are all 401 INVALID_CREDENTIALS`. The response bodies are identical apart from the request id.
  - Review Focus 4, first case: `a code used once cannot be used again`. Sign in, then sign in again with the same code in the same step → 401.
  - Review Focus 4, second case: `two sign-ins racing with one code: exactly one succeeds`. Use `Promise.all` of two logins → status codes sorted are `[200, 401]`.
  - `a workspace access token is 401 on an operator route, and an operator token is 401 on GET /api/v1/auth/me`.
  - `the sixth sign-in from one IP in 15 minutes is 429 RATE_LIMITED`.
  - `createOperator refuses a duplicate email`.
  - In `tenancy.db.test.ts`: `platform_operators is platform-only`.

- [ ] **Step 3: Run and confirm the tests fail**

  Run: `cd api && npx jest test/totp.test.ts test/operator-auth.test.ts --forceExit`
  Expected: FAIL.

- [ ] **Step 4: Implement the migration, `totp.ts`, the repository, auth, routes, script and env**

  Mount `/operator/auth` inside `createPlatformRouter`.

- [ ] **Step 5: Run the tests and the config suite**

  Run: `cd api && npm run db:migrate:test && npx jest test/totp.test.ts test/operator-auth.test.ts test/config.test.ts test/tenancy.db.test.ts`
  Expected: PASS.

- [ ] **Step 6: Regenerate OpenAPI and commit**

  `git commit -m "feat(api): add operator accounts with TOTP sign-in"`

---

### Task 7: Operator console API

**Files:**
- Create:
  - `api/src/platform/operator/console.repository.ts`
  - `api/src/platform/operator/console.service.ts`
  - `api/src/platform/operator/console.routes.ts`
  - `api/test/operator-console.test.ts`
- Modify:
  - `api/src/platform/operator/operator.schemas.ts` and `operator.openapi.ts`
  - `api/src/platform/platform.routes.ts`
  - `api/openapi.json`

**Interfaces:**
- Consumes:
  - Task 6: `createRequireOperator`, `req.operator`.
  - Task 2: `recordPlatformAudit`.
  - Task 1: `FileStorage.usage`, `orgPrefix`.
  - The existing `countLiveSandboxes`, `env.SANDBOX_MAX_LIVE`, `env.MAIL_DAILY_CAP_GLOBAL` and `src/lib/pagination.ts`.
- Produces, all under `/api/v1/operator` behind `requireOperator`:
  - **`GET /overview`** returns:

    ```
    {
      workspaces: { active, pendingVerification, suspended, pendingDeletion },
      sandboxes: { live, cap },
      mail: { sentToday, globalCap, queued },
      abuseReports: { open }
    }
    ```

    - `workspaces` counts exclude sandboxes.
    - `sentToday` counts `status = 'sent'` since UTC midnight of the clock.
    - `queued` counts `status = 'pending'`.
    - `abuseReports.open` is `0` until Task 8 adds the table.
  - **`GET /workspaces?status=&q=&includeSandboxes=&page=&pageSize=`**
    - `q` matches the slug or name, case-insensitive.
    - Sandboxes are excluded unless `includeSandboxes=true`.
    - Results are ordered by `created_at desc`.
    - Each item is `{ id, slug, name, template, status, isSandbox, userCount, maxUsers, createdAt, lastActiveAt, deletionRequestedAt, inactivityWarnedAt }`, where `userCount` counts active users.
  - **`GET /workspaces/:id`** returns the same fields plus `storageUsedBytes` (from `storage.usage`) and `storageQuotaBytes`. An unknown id is 404 `NOT_FOUND`.
  - **`POST /workspaces/:id/suspend`** with body `{ reason: string (1–500) }`.
    - It works only from `active`, otherwise 409 `WORKSPACE_STATE_CONFLICT`.
    - It audits `workspace.suspended` with `details { slug, reason }`.
    - The existing gates then refuse sign-in and sessions, and the dispatcher suppresses mail.
  - **`POST /workspaces/:id/reactivate`** works only from `suspended`, otherwise 409. It audits `workspace.reactivated`.
  - **`GET /audit-log?page=&pageSize=`** returns newest first: `{ id, operatorId, action, targetType, targetId, details, createdAt }`.
  - **Repository rule:** select explicit columns. No query in `src/platform/operator/` reads a tenant table other than `count(*)` on `users`.

- [ ] **Step 1: Write the failing tests in `operator-console.test.ts`**
  - `overview counts workspaces by status, live sandboxes against the cap, and today's sent and queued mail`: seed known rows and assert exact numbers.
  - `the list filters by status and q, hides sandboxes by default, and pages`.
  - `the list and detail carry no personal data`: the JSON of the list and of the detail for a seeded workspace contains neither the owner's email nor their full name, and has no key named `email`, `fullName` or `ownerEmail`.
  - `the detail reports storage used`: put a 100-byte file under the workspace → `storageUsedBytes: 100`.
  - `suspend then reactivate`:
    - after suspend, the workspace's user gets 403 `WORKSPACE_SUSPENDED` on `GET /auth/me` and on login;
    - a second suspend is 409 `WORKSPACE_STATE_CONFLICT`;
    - after reactivate, the session works;
    - there are 2 audit rows with the operator's id.
  - `suspend of a pending_deletion workspace is 409`.
  - `every console route is 401 without an operator token`.

- [ ] **Step 2: Run and confirm the tests fail**

  Run: `cd api && npx jest test/operator-console.test.ts --forceExit`
  Expected: FAIL.

- [ ] **Step 3: Implement the repository, service and routes, and mount them**

- [ ] **Step 4: Run the tests**

  Run: `cd api && npx jest test/operator-console.test.ts test/operator-auth.test.ts`
  Expected: PASS.

- [ ] **Step 5: Regenerate OpenAPI and commit**

  `git commit -m "feat(api): add the operator console API with suspend and reactivate"`

---

### Task 8: Abuse reports

**Files:**
- Create:
  - `api/db/migrations/20261209100000_abuse_reports.sql`
  - `api/src/platform/abuse/abuse.repository.ts`
  - `api/src/platform/abuse/abuse.routes.ts`
  - `api/src/platform/abuse/abuse.schemas.ts`
  - `api/src/platform/abuse/abuse.openapi.ts`
  - `api/test/abuse-reports.test.ts`
- Modify:
  - `api/src/platform/platform.routes.ts`
  - `api/src/platform/operator/console.*` (the overview count and the report routes)
  - `api/src/middleware/rate-limit.ts`
  - `api/test/tenancy.db.test.ts`
  - `api/openapi.json`

**Interfaces:**
- Consumes:
  - The existing `BotCheck`.
  - Task 6: `requireOperator`.
  - Task 2: `recordPlatformAudit`.
- Produces:
  - **Table `abuse_reports`:**
    - `id uuid pk`
    - `org_id uuid null REFERENCES organizations (id) ON DELETE SET NULL`
    - `workspace_slug text null` (as typed, max 64)
    - `reporter_email citext null`
    - `category text not null check in ('spam','phishing','harassment','illegal_content','other')`
    - `details text not null check (length between 1 and 2000)`
    - `status text not null default 'open' check in ('open','resolved','dismissed')`
    - `resolution_note text null`
    - `resolved_by uuid null REFERENCES platform_operators (id)`
    - `resolved_at timestamptz null`
    - `created_at timestamptz not null default now()`

    It has an index on `(status, created_at)`. Grants: platform gets SELECT, INSERT and UPDATE; the app gets nothing. It is added to `PLATFORM_TABLES` in the catalogue test. No reporter IP is stored.
  - **`POST /api/v1/abuse-reports`** (public) with body `{ workspace?: string, reporterEmail?: string (email), category, details, turnstileToken }`.
    - It runs the bot check first (403 `BOT_CHECK_FAILED`), then the IP limit (`createAbuseReportIpRateLimiter`, 5 per hour).
    - It answers 202 `{ received: true }` whether or not the workspace exists. `org_id` is set when the slug matches.
  - **`GET /api/v1/operator/abuse-reports?status=open&page=&pageSize=`** returns newest first.
  - **`POST /api/v1/operator/abuse-reports/:id/resolve`** with body `{ status: 'resolved' | 'dismissed', note?: string (≤1000) }`.
    - It answers 409 `WORKSPACE_STATE_CONFLICT` if the report is not open. *Ruling: one code for "not in a state that allows this"; a separate code buys the client nothing.*
    - It audits `abuse_report.resolved` with `details { status }`.
  - **Overview:** `abuseReports.open` now counts real rows.

- [ ] **Step 1: Write the failing tests in `abuse-reports.test.ts`**
  - `a report about an existing workspace is stored with its org_id`: 202.
  - `a report naming an unknown workspace gets the same 202 body and a null org_id`.
  - `a failed bot check is 403 and stores nothing`.
  - `details of 2001 characters and an unknown category are 400 VALIDATION_FAILED`.
  - `the sixth report from one IP in an hour is 429`.
  - `the operator lists open reports, resolves one, and a second resolve is 409`. The overview `abuseReports.open` drops by one, and there is one audit row.
  - `a purged workspace leaves its reports with org_id null`: delete the org through the platform pool, and the report row remains.
  - In `tenancy.db.test.ts`: `abuse_reports is platform-only`.

- [ ] **Step 2: Run and confirm the tests fail**

  Run: `cd api && npx jest test/abuse-reports.test.ts --forceExit`
  Expected: FAIL.

- [ ] **Step 3: Implement the migration, the routes, the limiter and the console additions**

- [ ] **Step 4: Run the tests**

  Run: `cd api && npm run db:migrate:test && npx jest test/abuse-reports.test.ts test/operator-console.test.ts test/tenancy.db.test.ts`
  Expected: PASS.

- [ ] **Step 5: Regenerate OpenAPI and commit**

  `git commit -m "feat(api): accept abuse reports and let the operator resolve them"`

---

### Task 9: Carry-forward hardening

**Files:**
- Create:
  - `api/db/migrations/20261209110000_resolve_workspace_state.sql`
- Modify:
  - `api/src/platform/signup/signup.service.ts` and `signup.schemas.ts`
  - `api/src/platform/organizations.repository.ts`
  - `api/src/middleware/rate-limit.ts`
  - `api/src/modules/sandbox/*` (persona route)
  - `api/src/modules/users/admin-users.service.ts`
  - `api/src/modules/workspaces/resolve-workspace.ts`
  - `api/src/db/db.ts` (the `app_resolve_workspace` caller)
  - `api/test/signup.test.ts`, `sandboxes.test.ts`, `admin-users.test.ts`, `workspaces.test.ts` and `auth.concurrency.test.ts`
  - `README.md`

**Interfaces:**
- Produces, each with its own test:
  - **Stale pending workspaces no longer block** (*carry-forward: sign-up abuse; an owner who forgets the sign-up password; resends spent early*).
    - A pending workspace is *stale* when it has no `verify_email` password token that is unused and unexpired.
    - `findStalePendingConflicts(q, email, slug, now): Promise<string[]>` returns the ids of stale pending workspaces whose owner email or slug collides.
    - Sign-up deletes them through the platform pool, in its transaction, before inserting.
    - A pending workspace with a live link still answers 409 `SIGNUP_PENDING` or `WORKSPACE_TAKEN`, as today.
    - *Tests:*
      - `a new sign-up replaces a pending workspace whose links have all expired`;
      - `a pending workspace with a live link still blocks`.
  - **No links in names:** `organizationName` and `fullName` reject `://`, `www.` and any `<label>.<letters≥2>` hostname shape (regex `/(:\/\/|www\.|[a-z0-9-]\.[a-z]{2,}\b)/i`) with 400 `VALIDATION_FAILED`, issue path on the field. A name like `St. Mary's` (dot then space) passes. *Test:* `names containing links are rejected`, with `Acme https://x.io`, `www.acme`, `acme.com Ltd` and `St. Mary's Hospital` (passes).
  - **Sign-up IP limiter** gets `skipFailedRequests: true`. *Test:* three 409 sign-ups and then a valid one → 201.
  - **Persona route** uses `createUserRateLimiter`. *Test:* `LOGIN_RATE_LIMIT_PER_MINUTE + 1` switches in a minute → the last is 429.
  - **Email change counts against the invite cap:** an admin's email change that sends a re-invite counts against the 100-per-day cap. At the cap it answers 429 `INVITE_LIMIT_REACHED` and changes nothing. *Test:* set the day's count to 100 → the email change gets 429 and the email is unchanged.
  - **`app_resolve_workspace`** returns `is_sandbox` and `expires_at` as well. `resolveActiveWorkspace` drops its extra `findOrganization` read. *Test:* existing workspace tests pass, and an expired sandbox slug still gets 404.
  - **Tests and docs:**
    - Add a test for the verify route's 429: `signup verify is rate limited per IP`.
    - Give the flaky `auth.concurrency` "changePassword" test a 20-second timeout.
    - The README says verification mail is limited to "5 links by default".

- [ ] **Step 1: Write the failing tests listed above**

- [ ] **Step 2: Run them and confirm the new ones fail**

  Run: `cd api && npx jest test/signup.test.ts test/sandboxes.test.ts test/admin-users.test.ts test/workspaces.test.ts --forceExit`
  Expected: FAIL only in the new tests.

- [ ] **Step 3: Implement each item**

- [ ] **Step 4: Run the tests**

  Run: `cd api && npm run db:migrate:test && npx jest test/signup.test.ts test/sandboxes.test.ts test/admin-users.test.ts test/workspaces.test.ts test/auth.concurrency.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**

  `git commit -m "fix(api): close sign-up, persona and invite-cap gaps from earlier reviews"`

---

### Task 10: Tenancy sweep, docs and full verification

**Files:**
- Modify:
  - `api/test/tenancy.sweep.test.ts`
  - `api/test/lint-boundaries.test.ts`
  - `api/test/openapi.test.ts`
  - `README.md`
  - `api/.env.example`
  - `docs/superpowers/specs/2026-12-05-multi-organisation-design.md` (§11 Plan 05 row: "done")

**Interfaces:**
- Consumes: every route added in Tasks 3–8.

- [ ] **Step 1: Extend the sweep**
  - `DELETE /api/v1/me`, `POST /api/v1/admin/organization/deletion` and `DELETE /api/v1/admin/organization/deletion`, called by a user of workspace A, never change workspace B: B's status, users and files are unchanged.
  - Every `/api/v1/operator/*` route answers 401 to a workspace owner's access token.

- [ ] **Step 2: Extend the boundary test**

  A file under `src/modules/**` that imports `src/platform/lifecycle/*` or `src/platform/operator/*` fails lint.

- [ ] **Step 3: Extend the OpenAPI test**

  Every new route is in `api/openapi.json` with its documented error statuses (`403`, `409`, `422`, `429` where they apply).

- [ ] **Step 4: Update the README**
  - API sections: deletion, account deletion, operator, abuse reports.
  - Env vars: `LIFECYCLE_JOBS_ENABLED`, `LIFECYCLE_JOB_INTERVAL_MS`, `OPERATOR_JWT_SECRET`, `OPERATOR_TOKEN_TTL_SECONDS`.
  - Operator setup: `npm run operator:create -- --email <address>`, which prints the password and the authenticator URI once.
  - Lifecycle rules: the timings table from the Global Constraints.

- [ ] **Step 5: Run the full CI set without `--forceExit`**

  Run: `cd api && npm run lint && npm run typecheck && npm test && npm run build && npm run openapi:export && git diff --exit-code openapi.json`
  Expected: all pass, Jest exits on its own, and `openapi.json` is unchanged.

- [ ] **Step 6: Commit**

  `git commit -m "test(api): sweep lifecycle and operator routes and document Plan 05"`

---

## Exit criteria

- Every task's tests pass, and the full suite passes without `--forceExit` and exits on its own.
- An owner can schedule and cancel workspace deletion, and the workspace and its files are gone 7 days later.
- A member can delete their own account. Their personal fields are anonymised, and the organisation's records remain.
- Hourly jobs remove expired sandboxes, unverified workspaces after 7 days, workspaces idle for 180 + 30 days, and outbox rows older than 30 days. Each removal leaves a `workspace.purged` row in `platform_audit_log`.
- An operator created by `npm run operator:create` can sign in only with a valid, unused TOTP code. They can see metadata, suspend and reactivate workspaces, and resolve abuse reports, and each of those actions is audited.
- `staffhub_app` holds no privilege on `platform_operators`, `platform_audit_log` or `abuse_reports`. It still holds only `UPDATE (last_active_at)` on `organizations`.
- `api/openapi.json` and the README match the code.
- **Carry-forward for the web plans**, recorded in the README:
  - the public deletion page signs in and then calls `DELETE /api/v1/me`;
  - the privacy policy states the §6.5 and lifecycle rules;
  - the operator console UI;
  - the abuse report form needs a Turnstile token.
