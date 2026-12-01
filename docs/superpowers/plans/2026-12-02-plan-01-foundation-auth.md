# Plan 01: Foundation and Authentication Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A monorepo with a tested Express/TypeScript API that connects to PostgreSQL through SQL migrations and provides secure login, refresh-token rotation, logout, `me`, change-password and role checks, documented in OpenAPI and gated by CI.

**Architecture:** `createApp(deps)` builds the Express app from injected `env`, `db`, `clock` and `logger`, so tests run the real app against a real test database. Feature modules follow route → service → repository. Repositories run hand-written parameterised SQL through a `Queryable`, so the same function works inside or outside a transaction.

**Tech Stack:** Node 22, TypeScript 5 (strict, CommonJS output), Express 5, pg, dbmate, zod 4, @asteasolutions/zod-to-openapi, swagger-ui-express, jsonwebtoken, @node-rs/argon2, cookie-parser, helmet, cors, express-rate-limit, pino/pino-http, Jest + @swc/jest + Supertest, ESLint (typescript-eslint), Prettier, tsx (dev runner).

**Spec:** `docs/superpowers/specs/2026-12-02-staffhub-design.md` (§5, §6, §8, §9.2, §9.4). Roadmap: `docs/superpowers/plans/2026-12-02-staffhub-roadmap.md`.

## Global Constraints

- Node `>=22`. Root `.nvmrc` = `22`.
- TypeScript `strict: true`, `noUncheckedIndexedAccess: true`. No `any` (ESLint `strictTypeChecked`).
- Every SQL statement is parameterised (`$1, $2…`). No string-built SQL with user input. No ORM.
- All routes are under `/api/v1`, except `GET /health`, `GET /openapi.json` and `GET /docs`.
- Errors are `application/problem+json`: `{ type: "about:blank", title, status, code, detail?, errors?, requestId }`.
- Access token: HS256, TTL `ACCESS_TOKEN_TTL_SECONDS` (default `900`), claims `sub`, `role`, `dept`.
- Refresh token: 32 random bytes as base64url, stored as a SHA-256 hex hash, TTL `REFRESH_TOKEN_TTL_DAYS` (default `7`), rotated on every use, race window `30` s.
- Cookie `staffhub_rt`: `httpOnly`, `sameSite: 'lax'`, `secure: env.COOKIE_SECURE`, `path: '/api/v1/auth'`.
- Mobile clients send `X-Client-Type: mobile` and get `refreshToken` in the JSON body. Every other client gets it only as the cookie.
- Passwords: 10–128 characters, hashed with argon2id.
- "Now" comes from an injected `Clock`. Never call `Date.now()` / `new Date()` in services or token code.
- Commits: Conventional Commits, authored as the repo owner, with no AI/tool attribution lines.
- Migration files are dated honestly with the current date (`YYYYMMDDHHMMSS_name.sql`).

## Review Focus

1. **Email typed with different case or spaces** (`"  Admin@StaffHub.test "`) must log in to the same account. Pinned in Task 6 (service) and Task 8 (validation trims).
2. **Two browser tabs refreshing at once** must not log the user out everywhere. The losing tab gets `REFRESH_RACE`, and the family survives. Pinned in Task 6.
3. **A deactivated user holding a still-valid access token** gets `401 ACCOUNT_DISABLED` on the next request, not data. Pinned in Task 7.
4. **A tampered, `alg:none`, wrong-secret or expired JWT** gets `401` problem+json, never `500`. Pinned in Task 4 (primitives) and Task 7 (HTTP).
5. **Malformed JSON or an oversized body** returns problem+json `400`/`413`, never Express's HTML error page. Pinned in Task 3.

---

## Prerequisite (manual, done by the user once)

The local PostgreSQL 18 service is already running. In `psql -U postgres`, run the following, choosing your own password for the `staffhub` role:

```sql
CREATE ROLE staffhub LOGIN PASSWORD '<choose-a-local-password>' CREATEDB;
CREATE DATABASE staffhub_dev OWNER staffhub;
CREATE DATABASE staffhub_test OWNER staffhub;
```

Then copy `api/.env.example` to `api/.env` (Task 2 creates it) and fill in `DATABASE_URL` and `TEST_DATABASE_URL` with that password. `.env` is git-ignored.

---

### Task 1: Monorepo root and tooling

**Files:**
- Create: `package.json`, `.nvmrc`, `.editorconfig`, `.prettierrc.json`, `.prettierignore`, `README.md` (stub: one-paragraph description + "Work in progress")
- Existing: `.gitignore` (already written)

**Interfaces:**
- Produces: root scripts `npm run lint`, `npm run typecheck`, `npm test`, which run across workspaces with `--workspaces --if-present`. Workspaces: `["api", "web"]` (`web` does not exist yet, and npm tolerates that).

- [ ] **Step 1: Write `package.json`.** `"private": true`, `"name": "staffhub"`, `"engines": { "node": ">=22" }`, workspaces as above, `prettier` as a root devDependency, plus script `"format": "prettier --write ."` and `"format:check": "prettier --check ."`.
- [ ] **Step 2: Write `.prettierrc.json`** with `{ "singleQuote": true, "semi": true, "printWidth": 100, "trailingComma": "all" }`. `.prettierignore` lists `mobile/`, `**/dist`, `**/coverage`, `api/openapi.json`.
- [ ] **Step 3: Install and verify.** Run `npm install`, then `npm run format:check`. Expected: exit 0.
- [ ] **Step 4: Commit.**
```bash
git add package.json package-lock.json .nvmrc .editorconfig .prettierrc.json .prettierignore README.md .gitignore docs/
git commit -m "chore: initialise monorepo with design spec and plans"
git push -u origin main
```

### Task 2: API skeleton with config, logger, health and graceful shutdown

**Files:**
- Create: `api/package.json`, `api/tsconfig.json`, `api/tsconfig.build.json`, `api/eslint.config.mjs`, `api/jest.config.ts`, `api/.env.example`
- Create: `api/src/config/env.ts`, `api/src/lib/logger.ts`, `api/src/lib/clock.ts`, `api/src/app.ts`, `api/src/server.ts`
- Test: `api/test/config.test.ts`, `api/test/health.test.ts`, `api/test/clock.test.ts`, `api/test/helpers/app.ts`

**Interfaces:**
- Produces:
  - `loadEnv(source: NodeJS.ProcessEnv): Env`. It throws `Error` whose message lists every invalid key. `Env` fields: `NODE_ENV: 'development'|'test'|'production'`, `PORT: number` (4000), `DATABASE_URL: string`, `JWT_ACCESS_SECRET: string` (min 32), `ACCESS_TOKEN_TTL_SECONDS: number` (900), `REFRESH_TOKEN_TTL_DAYS: number` (7), `CORS_ORIGINS: string[]` (comma-split, default `[]`), `COOKIE_SECURE: boolean` (default `NODE_ENV === 'production'`), `LOGIN_RATE_LIMIT_PER_MINUTE: number` (10), `LOG_LEVEL: string` ('info'), `DEMO_MODE: boolean` (false).
  - `interface Clock { now(): Date }`, `const systemClock: Clock`, `class FixedClock implements Clock { constructor(iso: string); now(): Date; advance(ms: number): void }`.
  - `createLogger(env: Env): pino.Logger`, which redacts `req.headers.authorization`, `req.headers.cookie`, `*.password`, `*.refreshToken`.
  - `interface AppDeps { env: Env; db: Db; clock: Clock; logger: Logger }` and `createApp(deps: AppDeps): express.Express`. (`Db` comes from Task 3. In this task, type it as `{ ping(): Promise<void> }` and widen it in Task 3.)
  - `GET /health` → `200 { status: 'ok', db: 'up' }`, or `503 { status: 'degraded', db: 'down' }` when `db.ping()` rejects.
  - Test helper `buildTestApp(overrides?: Partial<AppDeps>): { app, deps }`.
- npm scripts in `api`: `dev` (`tsx watch src/server.ts`), `build` (`tsc -p tsconfig.build.json`), `start` (`node dist/server.js`), `lint`, `typecheck` (`tsc --noEmit`), `test` (`jest --runInBand`).

- [ ] **Step 1: Write the failing tests.**
```ts
// test/config.test.ts
it('parses a valid environment with defaults', () => {
  const env = loadEnv({ DATABASE_URL: 'postgres://u:p@localhost/db', JWT_ACCESS_SECRET: 'x'.repeat(32) });
  expect(env.PORT).toBe(4000);
  expect(env.ACCESS_TOKEN_TTL_SECONDS).toBe(900);
  expect(env.CORS_ORIGINS).toEqual([]);
});
it('splits CORS_ORIGINS on commas and trims', () => {
  expect(loadEnv({ ...valid, CORS_ORIGINS: 'http://a.test, http://b.test' }).CORS_ORIGINS)
    .toEqual(['http://a.test', 'http://b.test']);
});
it('names every invalid key in one error', () => {
  expect(() => loadEnv({ JWT_ACCESS_SECRET: 'short' })).toThrow(/DATABASE_URL[\s\S]*JWT_ACCESS_SECRET/);
});

// test/clock.test.ts
it('FixedClock advances deterministically', () => {
  const c = new FixedClock('2026-12-02T09:00:00.000Z');
  c.advance(30_000);
  expect(c.now().toISOString()).toBe('2026-12-02T09:00:30.000Z');
});

// test/health.test.ts
it('reports ok when the database answers', async () => {
  const { app } = buildTestApp({ db: { ping: async () => {} } as never });
  await request(app).get('/health').expect(200, { status: 'ok', db: 'up' });
});
it('reports degraded when the database is down', async () => {
  const { app } = buildTestApp({ db: { ping: async () => { throw new Error('x'); } } as never });
  await request(app).get('/health').expect(503, { status: 'degraded', db: 'down' });
});
```
- [ ] **Step 2: Run them to make sure they fail.** Run `npm test -w api`. Expected: FAIL, cannot find module `../src/config/env`.
- [ ] **Step 3: Implement.** Use a zod object schema with `z.coerce` for numbers and a string→boolean preprocess for `COOKIE_SECURE`/`DEMO_MODE`. `createApp` applies, in order: `helmet()`, `cors({ origin: env.CORS_ORIGINS, credentials: true })`, `express.json({ limit: '100kb' })`, `cookieParser()`, `pino-http`, then routes. `server.ts` calls `loadEnv(process.env)` (with `dotenv/config` in dev), listens, and on `SIGTERM`/`SIGINT` closes the server and `db.close()`. `jest.config.ts` uses `@swc/jest`, `testMatch: ['<rootDir>/test/**/*.test.ts']`, and `setupFiles: ['dotenv/config']`.
- [ ] **Step 4: Run tests, lint and typecheck.** Run `npm test -w api && npm run lint -w api && npm run typecheck -w api`. Expected: all pass.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): add express skeleton with validated config, logger and health check"`

### Task 3: Database: pool, transactions, first migration, error model

**Files:**
- Create: `api/src/db/db.ts`, `api/db/migrations/20261202090000_core_identity.sql`, `api/test/global-setup.ts`, `api/test/helpers/db.ts`
- Create: `api/src/lib/errors.ts`, `api/src/middleware/request-id.ts`, `api/src/middleware/validate.ts`, `api/src/middleware/error-handler.ts`
- Modify: `api/src/app.ts` (wire middleware, the 404 handler and the error handler), `api/jest.config.ts` (`globalSetup`)
- Test: `api/test/db.test.ts`, `api/test/errors.test.ts`

**Interfaces:**
- Produces:
  - `type Queryable = { query<R extends QueryResultRow>(text: string, params?: unknown[]): Promise<QueryResult<R>> }`
  - `interface Db extends Queryable { ping(): Promise<void>; withTransaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>; close(): Promise<void> }` and `createDb(url: string): Db`. `withTransaction` runs BEGIN/COMMIT, and ROLLBACK plus rethrow on error, always releasing the client.
  - `getTestDb(): Db` (singleton on `TEST_DATABASE_URL`), `truncateAll(db: Db): Promise<void>`. It truncates every table in `public` except `schema_migrations`, with `RESTART IDENTITY CASCADE`.
  - `type ErrorCode = 'VALIDATION_FAILED' | 'NOT_FOUND' | 'MALFORMED_JSON' | 'PAYLOAD_TOO_LARGE' | 'INTERNAL' | 'INVALID_CREDENTIALS' | 'TOKEN_INVALID' | 'TOKEN_EXPIRED' | 'UNAUTHENTICATED' | 'FORBIDDEN' | 'ACCOUNT_DISABLED' | 'REFRESH_INVALID' | 'REFRESH_EXPIRED' | 'REFRESH_REUSED' | 'REFRESH_RACE' | 'RATE_LIMITED' | 'PASSWORD_INCORRECT' | 'DEMO_PROTECTED'`. Later plans extend this union.
  - `class AppError extends Error { constructor(status: number, code: ErrorCode, detail?: string, errors?: FieldError[]) }` and `type FieldError = { path: string; message: string }`.
  - `validate(schemas: { body?: ZodType; query?: ZodType; params?: ZodType }): RequestHandler`. It replaces `req.body`/`req.validatedQuery`/`req.params` with the parsed values, and on failure throws `AppError(400, 'VALIDATION_FAILED', …, errors)`.
  - `requestId` middleware: uses the incoming `X-Request-Id` if it is a UUID, otherwise `crypto.randomUUID()`. It sets `req.id` and the response header.
- Migration `core_identity` creates:
  - extensions `citext`, `pgcrypto`, `btree_gist`
  - function `set_updated_at()`
  - enum `user_role ('employee','admin')`
  - `departments(id uuid pk default gen_random_uuid(), name text unique not null, slug text unique not null, description text not null default '', head_user_id uuid null, created_at, updated_at)`
  - `users(id, email citext unique not null, password_hash text not null, full_name text not null, job_title text not null default '', phone text, extension text, location text, avatar_key text, department_id uuid references departments, manager_id uuid references users, role user_role not null default 'employee', is_active boolean not null default true, is_demo_protected boolean not null default false, hired_on date, created_at, updated_at)`
  - `alter table departments add foreign key (head_user_id) references users on delete set null`
  - `refresh_tokens(id, user_id references users on delete cascade, family_id uuid not null, token_hash text unique not null, expires_at timestamptz not null, revoked_at timestamptz, revoked_reason text check in ('rotated','logout','logout_all','reuse_detected','deactivated','password_changed'), replaced_by uuid references refresh_tokens, user_agent text, created_at)`, with an index on `(family_id)`
  - `audit_log(id, actor_id references users, action text not null, entity_type text not null, entity_id uuid, changes jsonb not null default '{}', ip inet, at timestamptz not null default now())`
  - an `updated_at` trigger on each table that has the column
  - The `-- migrate:down` section drops everything in reverse.
- npm scripts in `api`: `db:migrate` (`dbmate --migrations-dir db/migrations --no-dump-schema up`), `db:rollback`, `db:new`, `db:migrate:test` (same as `db:migrate` with `--env TEST_DATABASE_URL`).

- [ ] **Step 1: Write the failing tests.**
```ts
// test/db.test.ts
it('rolls back the whole transaction when the callback throws', async () => {
  const db = getTestDb();
  await expect(db.withTransaction(async (tx) => {
    await tx.query(`insert into departments (name, slug) values ('Ops', 'ops')`);
    throw new Error('boom');
  })).rejects.toThrow('boom');
  const { rowCount } = await db.query(`select 1 from departments where slug = 'ops'`);
  expect(rowCount).toBe(0);
});
it('treats emails case-insensitively at the database level', async () => {
  await db.query(`insert into users (email, password_hash, full_name) values ('A@x.test','h','A')`);
  await expect(db.query(`insert into users (email, password_hash, full_name) values ('a@X.test','h','B')`))
    .rejects.toMatchObject({ code: '23505' });
});

// test/errors.test.ts  (uses buildTestApp with a test-only router mounted via overrides)
it('returns problem+json 404 for unknown routes', async () => {
  const res = await request(app).get('/api/v1/nope').expect(404);
  expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
  expect(res.body).toMatchObject({ status: 404, code: 'NOT_FOUND', requestId: expect.any(String) });
});
it('returns 400 MALFORMED_JSON for broken JSON', async () => {
  const res = await request(app).post('/api/v1/echo').set('content-type', 'application/json').send('{"a":').expect(400);
  expect(res.body.code).toBe('MALFORMED_JSON');
});
it('returns 413 PAYLOAD_TOO_LARGE above 100kb', async () => {
  const res = await request(app).post('/api/v1/echo').send({ a: 'x'.repeat(110_000) }).expect(413);
  expect(res.body.code).toBe('PAYLOAD_TOO_LARGE');
});
it('lists field errors on validation failure', async () => {
  const res = await request(app).post('/api/v1/echo').send({ n: 'not-a-number' }).expect(400);
  expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', errors: [{ path: 'n', message: expect.any(String) }] });
});
it('hides internals on unexpected errors', async () => {
  const res = await request(app).get('/api/v1/explode').expect(500);
  expect(res.body).toEqual(expect.objectContaining({ code: 'INTERNAL' }));
  expect(JSON.stringify(res.body)).not.toMatch(/stack|at Object/);
});
```
`/echo` (body schema `{ n?: number }`) and `/explode` are mounted only by the test through `buildTestApp({ extraRouter })`. Add `extraRouter?: Router` to `AppDeps` for this purpose. It is mounted under `/api/v1` before the 404 handler.
- [ ] **Step 2: Run them to make sure they fail.** First run `npm run db:migrate:test -w api` (expected: fails, the migration does not exist), then `npm test -w api`. Expected: FAIL.
- [ ] **Step 3: Implement.** Write the migration, `db.ts`, the error classes and the middleware. In the error handler, map body-parser errors by `type === 'entity.parse.failed'` → MALFORMED_JSON and `'entity.too.large'` → PAYLOAD_TOO_LARGE. Log 5xx at `error` level with the stack, and send no stack to the client. `global-setup.ts` runs `dbmate … --env TEST_DATABASE_URL up` through `execFileSync`. Each test file's `beforeEach` calls `truncateAll`.
- [ ] **Step 4: Run tests, lint and typecheck.** Expected: all pass. `npm run db:migrate -w api` also applies cleanly to `staffhub_dev`.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): add postgres access, identity schema migration and problem+json errors"`

### Task 4: Password hashing and token primitives

**Files:**
- Create: `api/src/lib/password.ts`, `api/src/lib/tokens.ts`
- Test: `api/test/password.test.ts`, `api/test/tokens.test.ts`

**Interfaces:**
- Produces:
  - `hashPassword(plain: string): Promise<string>`, `verifyPassword(hash: string, plain: string): Promise<boolean>`. It returns `false` and never throws on a malformed hash. `verifyAgainstDummy(plain: string): Promise<false>` verifies against a constant precomputed hash, so that unknown emails cost the same time.
  - `type Role = 'employee' | 'admin'`, `type AccessClaims = { sub: string; role: Role; dept: string | null }`
  - `signAccessToken(claims: AccessClaims, opts: { secret: string; ttlSeconds: number; now: Date }): { token: string; expiresAt: Date }`
  - `verifyAccessToken(token: string, opts: { secret: string; now: Date }): AccessClaims`. It throws `AppError(401,'TOKEN_EXPIRED')` or `AppError(401,'TOKEN_INVALID')`. Call `jwt.verify` with `algorithms: ['HS256']` and `clockTimestamp: Math.floor(now.getTime()/1000)`, then validate the payload shape with zod.
  - `generateOpaqueToken(): string` (32 bytes, base64url), `sha256Hex(value: string): string`.

- [ ] **Step 1: Write the failing tests.**
```ts
it('verifies the right password and rejects the wrong one', async () => {
  const h = await hashPassword('correct horse');
  expect(h.startsWith('$argon2id$')).toBe(true);
  expect(await verifyPassword(h, 'correct horse')).toBe(true);
  expect(await verifyPassword(h, 'wrong horse!')).toBe(false);
  expect(await verifyPassword('not-a-hash', 'x')).toBe(false);
});
const now = new Date('2026-12-02T09:00:00Z');
const secret = 's'.repeat(32);
it('round-trips claims', () => {
  const { token, expiresAt } = signAccessToken({ sub: 'u1', role: 'admin', dept: null }, { secret, ttlSeconds: 900, now });
  expect(expiresAt.toISOString()).toBe('2026-12-02T09:15:00.000Z');
  expect(verifyAccessToken(token, { secret, now })).toEqual({ sub: 'u1', role: 'admin', dept: null });
});
it('rejects an expired token with TOKEN_EXPIRED', () => {
  const { token } = signAccessToken(claims, { secret, ttlSeconds: 900, now });
  expect(() => verifyAccessToken(token, { secret, now: new Date('2026-12-02T09:15:01Z') }))
    .toThrow(expect.objectContaining({ code: 'TOKEN_EXPIRED', status: 401 }));
});
it.each([
  ['wrong secret', () => signAccessToken(claims, { secret: 'o'.repeat(32), ttlSeconds: 900, now }).token],
  ['alg none', () => unsignedJwt({ sub: 'u1', role: 'admin', dept: null })],   // header {"alg":"none"}, empty signature
  ['garbage', () => 'abc.def.ghi'],
  ['bad role claim', () => jwt.sign({ sub: 'u1', role: 'root', dept: null }, secret)],
])('rejects %s with TOKEN_INVALID', (_label, make) => {
  expect(() => verifyAccessToken(make(), { secret, now })).toThrow(expect.objectContaining({ code: 'TOKEN_INVALID' }));
});
it('generates distinct url-safe opaque tokens', () => {
  const a = generateOpaqueToken();
  expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(a).not.toBe(generateOpaqueToken());
  expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
```
- [ ] **Step 2: Run them to make sure they fail.** Run `npm test -w api -- test/password.test.ts test/tokens.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** with `@node-rs/argon2` (`algorithm: Algorithm.Argon2id`, library defaults for cost), `jsonwebtoken`, and `crypto.randomBytes` / `createHash`.
- [ ] **Step 4: Run them to make sure they pass.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): add argon2id password hashing and JWT/opaque token primitives"`

### Task 5: Users repository, test factory and minimal seed

**Files:**
- Create: `api/src/modules/users/users.repository.ts`, `api/src/modules/users/users.types.ts`, `api/test/helpers/factories.ts`, `api/db/seed/seed.ts`
- Test: `api/test/users.repository.test.ts`

**Interfaces:**
- Produces:
  - `type UserRow` mirrors the `users` columns in camelCase. `type PublicUser = { id; email; fullName; role: Role; departmentId: string | null; jobTitle: string; avatarUrl: string | null }`, and `toPublicUser(row: UserRow): PublicUser` (`avatarUrl` is `null` until Plan 02).
  - `findUserByEmail(q: Queryable, email: string): Promise<UserRow | null>`
  - `findUserById(q: Queryable, id: string): Promise<UserRow | null>`
  - `insertUser(q: Queryable, input: { email; passwordHash; fullName; role?: Role; departmentId?: string | null; jobTitle?: string; isDemoProtected?: boolean }): Promise<UserRow>`
  - `updatePasswordHash(q: Queryable, id: string, hash: string): Promise<void>`
  - `setUserActive(q: Queryable, id: string, active: boolean): Promise<void>` (used by tests now, by the admin API in Plan 02)
  - Test factory `createUser(db: Db, overrides?: Partial<{ email; password; role; isActive; fullName }>): Promise<{ user: UserRow; password: string }>`. Defaults: a unique `user-<n>@staffhub.test`, password `Password-123!`, role `employee`.
  - Seed `npm run db:seed -w api` is idempotent (`on conflict do nothing`). It creates departments `People & Culture`, `IT Services`, `Facilities`, and users `admin@staffhub.test` (admin) and `employee@staffhub.test` (employee, IT Services), both `is_demo_protected`, with password from env `SEED_DEMO_PASSWORD`. The `.test` TLD is reserved, so it can never be a real organisation's address.

- [ ] **Step 1: Write the failing tests.**
```ts
it('finds a user by email regardless of case', async () => {
  const { user } = await createUser(db, { email: 'Jane.Doe@staffhub.test' });
  expect((await findUserByEmail(db, 'jane.doe@STAFFHUB.test'))?.id).toBe(user.id);
});
it('returns null for unknown ids and emails', async () => {
  expect(await findUserById(db, '00000000-0000-0000-0000-000000000000')).toBeNull();
  expect(await findUserByEmail(db, 'nobody@staffhub.test')).toBeNull();
});
it('never exposes the password hash in PublicUser', async () => {
  const { user } = await createUser(db);
  expect(Object.keys(toPublicUser(user))).not.toContain('passwordHash');
});
```
- [ ] **Step 2: Run them to make sure they fail.** Expected: FAIL.
- [ ] **Step 3: Implement** with explicit column lists (no `select *`) and a single `mapUserRow` function.
- [ ] **Step 4: Run the tests and the seed.** Run `npm test -w api`, then `npm run db:seed -w api` twice. Expected: PASS, and the second seed run reports 0 new rows.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): add users repository, test factories and demo seed"`

### Task 6: Auth service: login, rotation with reuse and race detection, logout, change password

**Files:**
- Create: `api/src/modules/auth/auth.service.ts`, `api/src/modules/auth/refresh-tokens.repository.ts`
- Test: `api/test/auth.service.test.ts`

**Interfaces:**
- Consumes: Task 4 primitives, Task 5 repository, `Db`, `Clock`, `Env`.
- Produces:
  - `type TokenPair = { accessToken: string; accessTokenExpiresAt: string; refreshToken: string; refreshTokenExpiresAt: string }` (ISO strings)
  - `type AuthResult = { user: PublicUser; tokens: TokenPair }`
  - `createAuthService(deps: { db: Db; clock: Clock; env: Env }): AuthService` with:
    - `login(input: { email: string; password: string; userAgent?: string }): Promise<AuthResult>`. It trims the email. Unknown email → `verifyAgainstDummy`, then `INVALID_CREDENTIALS`. Wrong password → `INVALID_CREDENTIALS`. Inactive → `ACCOUNT_DISABLED` (403). Success starts a new family.
    - `refresh(refreshToken: string, userAgent?: string): Promise<AuthResult>`
    - `logout(refreshToken: string | undefined): Promise<void>`. Idempotent: it revokes the token's family with `logout` and does nothing for unknown or undefined tokens.
    - `logoutAll(userId: string): Promise<void>`. Revokes every active family with `logout_all`.
    - `changePassword(userId: string, current: string, next: string, userAgent?: string): Promise<AuthResult>`. Wrong current password → `400 PASSWORD_INCORRECT`. `is_demo_protected` → `403 DEMO_PROTECTED`. It revokes all families with `password_changed` and returns a fresh session.
  - Refresh-token repository: `insertRefreshToken(q, { userId, familyId, tokenHash, expiresAt, userAgent }): Promise<{ id: string }>`, `findRefreshTokenForUpdate(q, tokenHash)` (`select … for update`), `markRotated(q, id, replacedBy, at)`, `revokeFamily(q, familyId, reason, at)`, `revokeAllForUser(q, userId, reason, at)`.
- `refresh` algorithm. It runs in one transaction. "now" means `clock.now()`.
```
row = findRefreshTokenForUpdate(sha256Hex(token))
if !row                                   → 401 REFRESH_INVALID
if row.revokedAt:
  if row.revokedReason == 'rotated' and now - row.revokedAt <= 30s → 401 REFRESH_RACE   (no revocation)
  if row.revokedReason == 'rotated'      → revokeFamily(reuse_detected); audit 'auth.refresh_reuse'; 401 REFRESH_REUSED
  else                                    → 401 REFRESH_INVALID
if row.expiresAt <= now                   → 401 REFRESH_EXPIRED
user = findUserById(row.userId); if !user.isActive → revokeFamily(deactivated); 401 ACCOUNT_DISABLED
new = insertRefreshToken(same familyId, expiresAt = now + REFRESH_TOKEN_TTL_DAYS)
markRotated(row.id, new.id, now)
return { user, tokens }
```
Throwing inside the transaction rolls back. So the `reuse_detected` and `deactivated` revocations must commit before the error is raised: return a sentinel from the transaction, then throw after it commits.

- [ ] **Step 1: Write the failing tests** (real test DB, `FixedClock('2026-12-02T09:00:00Z')`):
```ts
it('logs in with a trimmed, differently-cased email', async () => {
  await createUser(db, { email: 'admin@staffhub.test', password: 'Password-123!' });
  const r = await auth.login({ email: '  Admin@StaffHub.test ', password: 'Password-123!' });
  expect(r.user.email).toBe('admin@staffhub.test');
});
it('gives the same error for unknown email and wrong password', async () => {
  await createUser(db, { email: 'a@staffhub.test' });
  await expect(auth.login({ email: 'zz@staffhub.test', password: 'x'.repeat(10) })).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });
  await expect(auth.login({ email: 'a@staffhub.test', password: 'x'.repeat(10) })).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });
});
it('rejects inactive users at login', async () => { /* createUser isActive:false → ACCOUNT_DISABLED 403 */ });
it('rotates the refresh token on every use', async () => {
  const first = await auth.login(creds);
  const second = await auth.refresh(first.tokens.refreshToken);
  expect(second.tokens.refreshToken).not.toBe(first.tokens.refreshToken);
  await expect(auth.refresh(second.tokens.refreshToken)).resolves.toBeDefined();
});
it('answers REFRESH_RACE within 30s of rotation and keeps the family alive', async () => {
  const first = await auth.login(creds);
  const second = await auth.refresh(first.tokens.refreshToken);
  clock.advance(10_000);
  await expect(auth.refresh(first.tokens.refreshToken)).rejects.toMatchObject({ code: 'REFRESH_RACE' });
  await expect(auth.refresh(second.tokens.refreshToken)).resolves.toBeDefined();
});
it('revokes the whole family when a rotated token is reused after 30s', async () => {
  const first = await auth.login(creds);
  const second = await auth.refresh(first.tokens.refreshToken);
  clock.advance(31_000);
  await expect(auth.refresh(first.tokens.refreshToken)).rejects.toMatchObject({ code: 'REFRESH_REUSED' });
  await expect(auth.refresh(second.tokens.refreshToken)).rejects.toMatchObject({ code: 'REFRESH_INVALID' });
  const { rows } = await db.query(`select action from audit_log`);
  expect(rows).toEqual([{ action: 'auth.refresh_reuse' }]);
});
it('expires refresh tokens after 7 days', async () => {
  const s = await auth.login(creds);
  clock.advance(7 * 24 * 3600 * 1000);
  await expect(auth.refresh(s.tokens.refreshToken)).rejects.toMatchObject({ code: 'REFRESH_EXPIRED' });
});
it('refuses to refresh once the user is deactivated', async () => { /* setUserActive false → ACCOUNT_DISABLED */ });
it('logout is idempotent and kills the session', async () => {
  const s = await auth.login(creds);
  await auth.logout(s.tokens.refreshToken);
  await auth.logout(s.tokens.refreshToken);
  await auth.logout(undefined);
  await expect(auth.refresh(s.tokens.refreshToken)).rejects.toMatchObject({ code: 'REFRESH_INVALID' });
});
it('logoutAll ends every session for the user only', async () => { /* two logins for u1, one for u2 → u1 both fail, u2 works */ });
it('changePassword revokes other sessions and returns a working one', async () => {
  const a = await auth.login(creds);
  const b = await auth.changePassword(userId, creds.password, 'New-Password-456!');
  await expect(auth.refresh(a.tokens.refreshToken)).rejects.toMatchObject({ code: 'REFRESH_INVALID' });
  await expect(auth.refresh(b.tokens.refreshToken)).resolves.toBeDefined();
  await expect(auth.login({ email: creds.email, password: 'New-Password-456!' })).resolves.toBeDefined();
});
it('changePassword rejects a wrong current password and demo-protected accounts', async () => { /* PASSWORD_INCORRECT 400, DEMO_PROTECTED 403 */ });
```
- [ ] **Step 2: Run them to make sure they fail.** Expected: FAIL.
- [ ] **Step 3: Implement** following the algorithm above. Write audit rows with an inline `insert into audit_log` (Plan 02 extracts `recordAudit`).
- [ ] **Step 4: Run them to make sure they pass.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): add auth service with refresh rotation, reuse and race detection"`

### Task 7: `requireAuth` and `requireRole` middleware

**Files:**
- Create: `api/src/middleware/auth.ts`, `api/src/types/express.d.ts`
- Test: `api/test/auth.middleware.test.ts`

**Interfaces:**
- Produces:
  - `req.auth: { userId: string; role: Role; departmentId: string | null }`, declared through module augmentation.
  - `createRequireAuth(deps: { db: Db; clock: Clock; env: Env }): RequestHandler`. It reads `Authorization: Bearer <token>`. If the header is missing it throws `401 UNAUTHENTICATED`. Otherwise it calls `verifyAccessToken`, then `findUserById`. A missing or inactive user gets `401 ACCOUNT_DISABLED`. The role is taken **from the database row**, not the token, so a demotion takes effect immediately.
  - `requireRole(...roles: Role[]): RequestHandler` → `403 FORBIDDEN`.

- [ ] **Step 1: Write the failing tests.** Mount an `extraRouter` with `GET /whoami` (auth) and `GET /admin-only` (auth + admin).
```ts
it('401 UNAUTHENTICATED without a bearer token', async () => { /* code UNAUTHENTICATED */ });
it('401 TOKEN_INVALID for a tampered token, never 500', async () => {
  const t = (await login()).accessToken;
  const tampered = t.slice(0, -2) + (t.endsWith('A') ? 'BB' : 'AA');
  const res = await request(app).get('/api/v1/whoami').set('Authorization', `Bearer ${tampered}`).expect(401);
  expect(res.body.code).toBe('TOKEN_INVALID');
});
it('401 ACCOUNT_DISABLED once the user is deactivated, even with a live token', async () => {
  const { accessToken, userId } = await login();
  await setUserActive(db, userId, false);
  const res = await request(app).get('/api/v1/whoami').set('Authorization', `Bearer ${accessToken}`).expect(401);
  expect(res.body.code).toBe('ACCOUNT_DISABLED');
});
it('403 FORBIDDEN for an employee on an admin route; 200 for an admin', async () => { /* … */ });
it('uses the current database role, not the token role', async () => {
  // admin logs in, is demoted to employee in the DB → /admin-only now 403
});
```
- [ ] **Step 2: Run them to make sure they fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** In tests, get tokens with `createAuthService(deps).login(...)` directly; the HTTP routes arrive in Task 8.
- [ ] **Step 4: Run them to make sure they pass.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): add bearer authentication and role guard middleware"`

### Task 8: Auth HTTP routes, cookies, rate limiting

**Files:**
- Create: `api/src/modules/auth/auth.routes.ts`, `api/src/modules/auth/auth.schemas.ts`, `api/src/middleware/rate-limit.ts`
- Modify: `api/src/app.ts` (mount `/api/v1/auth`)
- Test: `api/test/auth.routes.test.ts`

**Interfaces:**
- Consumes: `AuthService` (Task 6), `createRequireAuth` (Task 7) for `logout-all`, `me` and `change-password`.
- Produces:
  - `loginBody = z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(128) })`, `changePasswordBody = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(10).max(128) })`
  - Session response: `{ user: PublicUser, accessToken, accessTokenExpiresAt, refreshToken?, refreshTokenExpiresAt? }`. `refreshToken` and `refreshTokenExpiresAt` are present only when `X-Client-Type: mobile`.
  - `POST /api/v1/auth/login` → 200 session. `POST /api/v1/auth/refresh` reads cookie `staffhub_rt`, or body `{ refreshToken }` for mobile → 200 session, with a new cookie for web. `POST /api/v1/auth/logout` → 204 and clears the cookie. `POST /api/v1/auth/logout-all` (auth) → 204. `GET /api/v1/auth/me` (auth) → `{ user }`. `POST /api/v1/auth/change-password` (auth) → 200 session.
  - `createLoginRateLimiter(env: Env): RequestHandler`: key `${req.ip}:${email.trim().toLowerCase()}`, window 60 s, limit `LOGIN_RATE_LIMIT_PER_MINUTE`, handler throws `AppError(429,'RATE_LIMITED')`.

- [ ] **Step 1: Write the failing tests.**
```ts
it('web login sets an httpOnly cookie and omits refreshToken from the body', async () => {
  const res = await request(app).post('/api/v1/auth/login').send(creds).expect(200);
  expect(res.body.refreshToken).toBeUndefined();
  const cookie = res.headers['set-cookie'][0];
  expect(cookie).toMatch(/^staffhub_rt=/);
  expect(cookie).toMatch(/HttpOnly/);
  expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
  expect(cookie).toMatch(/SameSite=Lax/);
});
it('mobile login returns the refresh token in the body and sets no cookie', async () => {
  const res = await request(app).post('/api/v1/auth/login').set('X-Client-Type', 'mobile').send(creds).expect(200);
  expect(res.body.refreshToken).toEqual(expect.any(String));
  expect(res.headers['set-cookie']).toBeUndefined();
});
it('web refresh uses the cookie and rotates it', async () => {
  const agent = request.agent(app);
  await agent.post('/api/v1/auth/login').send(creds).expect(200);
  const r = await agent.post('/api/v1/auth/refresh').expect(200);
  expect(r.body.accessToken).toEqual(expect.any(String));
  expect(r.headers['set-cookie'][0]).toMatch(/^staffhub_rt=/);
});
it('logout clears the cookie and later refresh fails', async () => { /* agent: login → logout 204 → refresh 401 REFRESH_INVALID */ });
it('rejects a malformed email with VALIDATION_FAILED', async () => {
  const res = await request(app).post('/api/v1/auth/login').send({ email: 'nope', password: 'x' }).expect(400);
  expect(res.body.errors[0].path).toBe('email');
});
it('rate-limits repeated logins for one email', async () => {
  const { app } = buildTestApp({ env: { ...testEnv, LOGIN_RATE_LIMIT_PER_MINUTE: 3 } });
  for (let i = 0; i < 3; i++) await request(app).post('/api/v1/auth/login').send(bad);
  const res = await request(app).post('/api/v1/auth/login').send(bad).expect(429);
  expect(res.body.code).toBe('RATE_LIMITED');
});
it('change-password returns a new session and rejects short passwords', async () => { /* 200 with new token; newPassword 'short' → 400 */ });
```
- [ ] **Step 2: Run them to make sure they fail.** Expected: FAIL (404s).
- [ ] **Step 3: Implement** thin routes: validate, call the service, shape the response, set or clear the cookie. Set `app.set('trust proxy', 1)` when `NODE_ENV === 'production'`.
- [ ] **Step 4: Run the whole suite.** Run `npm test -w api`. Expected: all PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): add auth endpoints with web cookie and mobile token transport"`

### Task 9: OpenAPI document and Swagger UI

**Files:**
- Create: `api/src/openapi/registry.ts`, `api/src/openapi/document.ts`, `api/scripts/export-openapi.ts`, `api/openapi.json` (generated, committed)
- Modify: `api/src/modules/auth/auth.schemas.ts` (`.openapi()` metadata), `api/src/modules/auth/auth.routes.ts` (register paths), `api/src/app.ts` (`/openapi.json`, `/docs`)
- Test: `api/test/openapi.test.ts`

**Interfaces:**
- Produces: `registry: OpenAPIRegistry`, and `buildOpenApiDocument(): OpenAPIObject` (OpenAPI 3.1, title `StaffHub API`, version from `package.json`, security schemes `bearerAuth` (http bearer JWT) and `refreshCookie` (apiKey in cookie `staffhub_rt`), a shared `Problem` schema). Every route module registers its own paths next to its route definitions. Script `npm run openapi:export -w api` writes `api/openapi.json`, pretty-printed and with stable key order.

- [ ] **Step 1: Write the failing test.**
```ts
it('documents every auth endpoint with problem responses', async () => {
  const res = await request(app).get('/openapi.json').expect(200);
  for (const p of ['/api/v1/auth/login', '/api/v1/auth/refresh', '/api/v1/auth/logout', '/api/v1/auth/logout-all', '/api/v1/auth/me', '/api/v1/auth/change-password'])
    expect(res.body.paths).toHaveProperty([p]);
  expect(res.body.paths['/api/v1/auth/login'].post.responses).toHaveProperty(['401']);
  expect(res.body.components.schemas).toHaveProperty(['Problem']);
});
it('serves Swagger UI at /docs', async () => {
  const res = await request(app).get('/docs/').expect(200);
  expect(res.text).toMatch(/swagger-ui/);
});
it('committed openapi.json matches the generated document', () => {
  expect(JSON.parse(readFileSync('openapi.json', 'utf8'))).toEqual(buildOpenApiDocument());
});
```
- [ ] **Step 2: Run it to make sure it fails.** Expected: FAIL.
- [ ] **Step 3: Implement**, then run `npm run openapi:export -w api`.
- [ ] **Step 4: Run tests.** Expected: PASS. Open `http://localhost:4000/docs` with `npm run dev -w api`, and check that login can be tried from the browser.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): publish OpenAPI 3.1 document and Swagger UI"`

### Task 10: CI pipeline

**Files:**
- Create: `.github/workflows/ci.yml`, `api/.env.ci` is not created (CI uses workflow `env:` instead)
- Modify: `README.md` (CI badge, "Run locally" section: prerequisites, `.env`, migrate, seed, dev, test)

**Interfaces:**
- Produces: workflow `CI` on `push` to `main` and on `pull_request`, with job `api` on `ubuntu-latest`. It uses service `postgres:18` (env `POSTGRES_USER=staffhub`, `POSTGRES_PASSWORD=staffhub`, `POSTGRES_DB=staffhub_test`, health-cmd `pg_isready`), Node 22 with npm cache, and `concurrency: ci-${{ github.ref }}` with cancel-in-progress. Steps: `npm ci` → `npm run format:check` → `npm run lint -w api` → `npm run typecheck -w api` → `npm run db:migrate:test -w api` → `npm test -w api -- --coverage` → `npm run openapi:export -w api && git diff --exit-code api/openapi.json`. Env: `TEST_DATABASE_URL=postgres://staffhub:staffhub@localhost:5432/staffhub_test?sslmode=disable`, `DATABASE_URL` set to the same value, a 32+ character dummy `JWT_ACCESS_SECRET`, `NODE_ENV=test`. These are CI-only throwaway values.

- [ ] **Step 1: Write the workflow and README section.**
- [ ] **Step 2: Verify locally.** Run `npm run format:check && npm run lint -w api && npm run typecheck -w api && npm test -w api`. Expected: all pass.
- [ ] **Step 3: Commit and push.** `git commit -m "ci: add API lint, typecheck, migration and test workflow"`, then `git push`.
- [ ] **Step 4: Check the run.** Run `gh run list --limit 1` after the push, and `gh run view <id> --log-failed` if it failed. Expected: `completed success`.
- [ ] **Step 5: Plan exit check.** With `npm run dev -w api` running, run `curl -s -X POST localhost:4000/api/v1/auth/login -H "content-type: application/json" -H "X-Client-Type: mobile" -d "{\"email\":\"employee@staffhub.test\",\"password\":\"<SEED_DEMO_PASSWORD>\"}"`. Expected: JSON with `accessToken` and `refreshToken`.

---

## Self-review notes

- Spec coverage: this plan covers §5.1–5.3 (API portion), §6 (except invite/forgot/reset, which are Plan 02 per the roadmap), §8 (identity tables only), §9.2 (dev and test environments) and §9.4 (`api` job). Everything else is assigned to a later plan in the roadmap.
- Type names shared with later plans: `Queryable`, `Db`, `AppError`, `ErrorCode`, `Clock`/`FixedClock`, `Role`, `PublicUser`, `toPublicUser`, `AuthService`, `createRequireAuth`, `requireRole`, `registry`, `buildTestApp`, `createUser`, `truncateAll`.
