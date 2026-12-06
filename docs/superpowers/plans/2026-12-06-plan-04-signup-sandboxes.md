# Plan 04: Sign-up and Sandboxes Implementation Plan

**Goal:** Any organisation can create its own workspace, verify it by email and sign in. Any visitor can open a 24-hour demo workspace of their own. All outbound email leaves through a capped, durable queue instead of the request path.

**Architecture:**
- **Workspace creation:** only the `organizations` row is written through the platform pool (`staffhub_platform`), which already holds INSERT/UPDATE on it. Everything inside a new workspace is written through `db.forOrg(newOrgId)` as `staffhub_app`, under row-level security. So Plan 04 grants the platform role no new tenant-table privileges.
- **Outbound mail:** every message is inserted into an `email_outbox` table inside the caller's transaction. A dispatcher on the platform pool sends due rows, applies the daily caps and suppresses mail for sandboxes and suspended workspaces.
- **Platform routes:** sign-up, verification and sandbox creation live in `src/platform/`. `server.ts` builds them, and `createApp` mounts the router it is given, so `app.ts` never imports the platform module.

**Tech Stack:** Node 22, TypeScript strict, Express 5, pg, dbmate SQL migrations, zod 4 with @asteasolutions/zod-to-openapi, express-rate-limit, Jest 30 with Supertest against real Postgres 18, and Cloudflare Turnstile for the bot check.

**Spec:** `docs/superpowers/specs/2026-12-05-multi-organisation-design.md`, which amends `docs/superpowers/specs/2026-12-02-staffhub-design.md`. Sections used: §5.5 (bot check, platform work), §6.1, §6.3, §6.4, §7, §8 and §11 (Plan 04 row). Carry-forward items from the Plan 02 and Plan 03 reviews are listed under Task 7.

## Global Constraints

- **Plan 03 rules still apply:**
  - Postgres 15 or later.
  - Roles: `staffhub_app` and `staffhub_platform`. Neither is a superuser or has `BYPASSRLS`.
  - `app.org_id` is set through `set_config(..., true)` and read only through `app_current_org()`.
  - Every tenant table has `org_id`, `UNIQUE (org_id, id)`, forced RLS, and the policies `tenant_isolation` and `platform_access`.
  - References between tenant tables are composite foreign keys.
  - Org-scoped tokens use the form `<orgId>.<secret>`.
  - Stored file keys are prefixed `orgs/<orgId>/`.
  - Routes, services and repositories use hand-written parameterised SQL.
  - Request code (`src/modules/**`, `src/middleware/**`, `src/app.ts`) never imports `src/platform/**`. This is already enforced by ESLint.
- **Migrations:**
  - Every new table or function is granted explicitly. The blanket grant in `20261205090000` covers only the tables that existed then.
  - The catalogue test in `api/test/tenancy.db.test.ts` must keep passing, extended where this plan adds a table.
- **Limits, with defaults set in env and tested at these values:**

  | Control | Value |
  |---|---|
  | Sign-ups | 3 per IP per day |
  | Pending workspaces | 1 per owner email |
  | Active users | 50 per workspace (`organizations.max_users`) |
  | Invitations | 100 per workspace per day |
  | Mail per workspace | 200 per day |
  | Mail in total | 300 per day (`MAIL_DAILY_CAP_GLOBAL`) |
  | Sandbox lifetime | 24 hours |
  | Sandboxes | 3 per IP per hour; 200 live at once |
  | Verification link | valid for 24 hours |
  | Resend cooldowns (verification, reset, find-my-workspace) | 5 minutes per address |

  "Per day" means the UTC calendar day of the injected clock.
- **Mail caps:** a message over a cap stays queued and is sent after the next UTC midnight. It is never dropped silently. Sandboxes and suspended workspaces send no mail, and their queued rows become `suppressed`.
- **Bot check:** `POST /signup` and `POST /sandboxes` verify a Turnstile token server-side before anything else. If the token fails, or Cloudflare cannot be reached, the answer is 403 `BOT_CHECK_FAILED` (fail closed). `TURNSTILE_SECRET_KEY` is required when `NODE_ENV=production`.
- **Workspace names:**
  - Reserved names live in one file: `api/src/lib/reserved-workspace-names.ts`.
  - Sign-up also rejects the sandbox prefix `demo-`.
  - The live check never answers 400 for a malformed name. It answers `available: false` with a reason.
- **New error codes:**

  | Code | Status |
  |---|---|
  | `BOT_CHECK_FAILED` | 403 |
  | `WORKSPACE_TAKEN` | 409 |
  | `WORKSPACE_RESERVED` | 422 |
  | `SIGNUP_PENDING` | 409 |
  | `VERIFICATION_TOKEN_INVALID` | 400 |
  | `USER_LIMIT_REACHED` | 422 |
  | `INVITE_LIMIT_REACHED` | 429 |
  | `SANDBOX_CAPACITY` | 503 |
  | `NOT_A_SANDBOX` | 403 |
  | `WORKSPACE_EXPIRED` | 403 |

  `DEMO_PROTECTED` is removed together with `is_demo_protected` and `DEMO_MODE`.
- **Copy:** product copy says "workspace", never "tenant". Mail subjects are fixed in the tasks below.
- **Commits:**
  - conventional messages;
  - made as the repository owner;
  - no AI or tool attribution and no `Co-Authored-By` lines.
- **OpenAPI:** `api/openapi.json` is regenerated and committed in every task that changes routes or schemas.
- **Out of scope:**
  - Plan 05: the clean-up jobs (unverified after 7 days, inactive after 180 + 30 days, expired sandboxes, pending deletion), account and workspace deletion, the operator console and abuse reports.
  - Plan 08: storage quota checks.
  - Plans 07–08: the leave and helpdesk tables, which add their own template seeders.

## Review Focus

1. **Two sign-ups racing for the same workspace name:** exactly one workspace is created, the other answers 409 `WORKSPACE_TAKEN`, and no half-built organisation remains. *Test:* Task 5.
2. **A verification link clicked twice, or after a crash between activation and sign-in:** the first successful click signs the owner in. A second click answers 400 `VERIFICATION_TOKEN_INVALID`. A workspace that is already active but still holds an unused token can still be verified, so a crash never strands the owner. *Test:* Task 5.
3. **A workspace that hits its mail cap:** further mail stays `pending` with `send_after` at the next UTC midnight and goes out the next day. The API response that queued it is unchanged. *Test:* Task 2.
4. **Two demo requests when one sandbox slot is left:** exactly one sandbox is created and the other answers 503 `SANDBOX_CAPACITY`. *Test:* Task 6.
5. **A sandbox past `expires_at`:** every authenticated request and every refresh answers 403 `WORKSPACE_EXPIRED`, even though no clean-up job exists yet. *Test:* Task 6.

---

### Task 1: Email outbox and dispatcher

**Files:**
- Create:
  - `api/db/migrations/20261206090000_email_outbox.sql`
  - `api/src/modules/mail/outbox.repository.ts`
  - `api/src/platform/email-dispatcher.ts`
  - `api/test/email-outbox.test.ts`
- Modify:
  - `api/src/db/db.ts` (`enqueueWorkspaceListEmail`)
  - `api/src/modules/password-tokens/password-tokens.service.ts`
  - `api/src/modules/workspaces/workspaces.service.ts`
  - `api/src/config/env.ts`
  - `api/src/server.ts`
  - `api/test/helpers/mailer.ts`
  - `api/test/tenancy.db.test.ts`
  - every test that asserted on the mailer directly (password-tokens, admin-users, workspaces)
  - `api/.env.example`

**Interfaces:**
- Produces:
  - **Table `email_outbox`**, with these columns:
    - `id uuid pk`
    - `org_id uuid NULL DEFAULT app_current_org() REFERENCES organizations ON DELETE CASCADE`
    - `kind text CHECK (kind IN ('verify_email','invite','reset','workspace_list'))`
    - `to_address citext`
    - `subject text`
    - `body text NULL`, cleared once the row is sent or failed
    - `status text DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','suppressed'))`
    - `attempts int DEFAULT 0`
    - `send_after timestamptz`, `created_at timestamptz`, `sent_at timestamptz NULL`
    - `last_error text NULL`

    Indexes: `(send_after) WHERE status = 'pending'`; `(org_id, sent_at)`; `(to_address, kind, created_at)`.
  - **Table RLS:** forced, with policy `tenant_enqueue` (`TO staffhub_app FOR INSERT WITH CHECK (org_id = (select app_current_org()))`) and policy `platform_access` (`TO staffhub_platform USING (true) WITH CHECK (true)`).
  - **Table grants:** `INSERT` to `staffhub_app`; `SELECT, INSERT, UPDATE` to `staffhub_platform`.
  - **`app_enqueue_workspace_list(p_to citext, p_subject text, p_body text, p_now timestamptz) RETURNS boolean`:**
    - follows the definer pattern of `app_resolve_workspace`: `SECURITY DEFINER`, `search_path = public, pg_temp`, owner `staffhub_platform` set inside the temporary CREATE grant, EXECUTE only to `staffhub_app`;
    - inserts an `org_id NULL`, `kind 'workspace_list'` row and returns true, unless a `workspace_list` row for `p_to` exists with `created_at > p_now - interval '5 minutes'`, in which case it returns false.
  - `enqueueEmail(q: Queryable, message: { kind: OutboxKind; to: string; subject: string; body: string }, now: Date): Promise<void>`: inserts into the outbox with no `RETURNING`, because the app role cannot read the table. `send_after = created_at = now`.
  - `Db.enqueueWorkspaceListEmail(to, subject, body, now): Promise<boolean>`
  - `createEmailDispatcher(deps: { platform: PlatformDb; mailer: Mailer; clock: Clock; logger: Logger; env: Env }): EmailDispatcher`, where `EmailDispatcher = { runOnce(): Promise<DispatchCounts>; start(): void; stop(): Promise<void> }` and `DispatchCounts = { sent; deferred; suppressed; failed }`.
  - Env: `PLATFORM_DATABASE_URL` (required) and `MAIL_DISPATCH_INTERVAL_MS` (default 5000).
  - Test helper `deliverQueuedMail(): Promise<MailMessage[]>`: runs one dispatcher pass against the test platform pool with a capturing mailer, and returns what was sent.

- [ ] **Step 1: Write the failing tests**

  In `email-outbox.test.ts`:
  - `an invite is queued inside the creating transaction and is not sent until the dispatcher runs`: after `POST /admin/users`, the capturing mailer is empty. `deliverQueuedMail()` then returns one message, and the row is `sent` with `body` null.
  - `a failed request leaves nothing queued`: an admin create that fails inside its transaction (a duplicate email, 409) leaves the outbox count at 0.
  - `find-my-workspace queues one list per address per 5 minutes`: the first call queues a row. A second call 2 minutes later (`FixedClock`) queues nothing, and both answer 202. A call 6 minutes later queues again.
  - `the app role can insert into the outbox but cannot read it` (42501 on `select`).
  - `runOnce is safe to run twice at once`: two parallel `runOnce()` calls send each row exactly once (`FOR UPDATE SKIP LOCKED`).

  In `tenancy.db.test.ts`, add `email_outbox` as the single platform-mail table. It has forced RLS and exactly the policies `{tenant_enqueue, platform_access}`, and it is excluded from the "tables with org_id are tenant tables" equality.

  Change the existing mail assertions to call `deliverQueuedMail()`; the expected text stays the same.

- [ ] **Step 2: Run them and check they fail**

  Run: `npm test -w api -- email-outbox tenancy.db`
  Expected: FAIL, because there is no outbox.

- [ ] **Step 3: Write the migration, then implement**
  - **Callers:** `password-tokens.service` `issue()` and the workspaces find service call `enqueueEmail` or `db.enqueueWorkspaceListEmail` instead of `mailer.send`. The find route stays 202 either way; drop the Plan 03 try/catch around the mailer, because enqueueing has no external call.
  - **Dispatcher:**
    - `runOnce` selects up to 20 due `pending` rows, ordered by `send_after`, `FOR UPDATE SKIP LOCKED`, in one platform transaction. It sends each row through `mailer.send`, then sets `status 'sent'`, `sent_at` and `body = null`.
    - `start()` runs `runOnce` every `MAIL_DISPATCH_INTERVAL_MS`, never overlapping itself, and logs failures. `stop()` waits for an in-flight pass.
  - **`server.ts`** creates the platform pool, starts the dispatcher, and stops it before closing the pools on shutdown.

- [ ] **Step 4: Run the whole suite**

  Run: `npm test -w api`
  Expected: PASS.

- [ ] **Step 5: Lint, typecheck, regenerate OpenAPI if anything changed, and commit**

  ```bash
  npm run lint -w api && npm run typecheck -w api
  git add -A api && git commit -m "feat(api): send mail through a durable outbox and dispatcher"
  ```

---

### Task 2: Mail safeguards: caps, suppression, retries, redaction, cooldowns

**Files:**
- Modify:
  - `api/src/platform/email-dispatcher.ts`
  - `api/src/lib/mailer.ts`
  - `api/src/config/env.ts`
  - `api/src/modules/password-tokens/password-tokens.service.ts`
  - `api/test/email-outbox.test.ts`
  - `api/test/password-tokens.test.ts`
  - `api/.env.example`

**Interfaces:**
- Consumes: Task 1's outbox and dispatcher.
- Produces:
  - Env: `MAIL_DAILY_CAP_PER_WORKSPACE` (200), `MAIL_DAILY_CAP_GLOBAL` (300) and `MAIL_LOG_FULL_TEXT` (default false; refused when `NODE_ENV=production`).
  - Constants exported from `email-dispatcher.ts`: `MAX_SEND_ATTEMPTS = 5` and `RESET_MAIL_COOLDOWN_MS = 5 * 60_000`. The cooldown constant lives in `password-tokens.service.ts`.

- [ ] **Step 1: Write the failing tests** (`FixedClock` throughout)
  - `a workspace over its daily cap keeps further mail pending until the next UTC midnight` (Review Focus 3):
    - Insert 200 `sent` rows for the org today, then queue one more. `runOnce` leaves it `pending` with `send_after` at the next UTC midnight, and counts it as `deferred`.
    - Advance the clock past midnight; `runOnce` sends it.
  - `the global cap defers mail from every workspace, including workspace lists`.
  - `mail for a sandbox or a suspended workspace is suppressed, never sent`: the row is `suppressed`, the body is null, and the mailer is empty.
  - `a send failure retries with backoff and fails after 5 attempts`:
    - With a mailer that throws, the first pass sets `attempts 1` and `send_after = now + 2 minutes`.
    - After 5 attempts the row is `failed`, the body is null, and `last_error` contains no email address.
  - `the console mailer never logs a token unless MAIL_LOG_FULL_TEXT is on`: an org-prefixed token in the text is logged as `[token]`.
  - `forgot-password sends at most one reset mail per account per 5 minutes and always answers 202`.

- [ ] **Step 2: Run them and check they fail**

  Run: `npm test -w api -- email-outbox password-tokens`
  Expected: FAIL.

- [ ] **Step 3: Implement**
  - **Caps:** count `status = 'sent' AND sent_at >= <UTC midnight>` per org and globally, inside the dispatcher transaction.
  - **Suppression:** join `organizations` to decide (`is_sandbox OR status = 'suspended'`).
  - **Backoff:** `2^attempts` minutes.
  - **Redaction:** replace `/\b[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}\b/g` with `[token]`, and run `last_error` through the existing `redactedError`.
  - **Reset cooldown:** `requestReset` skips issuing when the user has a `reset` token created within the cooldown. Admin-initiated resets are not throttled.

- [ ] **Step 4: Run the whole suite, lint, typecheck and commit**

  ```bash
  npm test -w api && npm run lint -w api && npm run typecheck -w api
  git add -A api && git commit -m "feat(api): cap, suppress, retry and redact outbound mail"
  ```

---

### Task 3: Workspace limits, and removal of demo protection

**Files:**
- Create:
  - `api/db/migrations/20261206100000_drop_demo_protection.sql`
  - `api/test/workspace-limits.test.ts`
- Modify:
  - `api/src/modules/users/{admin-users.service.ts, admin-users.repository.ts, admin-users.schemas.ts, admin-users.openapi.ts, users.repository.ts, users.types.ts}`
  - `api/src/modules/auth/auth.service.ts`
  - `api/src/modules/password-tokens/password-tokens.service.ts`
  - `api/src/lib/errors.ts`
  - `api/src/config/env.ts`
  - `api/db/seed/seed.ts`
  - the tests that use `isDemoProtected`
  - `api/openapi.json`

**Interfaces:**
- Produces:
  - `USER_LIMIT_LOCK = 7_020_002`, with `lockUserLimit(q)` in `admin-users.repository.ts`. It uses the same `pg_advisory_xact_lock($1, hashtext(app_current_org()::text))` form as `lockManagerChanges`.
  - `countActiveUsers(q): Promise<number>` and `countInvitesSince(q, since: Date): Promise<number>`.
  - Env: `INVITES_PER_WORKSPACE_PER_DAY` (100). `DEMO_MODE` is removed.

- [ ] **Step 1: Write the failing tests in `workspace-limits.test.ts`**
  - `creating an active user when the workspace has max_users active users answers 422 USER_LIMIT_REACHED`. Set `max_users` to 3 through the platform pool.
  - `reactivating a user at the limit answers 422 USER_LIMIT_REACHED; deactivated users do not count`.
  - `two concurrent creates at max_users - 1 leave exactly max_users active users`: one is fulfilled and one answers 422.
  - `the 101st invite of the UTC day answers 429 INVITE_LIMIT_REACHED and creates no user`. Seed 100 invite tokens dated today. Tomorrow (`FixedClock`) the invite succeeds.
  - `the API no longer exposes isDemoProtected`: the admin user schema has no such field, and `information_schema` has no `is_demo_protected` column.

- [ ] **Step 2: Run them and check they fail**

  Run: `npm test -w api -- workspace-limits`
  Expected: FAIL.

- [ ] **Step 3: Implement**
  - **Create and reactivate:** both take `lockUserLimit`, then compare `countActiveUsers` with `organizations.max_users`, read through `findOrganization` in the same transaction.
  - **Invite cap:** the create path counts invite tokens since the UTC midnight of `clock.now()` before inserting.
  - **Migration:** drops `users.is_demo_protected`. Remove every `isDemoProtected` and `DEMO_PROTECTED` path, and delete the tests that covered them.

- [ ] **Step 4: Run the whole suite, lint, typecheck, regenerate OpenAPI and commit**

  ```bash
  npm test -w api && npm run lint -w api && npm run typecheck -w api && npm run openapi:export -w api
  git add -A api && git commit -m "feat(api): enforce user and invitation limits and drop demo protection"
  ```

---

### Task 4: Platform router, bot check, reserved names, templates and name availability

**Files:**
- Create:
  - `api/src/lib/bot-check.ts`
  - `api/src/middleware/require-bot-check.ts`
  - `api/src/lib/reserved-workspace-names.ts`
  - `api/src/lib/templates.ts`
  - `api/src/platform/platform.routes.ts`
  - `api/src/platform/signup/availability.ts`
  - `api/src/platform/platform.openapi.ts`
  - `api/test/helpers/bot-check.ts`
  - `api/test/bot-check.test.ts`
  - `api/test/signup-availability.test.ts`
- Modify:
  - `api/src/app.ts` (`AppDeps.platformRouter: Router`, mounted at `/api/v1` before the not-found handler)
  - `api/src/server.ts`
  - `api/test/helpers/app.ts`
  - `api/src/config/env.ts`
  - `api/src/openapi/document.ts`
  - `api/openapi.json`
  - `api/test/rbac.test.ts` (public paths)

**Interfaces:**
- Produces:
  - `BotCheck { verify(token: string, remoteIp: string | undefined): Promise<boolean> }`.
  - `createTurnstileBotCheck({ secret, fetchImpl = fetch, timeoutMs = 5000, logger })`:
    - POSTs form fields `secret`, `response` and `remoteip` to `https://challenges.cloudflare.com/turnstile/v0/siteverify`;
    - returns `json.success === true`;
    - returns false and logs a warning on a network error or timeout.
  - `createAllowAllBotCheck(logger)`: warns once. `server.ts` uses it only when `TURNSTILE_SECRET_KEY` is unset outside production.
  - `requireBotCheck(botCheck): RequestHandler`: reads `req.body.turnstileToken` (a string of 1–2048 characters). Anything else, or a failed check, answers 403 `BOT_CHECK_FAILED`.
  - `RESERVED_WORKSPACE_NAMES: ReadonlySet<string>`, containing at least `www app api admin demo try help support status docs blog mail static assets staffhub signup login`, and `isReservedWorkspaceName(slug)`. That function also returns true for any slug starting with `demo-`.
  - `TEMPLATES: Record<OrgTemplate, { departments: string[]; leaveTypes: { name: string; defaultDays: number }[]; helpdeskCategories: string[] }>`:
    - values exactly as spec §8;
    - default days: Annual 20, Sick 10, Casual 5, Study 5, Unpaid 0;
    - `departmentSlug(name)` lowercases and hyphenates the name.
    - Only `departments` is seeded in this plan. Plans 07 and 08 add seeders for the other two lists.
  - `createPlatformRouter(deps: { env; db: Db; platform: PlatformDb; clock; logger; botCheck: BotCheck }): Router`.
  - `GET /api/v1/signup/workspace-availability?workspace=<x>` (public, behind the per-IP login limiter) answers 200 `{ workspace, available, reason: 'invalid' | 'reserved' | 'taken' | null }`, with schema id `WorkspaceAvailability`. A workspace that exists in any status counts as taken.
  - Env: `TURNSTILE_SECRET_KEY` (optional; required in production).

- [ ] **Step 1: Write the failing tests**
  - `bot-check.test.ts`, with an injected `fetchImpl`:
    - `success true passes`;
    - `success false fails`;
    - `a network error or timeout fails closed`;
    - `it sends the secret, the token and the remote IP`;
    - `requireBotCheck answers 403 BOT_CHECK_FAILED for a missing, non-string or failed token`.
  - `signup-availability.test.ts`:
    - `a free name is available`;
    - `test-org is taken, and so is TEST-ORG`;
    - `a pending_verification workspace's name is taken`;
    - `admin and demo-abc are reserved`;
    - `'a b', 'ab', 'x'.repeat(33), 'café' are invalid with 200, never 400 or 500`.
  - `src/app.ts still imports nothing from platform`: the existing lint-boundaries test already covers this; extend its fixture if the new wiring needs it.

- [ ] **Step 2: Run them and check they fail**

  Run: `npm test -w api -- bot-check signup-availability`
  Expected: FAIL.

- [ ] **Step 3: Implement**
  - Mount the platform router from `AppDeps`.
  - `server.ts` builds it with the real platform pool and bot check.
  - The test helper builds it with `getPlatformTestDb()` and a `fakeBotCheck` that passes for the token `'pass'` and fails for anything else.
  - Register the OpenAPI paths and regenerate `openapi.json`.

- [ ] **Step 4: Run the whole suite, lint, typecheck and commit**

  ```bash
  npm test -w api && npm run lint -w api && npm run typecheck -w api && npm run openapi:export -w api
  git add -A api && git commit -m "feat(api): add the platform router, bot check, reserved names and templates"
  ```

---

### Task 5: Sign-up, email verification and resend

**Files:**
- Create:
  - `api/db/migrations/20261206110000_verify_email_purpose.sql`
  - `api/src/platform/signup/signup.service.ts`
  - `api/src/platform/signup/signup.schemas.ts`
  - `api/test/signup.test.ts`
- Modify:
  - `api/src/platform/platform.routes.ts`
  - `api/src/platform/platform.openapi.ts`
  - `api/src/platform/organizations.repository.ts`
  - `api/src/modules/auth/auth.service.ts` (`startSession`)
  - `api/src/modules/auth/auth.routes.ts` (export `setRefreshCookie`)
  - `api/src/modules/password-tokens/{password-tokens.repository.ts, password-tokens.service.ts}`
  - `api/src/lib/errors.ts`
  - `api/src/config/env.ts`
  - `api/openapi.json`
  - `api/test/rbac.test.ts`

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces:
  - **Token purpose:** `password_tokens.purpose` gains `'verify_email'`, valid for 24 hours. Password inspect/complete treat a `verify_email` token as `PASSWORD_TOKEN_INVALID`.
  - **`AuthService.startSession(q: Queryable, orgId: string, user: UserRow, userAgent?: string): Promise<AuthResult>`:** starts a new refresh family. It is the same path login uses after the password check.
  - **`setRefreshCookie(res, env, tokens: TokenPair): void`**, exported from `auth.routes.ts`. Login and refresh use it too.
  - **`POST /api/v1/signup`:**
    - Body, schema id `SignupRequest`:
      - `organizationName`: trimmed, 2–100 characters;
      - `workspace`: the `workspaceSlug` schema, not reserved;
      - `template`: from `ORG_TEMPLATES`;
      - `fullName`: the same rule as the admin create-user body;
      - `email`;
      - `password`: 10–128 characters;
      - `turnstileToken`.
    - Middleware order: the IP limiter (`SIGNUP_IP_LIMIT_PER_DAY`, default 3, window 24 h), then `requireBotCheck`, then validation.
    - Answers 202 `{ workspace: slug }`, schema id `SignupAccepted`. No session is issued.
    - Errors:
      - 422 `WORKSPACE_RESERVED`;
      - 409 `WORKSPACE_TAKEN`, also on a unique violation from a race;
      - 409 `SIGNUP_PENDING` when a `pending_verification` workspace already has an owner with this email.
  - **`POST /api/v1/signup/verify`:**
    - Body `{ token }`, schema id `VerifyEmailRequest`.
    - Answers 200 with the login session shape (`sessionResponse`) and the refresh cookie.
    - Answers 400 `VERIFICATION_TOKEN_INVALID` otherwise.
  - **`POST /api/v1/signup/resend`:**
    - Body `{ workspace, email }`, schema id `ResendVerificationRequest`.
    - Uses the login rate limiters and always answers 202.
  - `createSignupService(deps)` in `signup.service.ts`, with `signup(input, context)`, `verify(token, userAgent)` and `resend(workspace, email)`.
  - `insertPendingOrganization(platform, { slug, name, template }): Promise<OrganizationRow>` and `activateOrganization(platform, orgId): Promise<boolean>`, which updates only from `pending_verification`.

- [ ] **Step 1: Write the failing tests in `signup.test.ts`**
  - `sign-up creates a pending workspace, its owner, the template's departments and one queued verification mail`:
    - Template `healthcare` gives the 8 departments of spec §8.
    - The owner has role `owner`.
    - The mail subject is `Confirm your StaffHub workspace`, and its body contains `<APP_WEB_URL>/verify-email?token=<orgId>.` and the workspace name.
  - `the owner cannot sign in before verifying`: login answers 404 `WORKSPACE_NOT_FOUND`.
  - `verifying activates the workspace and signs the owner in`:
    - It answers 200, sets the cookie, and the token's `org` is the new workspace.
    - `GET /organization` works.
    - An audit row `organization.verified` exists.
  - `a second click answers 400 VERIFICATION_TOKEN_INVALID` (Review Focus 2).
  - `a workspace already active with an unused verification token still verifies`: activate through the platform pool first, then verify, which answers 200 (Review Focus 2).
  - `an expired, edited, reset-purpose or unknown token answers 400 VERIFICATION_TOKEN_INVALID`.
  - `a verify_email token is refused by GET /auth/password-tokens/{token}`.
  - `two concurrent sign-ups for the same workspace create exactly one organisation; the other answers 409 WORKSPACE_TAKEN` (Review Focus 1). Count `organizations` with that slug through the platform pool.
  - `a reserved, demo- or taken name is refused`, with 422 or 409 as listed above.
  - `a second sign-up with the same email while one is pending answers 409 SIGNUP_PENDING`.
  - `the fourth sign-up from one IP in a day answers 429 RATE_LIMITED`.
  - `a failed bot check answers 403 BOT_CHECK_FAILED and creates nothing`.
  - `resend queues a new link at most once per 5 minutes, invalidates the old link, and always answers 202`. The answer is 202 for unknown workspaces and emails too, with nothing queued.
  - `if anything after the organisation insert fails, the organisation is removed`: inject a failing step and check that the slug is free again.

- [ ] **Step 2: Run them and check they fail**

  Run: `npm test -w api -- signup`
  Expected: FAIL.

- [ ] **Step 3: Write the migration** (extend the `purpose` CHECK constraint, with a symmetric down section)

- [ ] **Step 4: Implement**
  - **`signup`:**
    1. Check the pending-email rule through the platform pool.
    2. Call `insertPendingOrganization`; map 23505 to `WORKSPACE_TAKEN`.
    3. In `db.forOrg(org.id).withTransaction`: insert the owner (argon2 hash), insert the template departments, issue a `verify_email` token, enqueue the mail, and audit `organization.created`.
    4. On any error after step 2, delete the organisation through the platform pool and rethrow.
  - **`verify`:**
    1. Parse the org-prefixed token, then check it read-only in `forOrg`.
    2. `activateOrganization`.
    3. In `forOrg`: lock the token, re-check it, mark it used, call `startSession` for the owner, call `touchLastActive`, and audit `organization.verified`.

    The order keeps a retry safe after a crash between steps 2 and 3.
  - **`resend`:** resolve the workspace through the platform pool, but only if it is `pending_verification`. Find the owner by email in `forOrg`. Unless a `verify_email` token is younger than 5 minutes, invalidate the open tokens, issue a new one and enqueue the mail.

- [ ] **Step 5: Run the whole suite, lint, typecheck, regenerate OpenAPI and commit**

  ```bash
  npm test -w api && npm run lint -w api && npm run typecheck -w api && npm run openapi:export -w api
  git add -A api && git commit -m "feat(api): let any organisation sign up and verify its workspace"
  ```

---

### Task 6: "Try a demo" sandboxes

**Files:**
- Create:
  - `api/src/platform/demo-data/people.ts` (moved from `api/db/seed/people.ts`)
  - `api/src/platform/demo-data/seed-workspace.ts`
  - `api/src/platform/sandboxes/sandboxes.service.ts`
  - `api/src/modules/sandbox/{sandbox.routes.ts, sandbox.service.ts, sandbox.schemas.ts, sandbox.openapi.ts}`
  - `api/test/sandboxes.test.ts`
- Modify:
  - `api/db/seed/seed.ts`, which becomes a thin CLI over `seed-workspace.ts`
  - `api/test/seed.test.ts`
  - `api/src/platform/platform.routes.ts`
  - `api/src/platform/platform.openapi.ts`
  - `api/src/modules/users/users.repository.ts` (`findActor` adds `orgIsSandbox` and `orgExpiresAt`)
  - `api/src/middleware/auth.ts`
  - `api/src/modules/auth/auth.service.ts` (the refresh check)
  - `api/src/modules/workspaces/resolve-workspace.ts`
  - `api/src/modules/organization/{organization.schemas.ts, organization.service.ts}` (`isSandbox` and `expiresAt` on `Organization`)
  - `api/src/modules/users/me.service.ts` (sandbox upload limit)
  - `api/src/app.ts`
  - `api/src/config/env.ts`
  - `api/openapi.json`
  - `api/test/rbac.test.ts`
  - `api/test/tenancy.sweep.test.ts`

**Interfaces:**
- Produces:
  - `seedWorkspace(q: Queryable, input: { seed: number; demoPasswordHash: string }): Promise<SeedResult>`. It runs the existing department, demo-user, people, link and owner passes inside an org-scoped transaction. The dev seed passes an argon2 hash of `SEED_DEMO_PASSWORD`; sandboxes pass the existing unusable hash `'!seeded'`.
  - The dev seed sets `max_users = 100` on the sample workspaces, because they hold about 62 users.
  - **`POST /api/v1/sandboxes`:**
    - Body `{ turnstileToken }`. Middleware order: the IP limiter (`SANDBOX_IP_LIMIT_PER_HOUR`, default 3), then `requireBotCheck`.
    - Answers 201 with `sessionResponse` plus `workspace: { slug, name, expiresAt }` (schema id `SandboxSession`) and the refresh cookie.
    - Answers 503 `SANDBOX_CAPACITY` once `SANDBOX_MAX_LIVE` (200) sandboxes are live.
  - **Sandbox organisation:**
    - slug `demo-` followed by 8 random characters from `[a-z0-9]`, retried up to 3 times on a collision;
    - name `Demo Workspace`, template `company`, `is_sandbox true`;
    - `expires_at = now + SANDBOX_TTL_HOURS` (24);
    - `max_users 100`, status `active`.
  - **`POST /api/v1/sandbox/persona`** (signed in):
    - Body `{ persona: 'admin' | 'employee' }`, schema id `SandboxPersonaRequest`.
    - Issues a session for `admin@staffhub.test` (the owner) or `employee@staffhub.test` in the same sandbox.
    - Answers 403 `NOT_A_SANDBOX` in a real workspace.
  - **Expired sandboxes:** a sandbox with `expires_at <= clock.now()` makes `requireAuth` and refresh answer 403 `WORKSPACE_EXPIRED`, and makes `resolveActiveWorkspace` answer 404 `WORKSPACE_NOT_FOUND`.
  - **Upload limit:** avatar uploads in a sandbox above `SANDBOX_MAX_UPLOAD_BYTES = 1_048_576` answer 413 `FILE_TOO_LARGE`.

- [ ] **Step 1: Write the failing tests in `sandboxes.test.ts`**
  - `a demo request creates a seeded sandbox and signs the visitor in as its owner`:
    - 201;
    - 8 departments and more than 50 users;
    - `GET /organization` shows `isSandbox: true` and an `expiresAt` 24 hours ahead;
    - the session user's role is `owner`.
  - `sandbox creation finishes in under 3 seconds` (measured around the request).
  - `two sandboxes get different people` (compare the generated name lists).
  - `switching persona to employee and back works, and is refused in a real workspace with 403 NOT_A_SANDBOX`.
  - `two demo requests with one slot left create exactly one sandbox; the other answers 503 SANDBOX_CAPACITY` (Review Focus 4). Set `SANDBOX_MAX_LIVE` low in the test env.
  - `expired sandboxes do not count against the cap`.
  - `after expires_at, requests and refresh answer 403 WORKSPACE_EXPIRED` (Review Focus 5; `FixedClock`).
  - `a sandbox queues no deliverable mail`: an invite inside a sandbox ends `suppressed` after `deliverQueuedMail()`.
  - `a 1.5 MB avatar is refused in a sandbox with 413 FILE_TOO_LARGE and accepted in a real workspace`.
  - `the fourth demo request from one IP within an hour answers 429 RATE_LIMITED`.
  - `if seeding fails, the sandbox organisation is removed`.

  The existing `seed.test.ts` keeps passing unchanged in meaning.

- [ ] **Step 2: Run them and check they fail**

  Run: `npm test -w api -- sandboxes seed`
  Expected: FAIL.

- [ ] **Step 3: Implement**
  - Move the generator and the passes into `src/platform/demo-data/`.
  - **Sandbox creation:**
    1. In a platform transaction, take `pg_advisory_xact_lock(7020100)`, count live sandboxes (`is_sandbox AND expires_at > now`), refuse at the cap, and insert the organisation.
    2. In `db.forOrg(id).withTransaction`, call `seedWorkspace` with a random seed and `startSession` for the owner.
    3. On a failure in step 2, delete the organisation through the platform pool.
  - The persona route lives in `src/modules/sandbox/` (request code, org-scoped) and is mounted in `app.ts`.
  - Add the persona route to the sweep's `SKIP` set, with the reason "self-scoped, takes no ids".

- [ ] **Step 4: Run the whole suite, lint, typecheck, regenerate OpenAPI and commit**

  ```bash
  npm test -w api && npm run lint -w api && npm run typecheck -w api && npm run openapi:export -w api
  git add -A api && git commit -m "feat(api): add 24-hour demo sandboxes"
  ```

---

### Task 7: Isolation coverage, Plan 03 carry-forward and docs

**Files:**
- Modify:
  - `api/test/tenancy.sweep.test.ts`
  - `api/test/tenancy.db.test.ts`
  - `api/test/organization.test.ts`
  - `api/src/modules/directory/{directory.service.ts, directory.repository.ts}`
  - `README.md`
  - `api/.env.example`
  - `.github/workflows/ci.yml` (only if new env vars are needed)
  - `docs/superpowers/plans/2026-12-02-staffhub-roadmap.md`

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Write the tests**
  - **The sweep:**
    - Every new public route is in `PUBLIC_PATHS`.
    - For every GET list route without path parameters (`/admin/users`, `/directory`, `/departments`), A's own owner appears in the response, so an empty list can't pass vacuously.
  - **Owner coverage** (from the Plan 03 review):
    - `deactivating the last admin is allowed when an owner remains active`;
    - `the owner can change their own email through PATCH /admin/users/{ownId}`.
  - **The outbox in the sweep:** a sweep run leaves organisation B's outbox rows unchanged. They are included in the snapshot, because `email_outbox` has `org_id`.

- [ ] **Step 2: Run the tests**

  Run: `npm test -w api -- tenancy organization`
  Expected: PASS. Any failure is a real bug: fix the code under test, never the test.

- [ ] **Step 3: Simplify the directory profile**

  `directory.getProfile` drops its optional `q` parameter, because its only caller passes none.

- [ ] **Step 4: Update the docs**
  - `.env.example` lists the new variables and their defaults, and notes that a dev without `TURNSTILE_SECRET_KEY` gets an allow-all bot check, with a warning.
  - The README's local setup section mentions the mail dispatcher and how to read queued mail locally: the console mailer logs it, with tokens redacted unless `MAIL_LOG_FULL_TEXT=true`.
  - Add one sentence to the roadmap status note saying Plan 04 is built.

- [ ] **Step 5: Run the full CI set locally**

  ```bash
  npm run format:check && npm run lint -w api && npm run typecheck -w api && npm test -w api && npm run openapi:export -w api && git diff --exit-code api/openapi.json && npm run build -w api
  ```
  Expected: everything passes, with no diff.

- [ ] **Step 6: Commit**

  ```bash
  git add -A && git commit -m "test(api): extend isolation coverage to sign-up, sandboxes and the outbox"
  ```

---

## Exit criteria

- CI is green.
- A new workspace can be created, verified by its link and signed in to, with no help from the operator.
- A demo sandbox opens in under 3 seconds, sends no mail, and stops working after 24 hours.
- No mail is sent inside a request. Every message goes through `email_outbox`, under the daily caps.
- `is_demo_protected` and `DEMO_MODE` no longer exist.
- The platform role holds no new tenant-table privileges.
