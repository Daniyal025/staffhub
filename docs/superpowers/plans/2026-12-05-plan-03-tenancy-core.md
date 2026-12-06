# Plan 03: Tenancy Core Implementation Plan

**Goal:** Every piece of data belongs to an organisation, and Postgres row-level security guarantees that one organisation can never read or change another's. Sign-in becomes workspace-aware, and every organisation has exactly one owner.

**Architecture:** An `organizations` table, plus an `org_id` column on every tenant table, with composite foreign keys and row-level security policies keyed on the transaction setting `app.org_id`. The API connects as the non-superuser role `staffhub_app`. Request code reaches the database only through `db.forOrg(orgId)`, which sets the organisation at the start of every transaction. Unauthenticated entry points learn the organisation from the workspace name or from an org-prefixed token. Platform code (tests and seed now, sign-up from Plan 04) uses a separate `staffhub_platform` role.

**Tech Stack:** Node 22, TypeScript strict (CommonJS), Express 5, pg, dbmate, zod 4 with zod-to-openapi, Jest 30 with Supertest against a real Postgres.

**Specs:**
- `docs/superpowers/specs/2026-12-05-multi-organisation-design.md` (§5 and §6.2 govern this plan);
- `docs/superpowers/specs/2026-12-02-staffhub-design.md` (base spec).

Read both before starting.

## Global Constraints

- Postgres 15 or later. Composite foreign keys use `ON DELETE SET NULL (column)`.
- Database roles:
  - `staffhub_app` (the API) and `staffhub_platform` (the platform module, seed and tests). Neither is a superuser, and neither has `BYPASSRLS`, `CREATEDB` or `CREATEROLE`.
  - Migrations run as the owner role, from `MIGRATION_DATABASE_URL`.
- The organisation setting is `app.org_id`, set with `select set_config('app.org_id', $1, true)` as the first statement of every org-scoped transaction. It is read only through the SQL function `app_current_org()`.
- Every tenant table has:
  - `org_id uuid NOT NULL DEFAULT app_current_org() REFERENCES organizations (id) ON DELETE CASCADE`;
  - `UNIQUE (org_id, id)`;
  - `ENABLE` and `FORCE ROW LEVEL SECURITY`;
  - the policies `tenant_isolation` (`TO staffhub_app`) and `platform_access` (`TO staffhub_platform`).
- Every reference between tenant tables is a composite foreign key that includes `org_id`.
- Workspace name (`organizations.slug`): 3–32 characters, `^[a-z0-9]+(-[a-z0-9]+)*$`, case-insensitive (`citext`), never changes after creation.
- Org-scoped opaque tokens (refresh, password) have the form `<orgId>.<secret>`:
  - `orgId` is a lowercase uuid;
  - `secret` is 32 random bytes in base64url (43 characters);
  - the stored hash is `sha256Hex` of the whole string.
- Access-token claims are `{ sub, org, role, dept }`. Roles are `owner`, `admin` and `employee`, and admin routes accept `owner` and `admin`.
- Stored file keys are prefixed `orgs/<orgId>/`.
- Errors follow the existing style: RFC 9457 with stable codes. A schema or parameter failure is `400 VALIDATION_FAILED`; a semantic failure is `422`. New codes:
  - `WORKSPACE_NOT_FOUND` (404);
  - `WORKSPACE_SUSPENDED` (403);
  - `OWNER_PROTECTED` (403);
  - `TRANSFER_TARGET_INVALID` (422).
- Layering stays route → service → repository, with hand-written parameterised SQL only. Repositories keep taking `Queryable`.
- Commits:
  - conventional commit messages;
  - made as the repository owner;
  - no AI or tool attribution and no `Co-Authored-By` lines.
- `api/openapi.json` is regenerated (`npm run openapi:export -w api`) and committed in any task that changes routes or schemas. CI fails on drift.
- Out of scope (Plans 04–05): sign-up, templates, sandboxes, limits, deletion, clean-up jobs and the operator console. `is_demo_protected` stays as it is until Plan 04 replaces it.

## Review Focus

1. **A pooled connection must not keep the previous organisation.** After an org-scoped transaction ends, the next statement on that connection sees `app_current_org()` as null. *Test:* Task 1.
2. **A token from organisation A, edited to claim organisation B,** must be rejected with the same error as any invalid token, never answered with B's data. *Test:* Task 2.
3. **The same email in two organisations:** signing in to workspace A gives A's account only, and a password reset in A never touches B's account. *Test:* Task 4.
4. **Malformed workspace names** (uppercase, padding spaces, over 32 characters, Unicode, a `../`-style path) must return 400 or match case-insensitively, never 500. *Test:* Task 6.
5. **Two ownership transfers at once**, to different admins, must leave exactly one owner. *Test:* Task 5.

---

## File map

| Path | Responsibility |
|---|---|
| `api/scripts/db-roles.ts` | Creates or updates `staffhub_app` and `staffhub_platform`. Idempotent |
| `api/db/migrations/20261205090000_organizations.sql` | `organizations`, `app_current_org()`, `app_resolve_workspace()`, role grants on existing tables |
| `api/db/migrations/20261205100000_tenancy.sql` | `org_id`, composite keys, per-organisation uniques, row-level security on every tenant table |
| `api/db/migrations/20261205110000_owner_role.sql` | `ALTER TYPE user_role ADD VALUE 'owner'` |
| `api/db/migrations/20261205110100_one_owner.sql` | At most one owner per organisation |
| `api/db/migrations/20261205120000_workspace_lookup.sql` | `app_workspaces_for_email()`, plus the `last_active_at` grant |
| `api/src/db/db.ts` | `Db` with `forOrg`, `resolveWorkspace` and `workspacesForEmail`; `OrgDb` |
| `api/src/platform/platform-db.ts` | `createPlatformDb`: an unscoped pool for platform code only |
| `api/src/platform/organizations.repository.ts` | `insertOrganization` and `deleteOrganization` |
| `api/src/lib/tokens.ts` | `generateOrgToken`, `parseOrgToken`, and the `org` claim |
| `api/src/modules/workspaces/*` | `GET /workspaces/{slug}` and `POST /workspaces/find` |
| `api/src/modules/organization/*` | `GET /organization` and `POST /admin/organization/transfer-ownership` |
| `api/test/helpers/db.ts` | App, owner and platform test pools; `truncateAll()`; the `TEST_ORG` fixture; `createOrg()` |
| `api/test/tenancy.db.test.ts` | Database-level isolation proofs |
| `api/test/tenancy.sweep.test.ts` | API-level cross-organisation sweep |

---

### Task 1: Database roles, organisations table and the scoped `Db`

The app moves from the superuser connection to `staffhub_app`. The `organizations` table and `forOrg` arrive, but tenant tables don't change yet.

**Files:**
- Create:
  - `api/scripts/db-roles.ts`
  - `api/db/migrations/20261205090000_organizations.sql`
  - `api/src/platform/platform-db.ts`
  - `api/src/platform/organizations.repository.ts`
- Modify:
  - `api/src/db/db.ts`
  - `api/package.json`
  - `api/.env.example`
  - `api/test/global-setup.js`
  - `api/test/helpers/db.ts`
  - `api/test/helpers/env.ts`
  - `.github/workflows/ci.yml`
  - the local, git-ignored `api/.env` (generate the role passwords; never commit it)
- Test: `api/test/db.test.ts`, `api/test/organizations.repository.test.ts`

**Interfaces:**
- Produces:
  - `interface OrgDb extends Queryable { readonly orgId: string; withTransaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> }`
  - `Db.forOrg(orgId: string): OrgDb`. It throws `Error('forOrg requires a uuid')` for a non-uuid.
  - `OrgDb.query` runs the single statement in its own org-scoped transaction.
  - `Db.query` and `Db.withTransaction` stay for now, marked `@deprecated` (Task 3 removes them).
  - `interface PlatformDb extends Queryable { withTransaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>; close(): Promise<void> }`
  - `createPlatformDb(url: string): PlatformDb`, in `src/platform/platform-db.ts`.
  - `type OrgStatus = 'pending_verification' | 'active' | 'suspended' | 'pending_deletion'` and `type OrgTemplate = 'company' | 'healthcare' | 'education' | 'other'`, in `api/src/lib/organization-types.ts`. Both platform code and modules import them from there; modules may never import from `platform/`.
  - `interface OrganizationRow { id; slug; name; template: OrgTemplate; status: OrgStatus; isSandbox: boolean; expiresAt: Date | null; maxUsers: number; storageQuotaBytes: number; logoKey: string | null; lastActiveAt: Date | null; deletionRequestedAt: Date | null; createdAt: Date; updatedAt: Date }`
  - `insertOrganization(q: Queryable, input: { id?: string; slug: string; name: string; template?: OrgTemplate; status?: OrgStatus }): Promise<OrganizationRow>`. Defaults: `template` `'company'`, `status` `'active'`.
  - `deleteOrganization(q: Queryable, id: string): Promise<boolean>`
  - Test helpers:
    - `TEST_ORG_ID = '00000000-0000-4000-8000-000000000001'`, with slug `test-org` and name `Test Organisation`;
    - `getTestDb(): Db`, connected as `staffhub_app`;
    - `getOwnerTestDb(): PlatformDb`, the migration role, for truncation and raw assertions;
    - `getPlatformTestDb(): PlatformDb`;
    - `truncateAll(): Promise<void>` (no argument). It truncates every table except `schema_migrations` through the owner pool, then re-inserts the `TEST_ORG` row;
    - `createOrg(input: { slug: string; name?: string; status?: OrgStatus }): Promise<OrganizationRow>`, through the platform pool.

- [ ] **Step 1: Write `api/scripts/db-roles.ts`**
  - Usage: `tsx scripts/db-roles.ts` reads `MIGRATION_DATABASE_URL`, `DATABASE_URL` and `PLATFORM_DATABASE_URL`. With `--test`, it reads the `TEST_`-prefixed three instead.
  - For the app and platform URLs:
    - the URL's username must be exactly `staffhub_app` or `staffhub_platform` respectively, otherwise throw;
    - the password must be present.
  - It connects with the migration URL and, for each role:
    - runs `CREATE ROLE <name> LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT PASSWORD <literal>` when the role is missing, otherwise `ALTER ROLE … PASSWORD <literal>`;
    - runs `GRANT CONNECT ON DATABASE <db> TO <name>` and `GRANT USAGE ON SCHEMA public TO <name>`.
  - DDL cannot take bind parameters, so build every literal and identifier with the client's `escapeLiteral` and `escapeIdentifier`.
  - Add scripts to `api/package.json`:
    - `db:roles`: `tsx scripts/db-roles.ts`
    - `db:roles:test`: `tsx scripts/db-roles.ts --test`
    - change `db:migrate` and `db:rollback` to `--env MIGRATION_DATABASE_URL`
    - change `db:migrate:test` to `--env TEST_MIGRATION_DATABASE_URL`
  - `test/global-setup.js` runs `db:roles:test` and then the migrations.
  - Document all six URLs in `.env.example`.

- [ ] **Step 2: Write the migration `20261205090000_organizations.sql`**
  - `organizations`, with the columns, types and checks listed in design §5.1:
    - `slug citext UNIQUE` with the slug check and a length check of 3–32;
    - `status` and `template` as `text` with `CHECK … IN (…)`;
    - `max_users int NOT NULL DEFAULT 50`;
    - `storage_quota_bytes bigint NOT NULL DEFAULT 524288000`;
    - `is_sandbox boolean NOT NULL DEFAULT false`;
    - `expires_at` and `last_active_at`, both `timestamptz` and nullable;
    - `created_at` and `updated_at`, with the `set_updated_at` trigger.
  - `app_current_org()`:
    ```sql
    CREATE FUNCTION app_current_org() RETURNS uuid LANGUAGE sql STABLE
      AS $$ SELECT nullif(current_setting('app.org_id', true), '')::uuid $$;
    ```
    The `nullif` matters: once the setting has been used in a session, an unset value reads as `''`, not null.
  - `app_resolve_workspace(p_slug citext) RETURNS TABLE (id uuid, slug citext, name text, status text)`:
    - `LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp`;
    - the body returns the matching row of any status;
    - `ALTER FUNCTION … OWNER TO staffhub_platform`;
    - `REVOKE ALL … FROM PUBLIC`;
    - `GRANT EXECUTE … TO staffhub_app`.
  - Grants:
    - `staffhub_app`: `SELECT, INSERT, UPDATE, DELETE` on every existing table, and `SELECT` on `organizations`;
    - `staffhub_platform`: `SELECT, INSERT, UPDATE, DELETE` on `organizations` and `SELECT` on every existing table;
    - neither role gets `schema_migrations`.

- [ ] **Step 3: Write the failing tests**

  In `test/db.test.ts`, replace the `db.query` and `db.withTransaction` cases with:

  ```ts
  it('forOrg sets app.org_id inside its transaction', async () => {
    const org = getTestDb().forOrg(TEST_ORG_ID);
    const id = await org.withTransaction(async (tx) =>
      (await tx.query<{ id: string }>('select app_current_org() as id')).rows[0]!.id);
    expect(id).toBe(TEST_ORG_ID);
  });
  it('forOrg(...).query runs scoped too', async () => {
    const { rows } = await getTestDb().forOrg(TEST_ORG_ID).query<{ id: string }>('select app_current_org() as id');
    expect(rows[0]!.id).toBe(TEST_ORG_ID);
  });
  it('a pooled connection forgets the organisation after the transaction', async () => {
    const pool = new pg.Pool({ connectionString: testEnv.DATABASE_URL, max: 1 });
    const db = createDb(testEnv.DATABASE_URL, { pool });
    try {
      await db.forOrg(TEST_ORG_ID).withTransaction((tx) => tx.query('select 1'));
      const { rows } = await pool.query<{ id: string | null }>('select app_current_org() as id');
      expect(rows[0]!.id).toBeNull();
    } finally {
      await db.close();
    }
  });
  it('forOrg rejects a non-uuid', () => {
    expect(() => getTestDb().forOrg('not-a-uuid')).toThrow('forOrg requires a uuid');
  });
  it('the app connection is not a superuser and cannot bypass row security', async () => {
    const { rows } = await getTestDb().forOrg(TEST_ORG_ID).query<{ s: boolean; b: boolean }>(
      `select rolsuper as s, rolbypassrls as b from pg_roles where rolname = current_user`);
    expect(rows[0]).toEqual({ s: false, b: false });
  });
  it('rolls back the whole org transaction when the callback throws', /* the existing rollback case, via forOrg */);
  ```

  - Add `DbOptions.pool?: pg.Pool` (when given, `createDb` uses it instead of building its own), so the pooled-connection test can use a pool of one and query it directly.
  - Keep the existing ROLLBACK-failure and `_test` name-guard cases, moved onto `forOrg` and the owner pool.
  - In `test/organizations.repository.test.ts`:
    - `inserts an active company organisation by default`;
    - `rejects slugs that break the format or length` (expect `23514` for `'AB'`, `'a--b'`, `'x'.repeat(33)`);
    - `slug is unique case-insensitively` (`23505`);
    - `the app role can read organizations but not insert them` (insert through `getTestDb().forOrg(...)` → `42501`).

- [ ] **Step 4: Run them and check they fail**

  Run: `npm test -w api -- db.test organizations.repository`
  Expected: FAIL. `forOrg` and `insertOrganization` don't exist yet.

- [ ] **Step 5: Implement**
  - `forOrg(orgId)`:
    - validate the id with `z.uuid()`;
    - `withTransaction` follows the existing pattern, with `select set_config('app.org_id', $1, true)` as the first statement after `BEGIN`.
  - `createPlatformDb`: the current `createDb` body under a new name, with no `forOrg`.
  - Update the test helpers as listed under Interfaces. Every existing test file changes `truncateAll(db)` to `truncateAll()`, and any raw SQL in an assertion uses `getOwnerTestDb()`.
  - Factories:
    - `createUser(db: Db, overrides: CreateUserOptions & { orgId?: string })` inserts through `db.forOrg(overrides.orgId ?? TEST_ORG_ID)`;
    - `bearerFor` is unchanged until Task 2.
  - CI:
    - env `TEST_MIGRATION_DATABASE_URL` is `postgres://staffhub:staffhub@localhost:5432/staffhub_test?sslmode=disable`;
    - `TEST_DATABASE_URL` and `DATABASE_URL` use `staffhub_app:ci-app-password@…`;
    - `TEST_PLATFORM_DATABASE_URL` uses `staffhub_platform:ci-platform-password@…`;
    - a new "Create database roles" step (`npm run db:roles:test -w api`) runs before "Migrate test database".
  - Local:
    - add the new URLs to `api/.env`, with freshly generated role passwords, against the private cluster on port 5433;
    - run `npm run db:roles -w api`, then `npm run db:migrate -w api`.

- [ ] **Step 6: Run the whole suite**

  Run: `npm test -w api`
  Expected: PASS. All earlier tests now run as `staffhub_app` (no row-level security exists yet).

- [ ] **Step 7: Lint, typecheck and commit**

  ```bash
  npm run lint -w api && npm run typecheck -w api
  git add -A api .github && git commit -m "feat(api): add organisations, database roles and org-scoped transactions"
  ```

---

### Task 2: Workspace-aware sign-in and org-prefixed tokens

The auth and password-token modules move onto `forOrg`. Every token now names its organisation.

**Files:**
- Modify:
  - `api/src/lib/tokens.ts`
  - `api/src/types/express.d.ts`
  - `api/src/middleware/auth.ts`
  - `api/src/middleware/rate-limit.ts`
  - `api/src/db/db.ts`
  - the auth module: `auth.service.ts`, `auth.routes.ts`, `auth.schemas.ts`, `auth.openapi.ts`
  - the password-tokens module: `password-tokens.service.ts`, `password-tokens.routes.ts`, `password-tokens.schemas.ts`, `password-tokens.openapi.ts`
  - `api/test/helpers/auth.ts`
  - `api/openapi.json`
- Create:
  - `api/src/modules/workspaces/workspaces.schemas.ts`
  - `api/src/modules/workspaces/resolve-workspace.ts`
  - `api/src/lib/organization-types.ts` (moved here if Task 1 put it elsewhere)
- Test:
  - `api/test/tokens.test.ts`
  - `api/test/auth.routes.test.ts`
  - `api/test/auth.service.test.ts`
  - `api/test/auth.concurrency.test.ts`
  - `api/test/auth.middleware.test.ts`
  - `api/test/password-tokens.test.ts`

**Interfaces:**
- Consumes: `Db.forOrg` and `TEST_ORG_ID` (Task 1).
- Produces:
  - `type Role = 'employee' | 'admin' | 'owner'`. The `owner` value is only accepted by the database from Task 5; the type accepts it now.
  - `AccessClaims = { sub: string; org: string; role: Role; dept: string | null }`. `org` must be a uuid, or the token is `TOKEN_INVALID`.
  - `generateOrgToken(orgId: string): string`
  - `parseOrgToken(token: string): { orgId: string } | null`. It returns null unless the token matches `^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{43})$`.
  - `interface WorkspaceRef { orgId: string; slug: string; name: string; status: OrgStatus }`
  - `Db.resolveWorkspace(slug: string): Promise<WorkspaceRef | null>`, which calls `app_resolve_workspace`.
  - `workspaceSlug` (zod): `z.string().trim().toLowerCase().min(3).max(32).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)`, in `workspaces.schemas.ts`.
  - `req.auth: { orgId: string; userId: string; role: Role; departmentId: string | null }`
  - `AuthService` changes:
    - `login({ workspace, email, password, userAgent })`;
    - `logoutAll(orgId, userId)`;
    - `getUser(orgId, userId)`;
    - `changePassword(orgId, userId, currentPassword, newPassword, userAgent?)`;
    - `refresh(token, ua)` and `logout(token)` keep their shape.
  - `PasswordTokenService.requestReset(workspace: string, email: string)`. `inspect` and `complete` keep their shape.
  - `bearerFor(user: Pick<UserRow,'id'|'role'|'departmentId'> & { orgId?: string }, now?, env?)`, whose org defaults to `TEST_ORG_ID`.
  - `resolveActiveWorkspace(db: Db, slug: string): Promise<WorkspaceRef>`, in `api/src/modules/workspaces/resolve-workspace.ts`. Login uses it, and Task 6's lookup route reuses it. Its errors:
    - `404 WORKSPACE_NOT_FOUND` when the workspace is missing or its status is `pending_verification` or `pending_deletion`;
    - `403 WORKSPACE_SUSPENDED` when it is `suspended`.

- [ ] **Step 1: Write the failing tests**
  - `tokens.test.ts`:
    - `generateOrgToken embeds the org and parses back`;
    - `parseOrgToken rejects a missing dot, a non-uuid prefix, an uppercase uuid, a short secret and trailing characters` (each returns `null`);
    - `verifyAccessToken rejects a correctly signed token whose org is not a uuid` (expect code `TOKEN_INVALID`).
  - `auth.routes.test.ts` (the login body is now `{ workspace: 'test-org', email, password }`):
    - `login with an unknown workspace answers 404 WORKSPACE_NOT_FOUND`;
    - `login with a suspended workspace answers 403 WORKSPACE_SUSPENDED` (`createOrg({ slug: 'paused-org', status: 'suspended' })`);
    - `login with workspace 'TEST-ORG' succeeds` (case-insensitive);
    - `login with workspace 'ab' answers 400 VALIDATION_FAILED`;
    - `the access token carries the org claim` (decode, then `expect(claims.org).toBe(TEST_ORG_ID)`);
    - `the refresh token starts with the org id` (`/^00000000-0000-4000-8000-000000000001\.[A-Za-z0-9_-]{43}$/`);
    - `a refresh token whose org prefix is changed is REFRESH_INVALID and does not revoke the real family`. Swap the prefix to another org's id, keeping the secret. Expect 401 `REFRESH_INVALID`, then refresh with the real token and expect 200;
    - `a legacy token without an org prefix is REFRESH_INVALID`.
  - `password-tokens.test.ts`:
    - `forgot-password needs a workspace` (400 without it);
    - `the emailed link token starts with the org id`;
    - `a password token with an edited org prefix is PASSWORD_TOKEN_INVALID`.
  - `auth.middleware.test.ts`: `requireAuth puts orgId on req.auth`.
  - Update every other login and `bearerFor` call to the new shapes.

- [ ] **Step 2: Run them and check they fail**

  Run: `npm test -w api -- tokens auth password-tokens`
  Expected: FAIL. The new fields, functions and codes don't exist yet.

- [ ] **Step 3: Implement**
  - Login:
    1. Resolve the workspace (status `active` only, errors as above).
    2. Run everything after that inside `db.forOrg(ref.orgId)`, including the dummy-hash path for an unknown email.
    3. Issue `{ sub, org: ref.orgId, role, dept }`.
  - Refresh and logout:
    - `parseOrgToken`; on null, refresh throws `REFRESH_INVALID` and logout simply returns;
    - then run the existing rotation inside `db.forOrg(orgId).withTransaction`;
    - the refresh body's `refreshToken` max length stays 200.
  - `issueSession` and the password-token `issue`: `generateOrgToken(orgId)`, where `orgId` comes from the scoped transaction's `OrgDb.orgId`. Pass it in explicitly; don't re-read it from SQL.
  - `requireAuth`: verify the token, then `findUserById(db.forOrg(claims.org), claims.sub)`, then set `req.auth.orgId = claims.org`.
  - Change the `requireAuth` dependency type from `Queryable` to `Db`.
  - Password tokens:
    - `inspect` and `complete` parse the org from the token and run inside `forOrg`;
    - `requestReset(workspace, email)` resolves the workspace exactly like login does. An unknown or non-active workspace is **silent** (it returns as normal, with 202 from the route), so the endpoint never reveals workspaces.
  - Login and forgot-password rate-limit keys become `email:<workspace>:<email>`. Read the workspace with the same lenient parsing as the email.
  - Request schemas: add `workspace: workspaceSlug` to `LoginRequest` and `ForgotPasswordRequest`.
  - Regenerate `openapi.json`.

- [ ] **Step 4: Run the whole suite**

  Run: `npm test -w api`
  Expected: PASS.

- [ ] **Step 5: Lint, typecheck and commit**

  ```bash
  npm run lint -w api && npm run typecheck -w api
  git add -A api && git commit -m "feat(api): make sign-in workspace-aware and scope tokens to an organisation"
  ```

---

### Task 3: Every module runs through `forOrg`

**Files:**
- Modify:
  - `api/src/db/db.ts` (remove the deprecated `query` and `withTransaction`)
  - `api/eslint.config.*`
  - `api/src/app.ts`
  - `api/src/modules/departments/*`
  - `api/src/modules/directory/*`
  - `api/src/modules/users/*`
  - `api/src/modules/users/admin-users.repository.ts` (the advisory lock)
  - `api/src/modules/users/me.service.ts` (avatar keys)
  - every test file that calls these services directly
- Test:
  - `api/test/departments.test.ts`
  - `api/test/directory.test.ts`
  - `api/test/admin-users.test.ts`
  - `api/test/admin-users-lifecycle.test.ts`
  - `api/test/me.test.ts`
  - `api/test/lint-boundaries.test.ts` (new)

**Interfaces:**
- Consumes: `req.auth.orgId` and `Db.forOrg` (Tasks 1–2).
- Produces:
  - `Db` = `{ forOrg; resolveWorkspace; ping; close }`. There is no unscoped `query` or `withTransaction` on it any more.
  - `Actor` (departments, also used by admin users) = `{ orgId: string; id: string; ip: string | null }`
  - `Self` (me) = `{ orgId: string; id: string; ip: string | null }`
  - Signatures that gain `orgId` as their first parameter:
    - `DepartmentService.list(orgId)`
    - `DepartmentService.getPage(orgId, slug)`
    - `DirectoryService.search(orgId, filter, page)`
    - `DirectoryService.getProfile(orgId, id, q?)`
    - `AdminUserService.list(orgId, filters, page)`
    - `AdminUserService.exportCsv(orgId, …)`
  - Methods that take `Actor` or `Self` read `actor.orgId` / `self.orgId`. Each service does `const odb = db.forOrg(orgId)` and uses `odb` where it used `db`.
  - `lockManagerChanges(q)` becomes `select pg_advisory_xact_lock($1, hashtext(app_current_org()::text))`, with `$1 = MANAGER_CHANGE_LOCK`, so manager edits in different organisations never wait on each other.
  - Avatar keys become `orgs/<orgId>/` followed by the existing key.

- [ ] **Step 1: Write the failing tests**
  - `me.test.ts`: `a new avatar is stored under orgs/<orgId>/`. Read `avatar_key` through the owner pool and `expect(key.startsWith(\`orgs/${TEST_ORG_ID}/\`)).toBe(true)`.
  - `admin-users.test.ts`: `manager-change locks are per organisation`.
    - Open a transaction in org A that calls `lockManagerChanges` and holds it.
    - From org B, call `lockManagerChanges` with `set lock_timeout = '500ms'`. It succeeds.
    - From org A, call it again. It fails with `55P03`.
  - `lint-boundaries.test.ts`: run ESLint programmatically on two fixture strings, expecting one error each:
    - `src/modules/x.ts` importing `../platform/platform-db`;
    - `src/modules/x.ts` importing `pg`.

- [ ] **Step 2: Run them and check they fail**

  Run: `npm test -w api -- me admin-users lint-boundaries`
  Expected: FAIL.

- [ ] **Step 3: Implement**
  - Thread `orgId` exactly as the Interfaces block lists. The routes' `actorOf` and `selfOf` add `orgId: authOf(req).orgId`.
  - Delete the deprecated `Db` methods and let the compiler find every remaining call. Tests that ran raw SQL use `getOwnerTestDb()`.
  - ESLint `no-restricted-imports` rules:
    - `pg` is allowed only in `src/db/**`, `src/platform/**`, `scripts/**`, `db/seed/**` and `test/**`;
    - `**/platform/**` is not allowed from `src/modules/**`, `src/middleware/**` or `src/app.ts`.

- [ ] **Step 4: Run the whole suite**

  Run: `npm test -w api`
  Expected: PASS.

- [ ] **Step 5: Lint, typecheck and commit**

  ```bash
  npm run lint -w api && npm run typecheck -w api
  git add -A api && git commit -m "refactor(api): run every module through org-scoped transactions"
  ```

---

### Task 4: Row-level security on every tenant table

**Files:**
- Create:
  - `api/db/migrations/20261205100000_tenancy.sql`
  - `api/test/tenancy.db.test.ts`
- Modify:
  - `api/src/modules/users/users.repository.ts` (`orgId` on `UserRow`)
  - `api/src/modules/users/users.types.ts`
  - `api/test/helpers/auth.ts` (`bearerFor` uses `user.orgId`)
  - `api/test/migration-people.test.ts`
  - `api/test/users.repository.test.ts`

**Interfaces:**
- Consumes: `app_current_org()`, both roles, `createOrg` and `getOwnerTestDb` (Task 1).
- Produces:
  - `UserRow.orgId: string`;
  - tenant tables: `users`, `departments`, `department_links`, `refresh_tokens`, `password_tokens` and `audit_log`.

- [ ] **Step 1: Write the failing tests in `tenancy.db.test.ts`**

  Seed organisations A and B through the platform pool. Then, for each, insert one row per tenant table through `getTestDb().forOrg(id)`: a department, a link, a user, a refresh token, a password token and an audit row.

  ```ts
  const TENANT_TABLES = ['users','departments','department_links','refresh_tokens','password_tokens','audit_log'];

  it('every table except organizations and schema_migrations is a tenant table with forced RLS and both policies', async () => {
    // from pg_class/pg_namespace/pg_attribute/pg_policy as owner:
    // tables in public = TENANT_TABLES ∪ {organizations, schema_migrations}
    // each TENANT_TABLE: has org_id, relrowsecurity && relforcerowsecurity, policies {tenant_isolation, platform_access}
    // organizations: relrowsecurity && relforcerowsecurity, policies {org_self, platform_access}
  });
  it('with no organisation set the app role sees zero rows in every tenant table and only no organisations');
  it('with organisation A set the app role sees exactly A\'s rows and only A in organizations');
  it('inserting a row tagged with organisation B inside A\'s transaction fails with 42501');
  it('updating a row to move it to organisation B fails with 42501');
  it('a reference to another organisation\'s row fails the composite foreign key with 23503');
  it('deleting a manager nulls manager_id but keeps org_id'); // ON DELETE SET NULL (manager_id)
  it('the same email may exist once per organisation, and twice in one fails with 23505');
  it('deleting an organisation through the platform role removes its rows from every tenant table and leaves B intact');
  ```

  Use a raw `pg.Client` connected as `staffhub_app` for the "no organisation set" case, because `Db` deliberately offers no unscoped query.

  Then add the end-to-end check (Review Focus 3) in `auth.routes.test.ts`, `the same email in two workspaces signs in to each separately`:
  - create `alice@x.test` in `test-org` with password P1, and in `other-org` with password P2;
  - log in to `other-org` with P1: 401 `INVALID_CREDENTIALS`;
  - log in to `other-org` with P2: 200, and the token's org is `other-org`'s id;
  - forgot-password on `test-org` emails a link whose token prefix is `TEST_ORG_ID`, and completing it leaves `other-org`'s password hash unchanged.

- [ ] **Step 2: Run them and check they fail**

  Run: `npm test -w api -- tenancy.db auth.routes`
  Expected: FAIL. There is no `org_id` and no policy yet.

- [ ] **Step 3: Write the migration `20261205100000_tenancy.sql`**
  1. `TRUNCATE` every tenant table `CASCADE`. Nothing is deployed, and the dev seed rebuilds the data (Task 7). Say so in a SQL comment.
  2. On every tenant table:
     - add `org_id`, following Global Constraints;
     - add `UNIQUE (org_id, id)`;
     - add `CREATE INDEX … (org_id)` where no index already leads with `org_id`.
  3. Per-organisation uniques. Drop `users_email_key`, `departments_name_key` and `departments_slug_key`, and add `UNIQUE (org_id, email)`, `UNIQUE (org_id, name)` and `UNIQUE (org_id, slug)`. `token_hash` stays globally unique.
  4. Replace each single-column foreign key with a composite one:

     | Column | References | On delete |
     |---|---|---|
     | `users.department_id` | `departments (org_id, id)` | `SET NULL (department_id)` |
     | `users.manager_id` | `users (org_id, id)` | `SET NULL (manager_id)` |
     | `departments.head_user_id` | `users (org_id, id)` | `SET NULL (head_user_id)` |
     | `department_links.department_id` | `departments (org_id, id)` | `CASCADE` |
     | `refresh_tokens.user_id` | `users (org_id, id)` | `CASCADE` |
     | `refresh_tokens.replaced_by` | `refresh_tokens (org_id, id)` | `SET NULL (replaced_by)` |
     | `password_tokens.user_id` | `users (org_id, id)` | `CASCADE` |
     | `audit_log.actor_id` | `users (org_id, id)` | `SET NULL (actor_id)` |

  5. Row-level security:
     - on each tenant table: `ENABLE` and `FORCE ROW LEVEL SECURITY`;
     - `CREATE POLICY tenant_isolation ON t TO staffhub_app USING (org_id = (select app_current_org())) WITH CHECK (org_id = (select app_current_org()))`. The `(select …)` wrapper makes Postgres evaluate it once per query;
     - `CREATE POLICY platform_access ON t TO staffhub_platform USING (true) WITH CHECK (true)`.
  6. On `organizations`:
     - `ENABLE` and `FORCE ROW LEVEL SECURITY`;
     - `org_self` (`TO staffhub_app`, `FOR SELECT`, `USING (id = (select app_current_org()))`);
     - `platform_access`, as above.

     `app_resolve_workspace` keeps working, because its owner is `staffhub_platform`.
  7. The `migrate:down` section reverses steps 6 back to 2. It is for local use only.

- [ ] **Step 4: Implement the code changes**
  - `mapUserRow` reads `org_id`. Every `select` in `users.repository.ts` that builds a `UserRow` includes `org_id`.
  - `bearerFor` uses `user.orgId`.
  - `migration-people.test.ts` and `users.repository.test.ts` insert through `forOrg`.

- [ ] **Step 5: Run the whole suite**

  Run: `npm test -w api`
  Expected: PASS, with every earlier test unchanged in meaning.

- [ ] **Step 6: Lint, typecheck and commit**

  ```bash
  npm run lint -w api && npm run typecheck -w api
  git add -A api && git commit -m "feat(api): enforce organisation isolation with row-level security"
  ```

---

### Task 5: Owner role and ownership transfer

**Files:**
- Create:
  - `api/db/migrations/20261205110000_owner_role.sql`
  - `api/db/migrations/20261205110100_one_owner.sql`
  - `api/src/modules/organization/organization.routes.ts`
  - `api/src/modules/organization/organization.service.ts`
  - `api/src/modules/organization/organization.repository.ts`
  - `api/src/modules/organization/organization.schemas.ts`
  - `api/src/modules/organization/organization.openapi.ts`
  - `api/test/organization.test.ts`
- Modify:
  - `api/src/middleware/auth.ts`
  - the admin route files (use `requireAdmin`)
  - `api/src/modules/users/admin-users.service.ts`
  - `api/src/modules/users/admin-users.repository.ts`
  - `api/src/modules/users/admin-users.schemas.ts`
  - `api/src/app.ts`
  - `api/src/openapi/document.ts`
  - `api/openapi.json`
  - `api/test/rbac.test.ts`

**Interfaces:**
- Consumes: `Actor` (Task 3) and the tenant tables (Task 4).
- Produces:
  - `requireAdmin(): RequestHandler`, which allows `owner` and `admin`. It replaces `requireRole('admin')` everywhere, and `requireRole` stays for `owner`-only routes.
  - `GET /api/v1/organization` (any signed-in user) returns `{ id, slug, name, template }`, with schema id `Organization`.
  - `POST /api/v1/admin/organization/transfer-ownership`:
    - body `{ userId: uuid }`, schema id `TransferOwnershipRequest`;
    - `requireAdmin` then `requireRole('owner')`;
    - success returns 204.
  - `OrganizationService.get(orgId): Promise<Organization>`
  - `OrganizationService.transferOwnership(actor: Actor, userId: string): Promise<void>`
  - `lockUsersInOrder(q, ids: string[])`, in `admin-users.repository.ts`: `select 1 from users where id = any($1) order by id for no key update`.

- [ ] **Step 1: Write the migrations**
  - `…110000`: `ALTER TYPE user_role ADD VALUE 'owner'`, on its own. A new enum value can't be used in the transaction that adds it.
  - `…110100`: `CREATE UNIQUE INDEX users_one_owner_idx ON users (org_id) WHERE role = 'owner'`.

- [ ] **Step 2: Write the failing tests in `organization.test.ts`**
  - `GET /organization returns the caller's organisation and never another's`.
  - `the owner can transfer ownership to an active admin`. The result: the old owner is `admin`, the target is `owner`, and an audit row `organization.ownership_transferred` has `changes = { before: { ownerId: old }, after: { ownerId: new } }`.
  - `an admin who is not the owner gets 403 FORBIDDEN`.
  - `transfer to an employee, an inactive admin, or yourself answers 422 TRANSFER_TARGET_INVALID`.
  - `transfer to a user in another organisation answers 404 NOT_FOUND`.
  - `two concurrent transfers to different admins leave exactly one owner`. Fire both with `Promise.allSettled`. Exactly one is fulfilled, and `select count(*) from users where role = 'owner' and org_id = …` returns 1.
  - `the owner cannot be deactivated, demoted, or sent an admin password reset: 403 OWNER_PROTECTED`.
  - `role 'owner' is rejected by create and update user bodies: 400 VALIDATION_FAILED`.
  - `the owner passes every admin route` (`rbac.test.ts`): sweep every `/api/v1/admin/` route with an owner token and expect no 403.

- [ ] **Step 3: Run them and check they fail**

  Run: `npm test -w api -- organization rbac`
  Expected: FAIL.

- [ ] **Step 4: Implement**
  - Transfer runs in one org-scoped transaction:
    1. `lockUsersInOrder(tx, [actor.id, userId])`.
    2. Re-read both users. The caller must still be the owner, otherwise `FORBIDDEN`. Validate the target.
    3. Demote the owner to `admin`, then promote the target. This order respects the unique index.
    4. Write the audit row.
  - Admin-users guards: the owner checks run after the existing locks and before any write.
  - The last-admin count includes owners. The admin role enums in the request schemas stay `employee | admin`.
  - Mount the routes and regenerate `openapi.json`.

- [ ] **Step 5: Run the whole suite**

  Run: `npm test -w api`
  Expected: PASS.

- [ ] **Step 6: Lint, typecheck and commit**

  ```bash
  npm run lint -w api && npm run typecheck -w api
  git add -A api && git commit -m "feat(api): add the organisation owner role and ownership transfer"
  ```

---

### Task 6: Workspace lookup, "find my workspace" and status checks

**Files:**
- Create:
  - `api/db/migrations/20261205120000_workspace_lookup.sql`
  - `api/src/modules/workspaces/workspaces.routes.ts`
  - `api/src/modules/workspaces/workspaces.service.ts`
  - `api/src/modules/workspaces/workspaces.openapi.ts`
  - `api/test/workspaces.test.ts`
- Modify:
  - `api/src/db/db.ts`
  - `api/src/middleware/auth.ts`
  - `api/src/modules/auth/auth.service.ts`
  - `api/src/modules/users/users.repository.ts`
  - `api/src/app.ts`
  - `api/src/openapi/document.ts`
  - `api/openapi.json`
  - `api/test/rbac.test.ts` (add the two public paths)

**Interfaces:**
- Consumes: `resolveWorkspace` and `workspaceSlug` (Task 2).
- Produces:
  - `Db.workspacesForEmail(email: string): Promise<{ slug: string; name: string }[]>`
  - `GET /api/v1/workspaces/{slug}` (public) returns 200 `{ slug, name }`, schema id `Workspace`. It uses `resolveActiveWorkspace`, so its errors are:
    - 404 `WORKSPACE_NOT_FOUND` when the workspace is missing, `pending_verification` or `pending_deletion`;
    - 403 `WORKSPACE_SUSPENDED` when it's suspended;
    - 400 for a malformed slug.
  - `POST /api/v1/workspaces/find` (public): body `{ email }`, schema id `FindWorkspacesRequest`. It always answers 202 `{}`.
  - `findActor(q, userId): Promise<(UserRow & { orgStatus: OrgStatus }) | null>`, in `users.repository.ts`. It joins `organizations` on `app_current_org()`.

- [ ] **Step 1: Write the migration**
  - `app_workspaces_for_email(p_email citext) RETURNS TABLE (slug citext, name text)`:
    - written like `app_resolve_workspace`: `SECURITY DEFINER`, the same `search_path`, owned by `staffhub_platform`, execute granted only to `staffhub_app`;
    - it returns active organisations that have an active user with that email, ordered by name.
  - `GRANT UPDATE (last_active_at) ON organizations TO staffhub_app`.
  - Add a policy `org_self_touch` (`TO staffhub_app`, `FOR UPDATE`) with `USING` and `WITH CHECK` both `id = (select app_current_org())`.

- [ ] **Step 2: Write the failing tests in `workspaces.test.ts`**
  - `GET /workspaces/test-org returns its name`.
  - `GET /workspaces/TEST-ORG matches case-insensitively`.
  - `GET /workspaces/{slug} answers 400 for 'ab', 'a b', 'x'.repeat(33), 'café', '..%2Fadmin'`.
  - `GET /workspaces/paused-org answers 403 WORKSPACE_SUSPENDED; a pending_verification workspace answers 404`.
  - `find emails one message listing every active workspace where the address has an active account`. Seed the same email in `test-org` (active), `other-org` (active, user inactive) and `paused-org` (suspended). Exactly one mail arrives, and its text contains `Test Organisation` and `http://localhost:5173/w/test-org`, but not `other-org` or `paused-org`.
  - `find answers 202 and sends nothing for an unknown address`.
  - `a signed-in user of a workspace suspended mid-session gets 403 WORKSPACE_SUSPENDED on the next request and on refresh`.
  - `login and refresh set last_active_at, at most once an hour`. Use `FixedClock`: log in, advance 30 minutes, refresh (unchanged), advance 31 more minutes, refresh (updated).

- [ ] **Step 3: Run them and check they fail**

  Run: `npm test -w api -- workspaces`
  Expected: FAIL.

- [ ] **Step 4: Implement**
  - `requireAuth` uses `findActor`, and rejects a status other than `active` with 403 `WORKSPACE_SUSPENDED` for `suspended`, or 401 `ACCOUNT_DISABLED` otherwise.
  - Refresh does the same check inside its transaction.
  - Login and refresh, after success, run `update organizations set last_active_at = $1 where id = app_current_org() and (last_active_at is null or last_active_at < $1 - interval '1 hour')`, with the clock's now.
  - The find mail:
    - subject `Your StaffHub workspaces`;
    - one line per workspace, `<name>: <APP_WEB_URL>/w/<slug>`;
    - send nothing when the list is empty;
    - awaited for now (Plan 04 moves mail off the request path).
  - Both public routes use `createLoginRateLimiters`. Regenerate `openapi.json`.

- [ ] **Step 5: Run the whole suite**

  Run: `npm test -w api`
  Expected: PASS.

- [ ] **Step 6: Lint, typecheck and commit**

  ```bash
  npm run lint -w api && npm run typecheck -w api
  git add -A api && git commit -m "feat(api): add workspace lookup, find-my-workspace and workspace status checks"
  ```

---

### Task 7: Cross-organisation sweep, two-organisation seed and docs

**Files:**
- Create: `api/test/tenancy.sweep.test.ts`
- Modify:
  - `api/db/seed/seed.ts`
  - `api/test/seed.test.ts`
  - `api/.env.example`
  - `README.md` (its local setup section, if it lists env vars or commands)
  - `docs/superpowers/plans/2026-12-02-staffhub-roadmap.md` (mark Plan 03 done in its status note)

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `seedOrganization(platform: PlatformDb, db: Db, input: { slug: string; name: string; seed: number; demoPassword: string }): Promise<SeedResult>`, exported from `seed.ts`.
  - The seeded workspaces:
    - `sample-hospital` ("Sample Hospital"), seed `20261202`;
    - `sample-college` ("Sample College"), seed `20261205`.

    Both have the demo accounts `admin@staffhub.test` (the **owner**) and `employee@staffhub.test`, with the same password.

- [ ] **Step 1: Write the failing sweep in `tenancy.sweep.test.ts`**
  - Setup:
    - Organisation A (`test-org`) has an owner, the caller.
    - Organisation B (`bravo-org`, name `Bravo Org`) has one of each: department, department link, admin, employee (a manager with a report) and a password token.
    - Every B email ends `@bravo.test`, and every B name contains `Bravo`.
    - Collect `bIds` (all B uuids), plus B's department slug.
  - Routes come from the OpenAPI document, like `rbac.test.ts`. Every call is made as A's owner. Public routes (the `PUBLIC_PATHS` set) are excluded from the first three rules below.
  - **No leaks, ever:** on every call, the response status is never 5xx, and the raw response text never contains `@bravo.test`, `Bravo`, or any value in `bIds`.
  - **Routes with path parameters:**
    - for each candidate B value (each B id, and B's department slug `bravo-ops`), substitute it into every placeholder and call;
    - the status must be 404, or 400 when the value doesn't fit the parameter's format (a slug in a uuid parameter);
    - every such route must produce at least one 404, which proves the call reached the lookup;
    - mutating routes send `VALID_BODIES['<METHOD> <template>']`, a map of minimal valid bodies kept in the test file.
  - **Mutating routes without path parameters** (create user, create department, transfer ownership, …):
    - send `VALID_BODIES`, filling every id-typed field (`departmentId`, `managerId`, `headUserId`, `userId`) with a B id of the right kind;
    - expect 404 or 422, never 2xx;
    - list the self-scoped routes that take no ids (`/auth/logout-all`, `/auth/change-password`) in an explicit `SKIP` set, with a one-line reason each.
  - **Guard test:** fails when a documented mutating route has neither a `VALID_BODIES` entry nor a `SKIP` entry, so future plans must extend the sweep.
  - **GET routes without path parameters** (lists, search, CSV export, `GET /organization`, `GET /auth/me`): expect 2xx; the no-leak rule above applies.
  - **Side effects:** snapshot B's rows through the owner pool before and after the sweep (`to_jsonb` per table, ordered by id). The snapshots must be equal.
  - **Public lookups:** `GET /workspaces/bravo-org` returns only `{ slug, name }`.

- [ ] **Step 2: Run it**

  Run: `npm test -w api -- tenancy.sweep`
  Expected: PASS if Tasks 1–6 are right. **Any failure is a real isolation bug:** fix the code under test, never the sweep.

- [ ] **Step 3: Rewrite the seed for two organisations**
  - Use `createPlatformDb(PLATFORM_DATABASE_URL)` to upsert each organisation by slug (`insert … on conflict (slug) do nothing`, then select).
  - Then run the existing department, people and link passes through `db.forOrg(org.id).withTransaction`.
  - The demo admin becomes the `owner` (`update users set role = 'owner' where email = $1`, only when no owner exists yet).
  - Keep the seed idempotent.
  - `seed.test.ts` checks:
    - `seeding twice creates nothing new`;
    - `both organisations get eight departments and the same demo emails`;
    - `each organisation has exactly one owner`;
    - `people differ between the two organisations` (compare the generated name lists).

- [ ] **Step 4: Run the seed against the dev database**

  Run: `npm run db:seed -w api`

  Then sign in to each workspace:
  ```bash
  curl -s -X POST localhost:4000/api/v1/auth/login -H 'content-type: application/json' -d '{"workspace":"sample-hospital","email":"admin@staffhub.test","password":"<SEED_DEMO_PASSWORD>"}'
  ```
  Expected: the dev server (`npm run dev -w api`) returns 200, and the decoded `org` is `sample-hospital`'s id. The same works for `sample-college`, with a different `org`.

- [ ] **Step 5: Update the docs**
  - `.env.example` lists the six database URLs and the order `db:roles` → `db:migrate` → `db:seed`.
  - The README's local setup section shows the same order.
  - Add one sentence to the roadmap status note: Plan 03 (tenancy core) is done.

- [ ] **Step 6: Run the full CI set locally**

  ```bash
  npm run format:check && npm run lint -w api && npm run typecheck -w api && npm test -w api && npm run openapi:export -w api && git diff --exit-code api/openapi.json && npm run build -w api
  ```
  Expected: everything passes, with no diff.

- [ ] **Step 7: Commit**

  ```bash
  git add -A && git commit -m "test(api): prove cross-organisation isolation and seed two workspaces"
  ```

---

## Exit criteria

- CI is green.
- `tenancy.db.test.ts` and `tenancy.sweep.test.ts` pass.
- The API runs as `staffhub_app`, which is neither a superuser nor `BYPASSRLS`.
- Both seeded workspaces sign in separately, with the same demo email.
