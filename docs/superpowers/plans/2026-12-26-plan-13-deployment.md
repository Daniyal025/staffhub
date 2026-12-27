# Plan 13: Deployment and Play Closed Test Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put the API, the portal and the phone demo on the public internet, and get a signed Android build into a Google Play closed test.

**Architecture:**
- **One public origin.** `app.<domain>` is a Cloudflare Worker. It serves the portal and the phone demo as static files, and proxies `/api/*`, `/files/*` and `/health` to the API. It proves itself to the API with a shared secret and passes on the visitor's real IP address. The API refuses everyone else.
- **A portable API.** One Docker image, configured only by environment variables: S3-compatible storage, SMTP mail, Postgres. Background work sleeps when there is nothing to do, so a free database can sleep too.
- **Deploys are deliberate.** A manually started GitHub Actions workflow runs roles, migrations, the API release, the Worker, then a smoke test. Android builds come from a second workflow on a `v*` tag.
- **Code first, accounts second.** Tasks 1–14 need no account and end in one PR. Task 15 is the go-live, done with the owner after that PR is merged.

**Tech Stack:**
- Existing: Node 22, Express 5, Postgres 15+ (18 locally and in CI), React 19 with Vite, Flutter 3.50.1.
- Added to the API: `@aws-sdk/client-s3`, `nodemailer` (dev: `smtp-server`, and types for both mail packages).
- Added to the web workspace: `wrangler` (dev).
- CI containers: `adobe/s3mock`, `axllent/mailpit`, `postgres:18`, each pinned to an exact tag when added.

**Spec:**
- `docs/superpowers/specs/2026-12-05-multi-organisation-design.md`: §3 constraints, §6.3 limits, §6.5 deletion, §7 sandboxes, §10.1–10.2 clients, §11 row "Old 10 → 13", §12 product name.
- `docs/superpowers/specs/2026-12-02-staffhub-design.md`: §9 deployment. Its shared demo logins, `DEMO_MODE` and nightly reset are replaced by §7 of the newer spec.
- Roadmap: `docs/superpowers/plans/2026-12-02-staffhub-roadmap.md`, "Plan 10: Deployment, demo safety, releases".

**Skills:** `flutter:release-and-store-shipping` (Tasks 13–15), `flutter:ci-pipeline-and-gates` (Task 14), `design:ux-copy` (Tasks 9 and 12), `engineering:deploy-checklist` (Task 15).

---

## Decisions to check

> **Changed on 27 Dec 2026:** the API runs on AWS instead of Heroku: one EC2 server behind a Cloudflare Tunnel, because the student credit was not claimed. The runbook has the steps. Where this plan says Heroku, read AWS.

These are the choices made while planning. The owner can change any of them before work starts.

| Topic | Choice | Why | Rejected |
|---|---|---|---|
| API host | Heroku **Basic** dyno, $7 a month | The Student Pack gives $13 a month for 24 months. Basic is always on, and the mail and clean-up jobs run inside the API process | Render free: sleeps after 15 minutes, which stops the jobs, and blocks SMTP ports. Heroku Eco: also sleeps |
| Database | Neon free, `aws-us-east-1` (next to Heroku US) | Lets us create roles in SQL, which row-level security needs | Heroku Postgres Essential: no extra database roles. Render free Postgres: expires after 30 days |
| Web host | Cloudflare Workers with static assets | The proxy is code we can test. DNS, the bot check and storage sit in the same account | Vercel, as the base spec said. `web/vercel.json` is removed |
| File storage | Cloudflare R2, private bucket, read only through the API | 10 GB free, no egress fee. Keeps today's signed `/files` links and the strict browser policy | Presigned bucket URLs: a second origin in the policy |
| Mail | Resend over SMTP | Drops duplicate sends for 24 hours by key. Free: 100 a day, 3,000 a month | Brevo: 300 a day, but reported to add its own branding. Switching is a change of environment variables |
| Phone demo | Demo workspaces only | A browser build has to keep its refresh token in browser storage, which is weaker than the portal's cookie. No real account should use it | Full sign-in in the browser build |
| Deploys | Started by hand | A merge can never change production by accident | Deploy on every merge |

Known risks, accepted:
- Heroku has been in "sustaining engineering" (no new features) since February 2026. The Docker image keeps moving away cheap.
- Heroku and R2 both need a payment card on file. Heroku charges it for use above $13 a month; R2 charges above its free tier. Neither has a hard spending stop, so Task 15 sets alerts.
- Neon's free plan keeps 6 hours of restore history. There is no other backup.
- Rate limits live in memory, so the API runs as exactly one dyno, and a restart clears them.

**Needed from the owner** (Task 15 only, not Tasks 1–14):
1. The public product name. The spec (§12) rules out "StaffHub".
2. A domain.
3. Accounts at Heroku, Neon, Cloudflare, Resend and Google Play Console ($25 once).
4. A contact email address that may be public.
5. At least 12 people with Android phones and Google accounts. Aim for 15 or more.

## Global Constraints

- Commits use the owner's own git identity. No tool or assistant attribution in commits, PRs, code or docs.
- No secret is ever committed, printed in a log, or pasted into a chat. The repository is **public**.
- Accounts, passwords, keys, payments and terms are the owner's to enter. The runbook gives the steps.
- Hosts sit behind environment variables. No provider name appears in `api/src`, `web/src` or `mobile/lib`, except Cloudflare Turnstile, which is already there, and the privacy page, which must name them.
- Every new variable is documented in `api/.env.example` in the same task. Nobody edits `api/.env`.
- Postgres 15 or later. No `BYPASSRLS` on the application roles.
- Android: target API level 36 or higher (Play's rule since 2026-08-31; Flutter 3.50.1 targets 36). `mobile/pubspec.yaml` is the only version source. The build number only goes up.
- Internal names stay "staffhub": packages, database, repository, Android `namespace`.
- Never run `psql` or touch the Postgres on port 5432. Local tests use the private server on 5433.
- In test steps, `…` means the test's name states everything it must assert. Write those assertions; do not weaken them.
- Checks before each commit, for the parts touched:
  - `npm run format:check`; `npm run lint -w api`; `npm run typecheck -w api`; `npm test -w api`
  - `npm run lint -w web`; `npm run typecheck -w web`; `npm test -w web`
  - in `mobile/`: `flutter gen-l10n`; `dart format --output=none --set-exit-if-changed lib test integration_test tool`; `flutter analyze --fatal-infos`; `flutter test`

## Review Focus

1. **The API is given the database owner's login by mistake.** That role skips row-level security, so every workspace could read every other. The API must refuse to start. (Task 7)
2. **Someone calls the API host directly with a made-up client address**, to dodge the sign-up and sign-in limits. They must get 403 and count for nothing. (Tasks 7 and 8)
3. **Nobody uses the app for a day.** The database must be left alone apart from an hourly pass, yet mail queued by the next request must still go out within seconds. (Task 6)
4. **The API restarts halfway through sending mail.** The person must not receive the same mail twice. (Task 4)
5. **A real browser enforces the security policy.** The portal, the phone demo and the bot check must load with no policy violation, and a dark-theme visitor must not see a white flash. Today's policy blocks the inline theme script in `web/index.html`. (Tasks 8–10)

---

## File map

| Area | Created | Changed |
|---|---|---|
| API | `src/lib/file-links.ts`, `src/lib/s3-storage.ts`, `src/lib/smtp-mailer.ts`, `src/lib/wakeable-loop.ts`, `src/middleware/edge-guard.ts`, `src/db/role-check.ts`, `src/cli/create-operator.ts`, `Dockerfile` | `src/lib/storage.ts`, `local-storage.ts`, `mailer.ts`, `logger.ts`, `src/config/env.ts`, `src/app.ts`, `src/server.ts`, `src/platform/email-dispatcher.ts`, `src/platform/scheduled-announcements.ts`, `src/modules/files/files.routes.ts`, mail texts, `scripts/role-setup.ts` |
| Web | `edge/worker.ts`, `wrangler.jsonc`, `public/_headers`, `public/theme.js`, `m/index.html`, `src/lib/product.ts`, `src/features/legal/PrivacyPage.tsx`, `e2e-stack/live.spec.ts`, `playwright.stack.config.ts` | `index.html`, `vite.config.ts`, `build-env.ts`, `src/deploy.test.ts`; `vercel.json` deleted |
| Mobile | `config/release.json`, `tool/check_release.dart`, `tool/check_permissions.dart`, `android/expected-permissions.txt`, icon sources | `lib/core/config/app_config.dart`, router, welcome and profile screens, `app_en.arb`, `android/app/build.gradle.kts`, main manifest |
| Repo | `deploy/stack.compose.yml`, `deploy/stack-init.sql`, `scripts/smoke.mjs`, `.dockerignore`, `.github/workflows/deploy.yml`, `.github/workflows/release-mobile.yml`, `docs/deploy/runbook.md`, `docs/play/*.md` | `.github/workflows/ci.yml` |

---

### Task 1: The product name comes from configuration

**Files:**
- Create: `web/src/lib/product.ts`
- Modify: `api/src/config/env.ts`, `api/src/modules/password-tokens/password-tokens.service.ts`, `api/src/modules/workspaces/workspaces.service.ts`, `api/src/platform/lifecycle/inactivity.ts`, `api/src/lib/totp.ts` and its callers, `web/build-env.ts`, `web/index.html`, every file under `web/src` that shows "StaffHub", `mobile/lib/core/config/app_config.dart`, `mobile/lib/l10n/app_en.arb`, `mobile/lib/app/app.dart`, the two mobile strings' callers
- Test: `api/test/product-name.test.ts`, `web/src/lib/product.test.ts`, `web/src/deploy.test.ts`, `mobile/test/core/product_name_test.dart`

**Interfaces:**
- Produces:
  - API: `env.PRODUCT_NAME: string`, default `'StaffHub'`.
  - Web: `productName: string` and `contactEmail: string | null` from `@/lib/product`, read from `VITE_PRODUCT_NAME` (default `'StaffHub'`) and `VITE_CONTACT_EMAIL`.
  - Mobile: `AppConfig.productName: String`, from `PRODUCT_NAME` (default `'StaffHub'`).

The OpenAPI title, class names, the storage key `staffhub.theme`, the WebView channel `StaffHubBotCheck` and the message type `staffhub-bot-check` are internal and do not change.

- [ ] **Step 1: Write the failing API tests**

```ts
it('mail uses the configured product name and never the internal one', async () => {
  // env: { ...testEnv, PRODUCT_NAME: 'Rosterly' }; queue an invite, a verification, a reset,
  // a workspace list and an inactivity warning, then read the rows with the platform pool.
  for (const row of rows) {
    expect(row.subject + row.body).toContain('Rosterly');
    expect(row.subject + row.body).not.toContain('StaffHub');
  }
});
it('the authenticator entry is issued by the product name', () => {
  expect(totpUri({ issuer: 'Rosterly', account: 'ops@example.com', secret })).toContain('issuer=Rosterly');
});
```

- [ ] **Step 2: Run them.** `npm test -w api -- product-name`. Expected: FAIL (the texts say StaffHub).
- [ ] **Step 3: Implement.** Pass `env.PRODUCT_NAME` where `env` is already injected. `INACTIVITY_WARNING_SUBJECT` becomes `inactivityWarningSubject(productName: string): string`. The operator script reads `PRODUCT_NAME` from the environment with the same default.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Write the failing web tests**

```ts
it('a production build without VITE_PRODUCT_NAME or VITE_CONTACT_EMAIL is refused', () => {
  const ok = { VITE_TURNSTILE_SITE_KEY: 'k', VITE_PRODUCT_NAME: 'Rosterly', VITE_CONTACT_EMAIL: 'hi@example.com' };
  expect(() => checkBuildEnv('production', ok)).not.toThrow();
  expect(() => checkBuildEnv('production', { ...ok, VITE_PRODUCT_NAME: '' })).toThrow('VITE_PRODUCT_NAME');
  expect(() => checkBuildEnv('production', { ...ok, VITE_CONTACT_EMAIL: undefined })).toThrow('VITE_CONTACT_EMAIL');
});
it('no source file shows a hard-coded product name', () => {
  // Reads every non-test .ts/.tsx under web/src except api/schema.d.ts and lib/product.ts.
  // Allowed: StaffHubBotCheck, staffhub-bot-check, staffhub.theme.
  expect(offenders).toEqual([]);
});
```

- [ ] **Step 6: Run, implement, run.** `npm test -w web`. In `web/index.html` use `<title>%VITE_PRODUCT_NAME%</title>` and set the default in `vite.config.ts`, so development still shows StaffHub. Update the CI web build step with the two new variables.
- [ ] **Step 7: Write the failing mobile test**

```dart
testWidgets('the welcome title, the app title and the network error use the product name', (tester) async {
  // AppConfig(productName: 'Rosterly', …)
  expect(find.text('Rosterly'), findsOneWidget);
  expect(l10n.errorNetwork('Rosterly'), "Can't reach Rosterly. Check your connection and try again.");
  expect(tester.widget<Title>(find.byType(Title)).title, 'Rosterly');
});
```

- [ ] **Step 8: Run, implement, run.** Remove `appTitle` from the ARB; `errorNetwork` takes a `productName` placeholder. `mobile/web/index.html` and `manifest.json` get the name in Task 9. Expected: the mobile gate passes.
- [ ] **Step 9: Commit** `feat: read the product name from configuration`

---

### Task 2: File links and reads go through the storage interface

Today the `/files` route reads the local disk directly. It must work with any store.

**Files:**
- Create: `api/src/lib/file-links.ts`
- Modify: `api/src/lib/storage.ts`, `api/src/lib/local-storage.ts`, `api/src/modules/files/files.routes.ts`, `api/src/app.ts`, `api/src/server.ts`, `api/test/helpers/*` that build apps or storage
- Test: `api/test/storage.test.ts`, `api/test/files.routes.test.ts`, `api/test/helpers/storage-contract.ts`

**Interfaces:**
- Produces:

```ts
// lib/storage.ts, added to FileStorage
/** Opens a stored file for reading, or null when the key does not exist. */
open(key: string): Promise<StoredFile | null>;
export interface StoredFile { body: Readable; size: number }

// lib/file-links.ts (signing moves here from local-storage.ts, unchanged in behaviour)
export type FileLinkSigner = FileStorage['signedUrl'];
export function createFileLinkSigner(opts: { secret: string; publicBaseUrl: string }): FileLinkSigner;
export function verifyFileSignature(/* as today */): boolean;

// app.ts
files?: { secret: string };   // `dir` is gone
createFilesRouter({ clock, secret, storage }: { clock: Clock; secret: string; storage: FileStorage }): Router;

// test/helpers/storage-contract.ts, reused by Task 3
export function describeFileStorage(name: string, make: () => Promise<FileStorage>): void;
```

- [ ] **Step 1: Write the storage contract** in `describeFileStorage`, and run it for local storage. Cases:
  - `open` returns the exact bytes and size that were put;
  - `open` returns null for a missing key;
  - `put` twice on one key keeps the second body;
  - `delete` of a missing key resolves;
  - `usage` sums only the workspace's own prefix, and is 0 for an empty one;
  - `deletePrefix` removes one workspace's files and leaves another's, and resolves on an empty prefix;
  - `open('../x')` and `put('A/x', …)` reject with `BAD_REQUEST`;
  - `deletePrefix('orgs/')` rejects.
- [ ] **Step 2: Add the failing route test**

```ts
it('a read that fails midway ends the response instead of hanging or crashing', async () => {
  // storage.open returns a Readable that emits 10 of 100 bytes, then errors.
  await expect(request(app).get(signedPath)).rejects.toThrow(/aborted|socket hang up/);
  expect((await request(app).get('/health')).status).toBe(200);
});
```

- [ ] **Step 3: Run.** `npm test -w api -- storage files.routes`. Expected: FAIL (`open` is not a function).
- [ ] **Step 4: Implement.** The route keeps every header it sets today, adds `Content-Length` and streams with `stream/promises` `pipeline`. Before headers are sent, an `open` failure goes to `next(err)`; null is `404 NOT_FOUND`.
- [ ] **Step 5: Run.** Expected: PASS, including all existing file-route tests unchanged.
- [ ] **Step 6: Commit** `refactor(api): serve files through the storage interface`

---

### Task 3: S3-compatible storage

**Files:**
- Create: `api/src/lib/s3-storage.ts`, `api/src/lib/create-storage.ts`
- Modify: `api/src/config/env.ts`, `api/src/server.ts`, `api/.env.example`, `.github/workflows/ci.yml` (API job)
- Test: `api/test/s3-storage.test.ts`, `api/test/config.test.ts`

**Interfaces:**
- Consumes: `FileStorage`, `StoredFile`, `createFileLinkSigner`, `describeFileStorage` (Task 2).
- Produces:

```ts
export function createS3Storage(opts: { client: S3Client; bucket: string; signedUrl: FileLinkSigner }): FileStorage;
export function createS3Client(opts: { endpoint: string; region: string; accessKeyId: string; secretAccessKey: string }): S3Client;
export function createStorage(env: Env): FileStorage;   // picks local or s3
```

| Variable | Rule |
|---|---|
| `STORAGE_DRIVER` | `local` (default) or `s3` |
| `S3_ENDPOINT` | URL; required for `s3` |
| `S3_REGION` | default `auto` |
| `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | required for `s3` |

- [ ] **Step 1: Write the failing tests**

```ts
// With a stub client that records commands:
it('deletePrefix pages through the listing and deletes at most 1000 keys per call', async () => {
  // 2,500 keys in 3 pages
  expect(deleteCalls.map((c) => c.Delete.Objects.length)).toEqual([1000, 1000, 500]);
});
it('deletePrefix rejects when the store reports a key it could not delete', async () => {
  await expect(storage.deletePrefix(prefix)).rejects.toThrow('could not delete 1 file');
});
it('open maps NoSuchKey to null and rethrows any other error', async () => { /* both */ });
it('put stores the content type', async () => { expect(putInput.ContentType).toBe('image/png'); });

// config.test.ts
it('STORAGE_DRIVER=s3 names every missing S3 variable in one error', () => {
  expect(() => loadEnv({ ...base, STORAGE_DRIVER: 's3' })).toThrow(/S3_ENDPOINT[\s\S]*S3_BUCKET[\s\S]*S3_ACCESS_KEY_ID[\s\S]*S3_SECRET_ACCESS_KEY/);
});

// Real protocol; skipped unless TEST_S3_ENDPOINT is set:
describeFileStorage('S3 storage', async () => /* a fresh bucket through CreateBucketCommand */);
```

- [ ] **Step 2: Run.** `npm test -w api -- s3-storage config`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement.** Client options: `forcePathStyle: true`, `requestChecksumCalculation: 'WHEN_REQUIRED'`, `responseChecksumValidation: 'WHEN_REQUIRED'`, because S3-compatible stores do not all accept the SDK's newer default checksums. The bucket is never made public.
- [ ] **Step 4: Run.** Expected: PASS, contract suite skipped locally.
- [ ] **Step 5: Run the contract in CI.** Add an `adobe/s3mock` service on port 9090 to the API job with `TEST_S3_ENDPOINT: http://localhost:9090`. Set `TEST_S3_REQUIRED: 'true'` there too, and make the suite fail, not skip, when that is set and the endpoint is missing.
- [ ] **Step 6: Commit** `feat(api): store files in an S3-compatible bucket`

---

### Task 4: Real mail over SMTP, never sent twice

**Files:**
- Create: `api/src/lib/smtp-mailer.ts`
- Modify: `api/src/lib/mailer.ts`, `api/src/platform/email-dispatcher.ts`, `api/src/config/env.ts`, `api/src/server.ts`, `api/.env.example`
- Test: `api/test/smtp-mailer.test.ts`, `api/test/email-outbox.test.ts`

**Interfaces:**
- Produces:

```ts
export interface MailMessage { id: string; to: string; subject: string; text: string } // id: the outbox row
export interface Mailer { send(message: MailMessage): Promise<void>; close?(): void }
export function createSmtpMailer(opts: {
  url: string; from: string; timeoutMs: number; idempotencyHeader?: string;
}): Mailer;
```

| Variable | Rule |
|---|---|
| `MAIL_SMTP_URL` | optional `smtp://` or `smtps://` URL. Unset keeps the console mailer |
| `MAIL_IDEMPOTENCY_HEADER` | optional header name; `Resend-Idempotency-Key` in production |

- [ ] **Step 1: Write the failing tests** against an in-process `smtp-server`:

```ts
it('sends plain text from MAIL_FROM with a Message-ID made from the outbox id', async () => {
  expect(received.headers.get('message-id')).toBe(`<${id}@example.com>`);   // domain of MAIL_FROM
  expect(received.headers.get('auto-submitted')).toBe('auto-generated');
  expect(received.html).toBe(false);
});
it('puts the outbox id in the configured idempotency header', async () => {
  expect(received.headers.get('resend-idempotency-key')).toBe(id);
});
it('refuses to log in over a connection that will not upgrade to TLS', async () => {
  // Server without STARTTLS, reached as a host that is not local.
  await expect(mailer.send(message)).rejects.toThrow();
  expect(loginAttempts).toBe(0);
});
it('an SMTP error never carries the password', async () => {
  await expect(mailer.send(message)).rejects.not.toThrow(/smtp-password/);
});

// email-outbox.test.ts (Review Focus 4)
it('a pass cut off after sending repeats the same id, so the provider drops the copy', async () => {
  // First pass: the mailer accepts, then the transaction is made to fail. Second pass sends again.
  expect(ids).toEqual([rowId, rowId]);
});
```

- [ ] **Step 2: Run.** `npm test -w api -- smtp-mailer email-outbox`. Expected: FAIL.
- [ ] **Step 3: Implement** with `nodemailer`: pooled, `maxConnections: 1`, all three timeouts set to `timeoutMs`, `requireTLS` unless the URL is `smtps:` or the host is local. "Local" is `isLocalHost(hostname: string): boolean` in `api/src/lib/local-host.ts`: `localhost`, `127.0.0.1`, `::1`, or a name without a dot (a container name). Task 7 reuses it.
- [ ] **Step 4: Wire it.** `server.ts` uses SMTP when the URL is set, and closes the mailer after the dispatcher stops. Delete the "no real mail transport" warning.
- [ ] **Step 5: Run.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(api): deliver mail over SMTP with stable message ids`

---

### Task 5: Fair use of a small mail budget

The free plan sends 100 mails a day for everyone. One workspace importing staff must not stop others from signing up or resetting a password.

**Files:**
- Modify: `api/src/platform/email-dispatcher.ts`, `api/src/config/env.ts`, `api/.env.example`
- Test: `api/test/email-outbox.test.ts`, `api/test/config.test.ts`

**Interfaces:**
- Produces: `env.MAIL_DAILY_RESERVE: number` (default 0): sends per UTC day that only sign-in mail may use. Sign-in mail is `verify_email`, `reset` and `workspace_list`. Bulk mail is `invite` and `inactivity_warning`.

- [ ] **Step 1: Write the failing tests**

```ts
it('sign-in mail goes out before older bulk mail', async () => {
  // 25 invites queued at 09:00, one reset at 09:01, one pass at 09:02 (batch of 20)
  expect(sent[0].kind).toBe('reset');
});
it('bulk mail stops at the cap minus the reserve; sign-in mail may use the rest', async () => {
  // MAIL_DAILY_CAP_GLOBAL 5, MAIL_DAILY_RESERVE 2; 6 invites from two workspaces, then 3 resets
  expect(sentKinds).toEqual(['invite', 'invite', 'invite', 'reset', 'reset']);
  expect(pending).toBe(4);   // held to the next UTC day, never dropped
});
it('an older link that a newer mail replaced is suppressed, not sent', async () => {
  // Two resets for one person while the cap held the first; the next day only the newer goes out.
  expect(statuses).toEqual({ older: 'suppressed', newer: 'sent' });
});
it('the same address in two workspaces keeps both mails', async () => { expect(sent).toHaveLength(2); });
it('MAIL_DAILY_RESERVE must be below MAIL_DAILY_CAP_GLOBAL', () => { /* loadEnv throws naming it */ });
```

- [ ] **Step 2: Run.** `npm test -w api -- email-outbox config`. Expected: FAIL.
- [ ] **Step 3: Implement** in the due-rows query and the cap check. A row is replaced when a strictly newer row (`created_at`) exists with the same `org_id`, `to_address` and `kind`, for `verify_email`, `reset` and `invite` only. Issuing a new token already cancels the old one, so the old link is dead. The app role cannot read the outbox, so this belongs in the dispatcher. The per-workspace cap still applies to every kind (spec §6.3).
- [ ] **Step 4: Run.** Expected: PASS, existing outbox tests unchanged.
- [ ] **Step 5: Commit** `feat(api): keep part of the daily mail budget for sign-in mail`

---

### Task 6: Background work that lets the database sleep

Neon's free plan gives 100 CU-hours a month: 400 hours awake at the smallest size (0.25 CU). It sleeps after 5 idle minutes. The mail dispatcher asks every 5 seconds and the announcement job every minute, so the database would never sleep and would be suspended around day 17 of each month.

**Files:**
- Create: `api/src/lib/wakeable-loop.ts`
- Modify: `api/src/platform/email-dispatcher.ts`, `api/src/platform/scheduled-announcements.ts`, `api/src/app.ts`, `api/src/server.ts`, `api/src/config/env.ts`, `api/.env.example`
- Test: `api/test/wakeable-loop.test.ts`, `api/test/email-outbox.test.ts`, `api/test/scheduled-announcements.test.ts`, `api/test/on-write.test.ts`

**Interfaces:**
- Produces:

```ts
export interface WakeableLoop { start(): void; wake(): void; stop(): Promise<void> }
export function createWakeableLoop(opts: {
  /** One pass. Resolves to when the next work falls due, or null when nothing is waiting. */
  run: () => Promise<Date | null>;
  clock: Clock; logger: Logger; name: string;
  activeMs: number;   // soonest gap between passes
  idleMs: number;     // longest gap between passes
}): WakeableLoop;

// EmailDispatcher gains wake(): void; start/stop/runOnce stay.
export function createAnnouncementLoop(deps: Deps & { clock: Clock; env: Env }): WakeableLoop;
// AppDeps gains: onWrite?: () => void
```

- `BACKGROUND_IDLE_INTERVAL_MS`: default `3_600_000`, minimum `60_000`.
- `activeMs` is `MAIL_DISPATCH_INTERVAL_MS` for mail and `SCHEDULED_POSTS_INTERVAL_MS` for announcements.
- `onWrite` runs when a POST, PUT, PATCH or DELETE response finishes with a status below 500. The database is awake then anyway, so the extra pass costs nothing.

- [ ] **Step 1: Write the failing loop tests** (fake timers, a fake clock)

```ts
it('runs once at start, then waits idleMs when nothing is due', …);
it('sleeps until the due time, but never less than activeMs nor more than idleMs', …);
it('wake runs a pass within activeMs, and many wakes make one pass', …);
it('a wake during a pass causes exactly one more pass', …);
it('passes never overlap, and stop waits for the one in flight', …);
it('a pass that throws is logged and tried again after idleMs, or on a wake', …);
```

- [ ] **Step 2: Write the failing behaviour tests** (Review Focus 3)

```ts
it('a day with no traffic makes at most 25 mail passes', …);                 // 24 hours of fake time
it('mail queued by a request goes out within 5 seconds of its response', …); // createApp with onWrite → dispatcher.wake
it('mail held for tomorrow does not keep the loop awake', …);                // next pass after idleMs, not activeMs
it('an announcement scheduled 20 minutes ahead is delivered at its time', …);
it('an announcement that keeps failing is retried every 15 minutes, not every minute', …);
it('GET requests and 5xx answers do not call onWrite', …);
```

- [ ] **Step 3: Run.** `npm test -w api -- wakeable-loop email-outbox scheduled-announcements on-write`. Expected: FAIL.
- [ ] **Step 4: Implement.** Mail's next due time is `min(send_after)` over pending rows; announcements use `min(published_at)` over published, un-notified ones. An announcement pass that delivers nothing while some are overdue returns now + 15 minutes. The clean-up runner stays hourly and calls both `wake()`s after a pass that changed something, because the inactivity job queues mail. Replace the old test "start runs passes on the interval…" with the loop tests.
- [ ] **Step 5: Run.** Expected: PASS, full API suite green.
- [ ] **Step 6: Commit** `feat(api): let an idle database sleep between background passes`

---

### Task 7: Production refuses unsafe settings

**Files:**
- Create: `api/src/middleware/edge-guard.ts`, `api/src/db/role-check.ts`
- Modify: `api/src/app.ts`, `api/src/server.ts`, `api/src/lib/logger.ts`, `api/src/config/env.ts`, `api/scripts/role-setup.ts`, `api/.env.example`
- Test: `api/test/edge-guard.test.ts`, `api/test/role-check.test.ts`, `api/test/config.test.ts`, `api/test/request-log.test.ts`, `api/test/db-roles.test.ts`

**Interfaces:**
- Consumes: `isLocalHost` (Task 4), all variables from Tasks 1 and 3–6.
- Produces:

```ts
/** Refuses requests that did not come through the edge proxy, and takes the client address from it. */
export function createEdgeGuard(secret: string): RequestHandler;
export const EDGE_SECRET_HEADER = 'x-edge-secret';
export const EDGE_CLIENT_IP_HEADER = 'x-edge-client-ip';
/** Throws unless the pool's role is `expected` and neither a superuser nor BYPASSRLS. */
export async function assertRestrictedRole(q: Queryable, expected: 'staffhub_app' | 'staffhub_platform'): Promise<void>;
```

- `EDGE_PROXY_SECRET`: optional, at least 32 characters. When set, the guard is mounted right after `/health`.

- [ ] **Step 1: Write the failing guard tests** (Review Focus 2)

```ts
it('403 FORBIDDEN without the secret or with a wrong one, for /api, /files, /docs and /openapi.json', …);
it('/health answers without the secret', …);
it('sign-in limits count the address from the proxy, whatever X-Forwarded-For says', async () => {
  // LOGIN_IP_RATE_LIMIT_PER_MINUTE: 3; one x-edge-client-ip, a new X-Forwarded-For each time
  expect(statuses).toEqual([401, 401, 401, 429]);
});
it('two addresses from the proxy have separate limits', …);
it('a client address that is not an IP address is ignored in favour of the socket address', …);
it('request logs never contain the edge secret, the Authorization header or cookies', …);
```

- [ ] **Step 2: Write the failing role tests** (Review Focus 1)

```ts
it('accepts staffhub_app and staffhub_platform', …);
it('rejects the migration owner, naming the variable to fix', async () => {
  await expect(assertRestrictedRole(ownerPool, 'staffhub_app')).rejects.toThrow(/DATABASE_URL must connect as staffhub_app/);
});
it('rejects a role of the right name that can bypass row-level security', …);  // stubbed query result
it('db:roles refuses an existing role with REPLICATION', …);
```

Setting up roles and migrations as an owner that is not a superuser is proved by the `Stack` job (Task 10). It needs a fresh server, because these roles already exist on the test one.

- [ ] **Step 3: Write the failing config tests**, on a `productionEnv()` helper that holds one complete valid production environment. Each row alone must make `loadEnv` throw and name the variable:

| Change to a valid production environment | Named |
|---|---|
| `EDGE_PROXY_SECRET` missing | `EDGE_PROXY_SECRET` |
| `MAIL_SMTP_URL` missing | `MAIL_SMTP_URL` |
| `MAIL_FROM` left at its `.test` default | `MAIL_FROM` |
| `STORAGE_DRIVER=local` | `STORAGE_DRIVER` |
| `PRODUCT_NAME` missing | `PRODUCT_NAME` |
| `DATABASE_URL` or `PLATFORM_DATABASE_URL` on a remote host without `sslmode=verify-full` | that variable |
| `APP_WEB_URL` not https on a remote host | `APP_WEB_URL` |
| `PUBLIC_API_URL` on another origin than `APP_WEB_URL` | `PUBLIC_API_URL` |
| `COOKIE_SECURE=false` | `COOKIE_SECURE` |

- [ ] **Step 4: Run.** `npm test -w api -- edge-guard role-check config request-log db-roles`. Expected: FAIL.
- [ ] **Step 5: Implement.** Compare the secret with `timingSafeEqual` over SHA-256 digests. When it matches, define `req.ip` from the header if `net.isIP` accepts it, and delete both headers from `req.headers`. `server.ts` runs both role checks before `listen`, in every environment.
- [ ] **Step 6: Run.** Expected: PASS.
- [ ] **Step 7: Commit** `feat(api): refuse unsafe production settings and direct callers`

Ruling: the verify-email limiter stays per IP. Its tokens carry 256 random bits, so a per-token limit adds nothing once the address is trustworthy.

---

### Task 8: The edge Worker and the portal's headers

**Files:**
- Create: `web/edge/worker.ts`, `web/wrangler.jsonc`, `web/public/_headers`, `web/public/theme.js`
- Modify: `web/index.html`, `web/src/deploy.test.ts`, `web/package.json`, `web/tsconfig.json`
- Delete: `web/vercel.json`
- Test: `web/edge/worker.test.ts`, `web/src/deploy.test.ts`

**Interfaces:**
- Consumes: the two header names from Task 7.
- Produces:

```ts
export interface EdgeEnv { API_ORIGIN: string; EDGE_PROXY_SECRET: string }
export default { fetch(request: Request, env: EdgeEnv): Promise<Response> };
```

`wrangler.jsonc`: `main: "edge/worker.ts"`; assets from `./dist`, `not_found_handling: "single-page-application"`, `run_worker_first: ["/api/*", "/files/*", "/health"]`. Static files stay outside the Worker's 100,000 requests a day.

`_headers`: rules for one path are joined with commas, so a later rule must remove the policy (`! Content-Security-Policy`) before setting its own.

| Path | Policy differences |
|---|---|
| `/*` | today's policy and headers, plus `X-Robots-Tag: noindex` |
| `/m/*` | `frame-src 'self'`; no Turnstile |
| `/m/app/*` | `script-src 'self' 'wasm-unsafe-eval'`; `style-src 'self' 'unsafe-inline'`; `connect-src` and `font-src` `'self' https://fonts.gstatic.com`; `frame-src 'self'`; `frame-ancestors 'self'` |
| `/mobile/bot-check` | today's policy with `frame-ancestors 'self'` |

- [ ] **Step 1: Write the failing Worker tests** with a stubbed `fetch`

```ts
it('forwards method, path, query, body and cookies to the API origin', …);
it('sets the secret and the client address, replacing any the visitor sent', async () => {
  // visitor sends x-edge-secret: guess and x-edge-client-ip: 1.2.3.4; CF-Connecting-IP is 203.0.113.9
  expect(sent.headers.get('x-edge-secret')).toBe(env.EDGE_PROXY_SECRET);
  expect(sent.headers.get('x-edge-client-ip')).toBe('203.0.113.9');
});
it('without CF-Connecting-IP no client address header is sent', …);
it('passes both Set-Cookie headers and a 304 back unchanged', …);
it('never follows a redirect or caches an answer', () => { /* redirect: 'manual', cache: 'no-store' */ });
it('an unreachable API answers 503 application/problem+json with code SERVICE_UNAVAILABLE', …);
```

- [ ] **Step 2: Write the failing header tests** in `deploy.test.ts`. Move the existing assertions from `vercel.json` to `_headers` through a small parser that applies Cloudflare's rules (byte order of patterns, comma joining, `! ` removal). Add one test per table row, and:

```ts
it('index.html has no inline script, which the policy would block', () => {
  expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
});
```

- [ ] **Step 3: Run.** `npm test -w web`. Expected: FAIL.
- [ ] **Step 4: Implement.** `theme.js` holds today's inline script and loads from `<head>` as a normal blocking script, so it still runs before first paint. Exclude nothing from lint or typecheck; the Worker gets its own `tsconfig` types if they clash with the DOM's.
- [ ] **Step 5: Run it for real, without an account.** Build, then `npx wrangler dev --port 8787` against the local API. With `curl -sI`, check each path in the table and that `/api/v1/organization` answers 401 from the API. Expected: one policy per response, never two joined by a comma. If `_headers` does not apply to `/mobile/bot-check` (a fallback page, not a file), add that path to `run_worker_first` and set its headers in the Worker.
- [ ] **Step 6: Commit** `feat(web): serve the portal and proxy the API from one edge worker`

---

### Task 9: The phone demo at `/m/`

**Files:**
- Create: `web/m/index.html`, `web/m/phone.css`, `web/scripts/build-phone-demo.mjs`
- Modify: `web/vite.config.ts` (second page), `mobile/lib/core/config/app_config.dart`, `mobile/lib/app/router.dart`, `mobile/lib/features/auth/ui/welcome_screen.dart`, `mobile/lib/l10n/app_en.arb`, `mobile/web/index.html`, `mobile/web/manifest.json`
- Test: `mobile/test/features/auth/demo_only_test.dart`, `web/src/deploy.test.ts`

**Interfaces:**
- Consumes: `AppConfig.productName` (Task 1), `_headers` (Task 8).
- Produces: `AppConfig.demoOnly: bool`, from `DEMO_ONLY` (default false). `node web/scripts/build-phone-demo.mjs` builds Flutter for the web and copies it to `web/dist/m/app/`.

`/m/` is a small static page: a phone outline around an iframe of `/m/app/`. Below 600 px wide the outline disappears and the app fills the screen. Copy:
- Title: "{product} on your phone"
- Text: "This is the Android app, running in your browser. It opens demo workspaces only."
- Link: "Open the web portal" → `/`

- [ ] **Step 1: Write the failing mobile tests**

```dart
testWidgets('demo-only welcome offers the demo and nothing else', (tester) async {
  expect(find.text(l10n.actionTryDemo), findsOneWidget);
  expect(find.text(l10n.actionEnterWorkspace), findsNothing);
  expect(find.text(l10n.actionCreateWorkspace), findsNothing);
});
testWidgets('demo-only sends /workspace and /login back to welcome', …);
testWidgets('the normal build still offers all three', …);
```

- [ ] **Step 2: Run, implement, run.** The router's existing redirect gains the rule. Expected: the mobile gate passes.
- [ ] **Step 3: Write the build script.** Command: `flutter build web --release --base-href /m/app/ --no-web-resources-cdn` with `--dart-define` for `API_URL` and `PORTAL_URL` (both the portal's origin), `PRODUCT_NAME` and `DEMO_ONLY=true`. It fails if a file is over 25 MiB, the host's limit for one asset. It replaces the product name in the copied `index.html` and `manifest.json`.
- [ ] **Step 4: Check it in a browser** through `wrangler dev`. Open `/m/`, press Try a demo, pass the bot check, reach Home, open a post with a cover image. Expected: no policy violation in the console, at 1280 px and at 390 px.
- [ ] **Step 5: Commit** `feat: show the mobile app in a phone frame on the portal`

---

### Task 10: The API image, and the whole stack in CI

**Files:**
- Create: `api/Dockerfile`, `.dockerignore`, `api/src/cli/create-operator.ts`, `deploy/stack.compose.yml`, `deploy/stack-init.sql`, `scripts/smoke.mjs`, `web/playwright.stack.config.ts`, `web/e2e-stack/live.spec.ts`
- Modify: `api/package.json`, `.github/workflows/ci.yml`
- Delete: `api/scripts/create-operator.ts`

**Interfaces:**
- Produces:
  - image: context is the repository root; `CMD ["node", "dist/server.js"]`; listens on `PORT`.
  - `node dist/cli/create-operator.js --email <address>` inside the image.
  - `node scripts/smoke.mjs <public-origin> [--api-origin <url>]`: prints one line per check, exits 1 if any fails.

- [ ] **Step 1: Write the image.** `node:22-bookworm-slim`, two stages, `npm ci --omit=dev -w api` in the second, `USER node`, `NODE_OPTIONS=--max-old-space-size=384` for a 512 MB host. `.dockerignore` excludes `.env*`, `node_modules`, `mobile`, `docs`, `.git`.
- [ ] **Step 2: Write the smoke script.** Checks, all read-only or harmless:
  - `/health` is 200 with `db: "up"`;
  - `/` and `/w/any/login` are 200 HTML with exactly one policy, HSTS and `noindex`;
  - `/m/` and `/m/app/` are 200;
  - `/robots.txt` disallows `/`;
  - `/api/v1/organization` is 401 problem+json;
  - a made-up `/files/` link is 403;
  - with `--api-origin`: `/api/v1/organization` there is 403, and `/health` is 200.
- [ ] **Step 3: Write the stack.** Compose starts Postgres 18, S3Mock, Mailpit and the API image with `NODE_ENV=production`. `stack-init.sql` creates `staffhub_owner` (`LOGIN CREATEROLE`, not a superuser) and a database it owns, like the production host. The job runs `db:roles` twice (the second run must succeed as well), `db:migrate`, the image, the web and phone builds, `wrangler dev`, the smoke script, then Playwright. It uses Cloudflare's published always-pass Turnstile test keys.
- [ ] **Step 4: Write the stack test** (Review Focus 5). Every page fails the test on a `securitypolicyviolation` event or a console error.

```ts
test('sign-up mail arrives, its link opens the workspace, and an uploaded logo is shown', …);  // reads Mailpit's API
test('a demo opens, and a document downloads with its own name', …);
test('the phone demo opens a demo workspace inside its frame', …);
test('a dark-theme visit is dark at first paint', …);   // data-theme is set before #root has children
test('the refresh cookie is Secure, HttpOnly and limited to this host', …);
```

- [ ] **Step 5: Add the `Stack` job to CI** (20-minute limit). Expected: green. To prove it can fail, push once with `EDGE_PROXY_SECRET` different on each side, see it red, and revert.
- [ ] **Step 6: Measure one sandbox.** With a one-off Node script, create 10 sandboxes in the local **test** database and compare `pg_database_size` before and after. Record the size per sandbox in the runbook, and set production's `SANDBOX_MAX_LIVE` to 400 MB divided by it, at most 200. Neon's free database stops accepting writes at 1 GB.
- [ ] **Step 7: Commit** `ci: run the production image, edge and mail as one stack`

---

### Task 11: The deploy workflow and the runbook

**Files:**
- Create: `.github/workflows/deploy.yml`, `docs/deploy/runbook.md`

**Interfaces:**
- Consumes: the image, `scripts/smoke.mjs` and `SANDBOX_MAX_LIVE` (Task 10), `web/wrangler.jsonc` (Task 8).

- [ ] **Step 1: Write the workflow.** `workflow_dispatch` only, `main` only, one run at a time, environment `production`, `permissions: contents: read, checks: read`. Steps in order; each stops the rest on failure:
  1. The commit's CI checks are all green.
  2. Build the web app and the phone demo, before anything changes in production.
  3. Build the image with `--platform linux/amd64 --provenance=false --sbom=false` and Docker (not OCI) media types. Heroku's registry accepts only the older Docker manifest.
  4. `db:roles`, then `db:migrate`, with the owner's URL. Only this job ever holds it; the API host never does.
  5. Push and release the image, then wait up to 2 minutes for `/health` on the API host.
  6. `wrangler deploy`.
  7. The smoke script, with `--api-origin`.
- [ ] **Step 2: Lint it.** `docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest`. Expected: no findings. No secret appears on a command line; each goes through `env:`.
- [ ] **Step 3: Write the runbook.** Sections:
  - **Accounts and settings**, provider by provider, in the order of Task 15.
  - **Every variable**, where it is stored and who can see it. Production values that differ from the defaults:

    | Variable | Value |
    |---|---|
    | `MAIL_DAILY_CAP_GLOBAL` | 95 (31 days stay under 3,000) |
    | `MAIL_DAILY_CAP_PER_WORKSPACE` | 40 |
    | `MAIL_DAILY_RESERVE` | 30 |
    | `MAIL_IDEMPOTENCY_HEADER` | `Resend-Idempotency-Key` |
    | `STORAGE_DRIVER` | `s3` |
    | `CORS_ORIGINS` | empty: the portal and the demo share the API's origin, and the Android app sends none |
    | `PUBLIC_API_URL`, `APP_WEB_URL` | `https://app.<domain>` |
    | `SANDBOX_MAX_LIVE` | from Task 10 |

  - **Deploying**, and what a failed step leaves behind.
  - **Rolling back**: release the previous image and Worker version. Migrations are not reversed, so each must work with the release before it.
  - **Restoring the database** within Neon's 6 hours.
  - **Rotating each secret**, including the edge secret (a minute of 403s between the two sides).
  - **Creating an operator** with `heroku run`, typed by the owner in their own terminal.
  - **Limits to watch**: Neon hours and storage, R2 size, mail per day. No uptime monitor may call `/health` more often than hourly, because it wakes the database.
  - **Moving to another host**: what to point where.
- [ ] **Step 4: Commit** `ci: deploy by hand from main, with a runbook`

---

### Task 12: The privacy page

Play needs a public privacy policy before the closed test. Plan 14's public website will link to this page or take it over.

**Files:**
- Create: `web/src/features/legal/PrivacyPage.tsx`
- Modify: `web/src/app/router.tsx`, `web/src/components/layout/public-layout.tsx` (footer link), the sign-up page, `mobile/lib/features/auth/ui/welcome_screen.dart`, `mobile/lib/features/profile/ui/profile_screen.dart`, `mobile/lib/l10n/app_en.arb`
- Test: `web/src/features/legal/PrivacyPage.test.tsx`, `mobile/test/features/profile/privacy_link_test.dart`

**Interfaces:**
- Consumes: `productName`, `contactEmail` (Task 1). Produces: the public route `/privacy`.

Every statement must be true of the code. Read the code for each before writing it:

| Section | Must say |
|---|---|
| Who runs it | A free service run by one person, with the contact address. Not a company |
| What is stored | Account and profile fields; leave, tickets, comments, posts and files people add; sign-in sessions; IP addresses and the audit log |
| Who sees it | People in the same workspace, by role. The operator sees workspace names, counts and dates, never content, as spec §9 says |
| Who processes it | Heroku, Neon, Cloudflare and Resend, and what each holds. The phone demo loads fonts from Google |
| How long | Unverified workspaces 7 days; demos 24 hours; idle workspaces 180 days, then a warning, then 30 more; deleted workspaces 7 days of grace; records of sent mail 30 days; database history 6 hours |
| Deleting | An employee's personal fields become "Deleted user" and their work records stay; how to delete in the app, on the web and at `/delete-account` |
| Not done | No ads, no analytics, no selling of data |

- [ ] **Step 1: Write the failing tests**

```ts
it('/privacy is public and shows the product name and the contact address', …);
it('states the same periods the code uses', () => {
  // text contains each number exported by api/src/lib/lifecycle-policy.ts, read from the file
});
it('makes no absolute promise', () => {
  expect(text).not.toMatch(/completely|100%|never leaves|totally secure/i);
});
it('every public page and the sign-up form link to it', …);
```

```dart
testWidgets('Welcome and Profile open the privacy page on the portal', (tester) async {
  expect(launcher.opened, [Uri.parse('https://portal.example/privacy')]);
});
```

- [ ] **Step 2: Run, implement, run.** Expected: FAIL, then PASS on web and mobile. Update the goldens that show the new link, and look at each one.
- [ ] **Step 3: Check `/delete-account`** against Play's rule: it names the product as the listing will, and shows how to ask for deletion without installing the app. Fix the copy if not.
- [ ] **Step 4: Commit** `feat: publish a privacy page and link it from both clients`

---

### Task 13: Android release identity

**Files:**
- Create: `mobile/config/release.json`, `mobile/tool/check_release.dart`, `mobile/tool/check_permissions.dart`, `mobile/android/expected-permissions.txt`, `mobile/tool/icon/icon.svg`, `mobile/tool/icon/render.mjs`
- Modify: `mobile/android/app/build.gradle.kts`, `mobile/android/app/src/main/AndroidManifest.xml`, launcher icons, `mobile/web/icons/*`, `mobile/README.md`
- Test: `mobile/test/tool/check_release_test.dart`, `mobile/test/tool/check_permissions_test.dart`

**Interfaces:**
- Produces:
  - `config/release.json` with `PRODUCT_NAME`, `APPLICATION_ID`, `API_URL`, `PORTAL_URL`, used through `--dart-define-from-file`. Until Task 15 it holds `StaffHub`, `com.staffhub.mobile` and `https://app.example.com`.
  - `List<String> releaseProblems({required Map<String, Object?> config, required String pubspecVersion, required String? tag})`
  - `PermissionDiff diffPermissions({required String mergedManifestXml, required String expected})` with `added` and `missing`.

- [ ] **Step 1: Write the failing tests**

```dart
test('a release needs a chosen name, a chosen id, https addresses and a matching tag', () {
  expect(releaseProblems(config: placeholders, pubspecVersion: '1.0.0+1', tag: 'v1.0.1'), [
    'PRODUCT_NAME is still "StaffHub"',
    'APPLICATION_ID still contains "staffhub"',
    'API_URL is a placeholder',
    'PORTAL_URL is a placeholder',
    'tag v1.0.1 does not match version 1.0.0',
  ]);
  expect(releaseProblems(config: chosen, pubspecVersion: '1.0.0+1', tag: 'v1.0.0'), isEmpty);
});
test('a permission a plugin adds is reported, and so is one that disappears', …);
```

- [ ] **Step 2: Run, implement, run.** `flutter test test/tool`. Expected: FAIL, then PASS.
- [ ] **Step 3: Gradle.** Decode Flutter's `dart-defines` property to set `applicationId` and the manifest label (`${appLabel}`), with today's values as defaults, so development builds do not change. Release signing reads `android/key.properties`. Without that file a release build is **unsigned**; it never falls back to the debug key. `namespace` stays `com.staffhub.mobile`. Set `android:allowBackup="false"`: a restored backup would hold a session whose key stayed on the old phone.
- [ ] **Step 4: Icon.** One simple mark without letters, so it survives the name change, in the primary colour from `design/tokens.json`. `render.mjs` draws the PNG sizes with the Chromium that Playwright already installs: adaptive foreground, background and monochrome layers, the web icons, and a 512 px Play icon. Look at it as a circle and as a rounded square.
- [ ] **Step 5: Build once locally.** `flutter build appbundle --release --dart-define-from-file=config/release.json --obfuscate --split-debug-info=build/symbols/1.0.0+1`. Write the merged release manifest's permissions to `expected-permissions.txt` and explain each in a comment. Expected: `INTERNET`, plus only entries whose source plugin is named.
- [ ] **Step 6: Commit** `feat(mobile): give release builds their own identity, signing and icon`

---

### Task 14: The Android release workflow and Play documents

**Files:**
- Create: `.github/workflows/release-mobile.yml`, `docs/play/listing.md`, `docs/play/data-safety.md`, `docs/play/closed-test.md`

**Interfaces:**
- Consumes: `releaseProblems`, `diffPermissions`, `config/release.json` (Task 13).

- [ ] **Step 1: Write the workflow.**
  - Runs on `v*` tags, and by hand as a dry run that builds unsigned and publishes nothing.
  - Environment `mobile-release` holds `UPLOAD_KEYSTORE_BASE64`, `UPLOAD_KEYSTORE_PASSWORD`, `UPLOAD_KEY_ALIAS` and `UPLOAD_KEY_PASSWORD`. The keystore is written to the runner's temporary folder and removed in an `always()` step.
  - Order: `check_release.dart` with the tag; format, analyze, test; the AAB and an APK, obfuscated with symbols; `check_permissions.dart` on the merged manifest; the target API level is at least 36; `apksigner verify` shows the upload certificate and not the debug one; size recorded in the run summary.
  - A tag run then creates a GitHub Release with the APK, its SHA-256, the AAB and the zipped symbols. The owner uploads the AAB to Play by hand.
- [ ] **Step 2: Prove it.** `actionlint` is clean, and a dry run on the branch is green. Expected: `check_release.dart` lists the placeholders as warnings in a dry run and would fail a tag run.
- [ ] **Step 3: Write `data-safety.md`.** One row per Play data type: collected or not, why, optional or required, encrypted in transit, deletable, and the code or table that proves it. Check it against `pubspec.lock` for any SDK that sends data.
- [ ] **Step 4: Write `listing.md`.** Short description (80 characters at most), full description with no claim the app cannot back, category Business, contact, the privacy and deletion addresses, content-rating answers, and "App access: press Try a demo; no login needed". List the images the listing needs: 512 px icon, 1024×500 feature graphic, 4 phone screenshots from the emulator showing invented people only. Plan 14 polishes them.
- [ ] **Step 5: Write `closed-test.md`.** An invitation for testers; a task a day for 14 days that touches every feature; a feedback log; and the three question groups Google asks for production access (the closed test, the app, readiness), to be filled in from the log.
- [ ] **Step 6: Note for the README** that the GitHub APK and the Play app are signed by different keys, so neither can update the other.
- [ ] **Step 7: Commit** `ci(mobile): build signed releases from version tags`

---

## Checks before the PR

- [ ] Every command in Global Constraints passes, and CI is green, including `Stack`.
- [ ] `git grep -nE "API_ORIGIN|vercel"` finds only the Worker, its config, the workflow and the docs.
- [ ] `git log -p main..HEAD` holds no secret, private address or real person's data.
- [ ] Each Review Focus line has a named test that was seen failing first.

---

### Task 15: Go live (with the owner, after the PR is merged)

Nothing here runs without the owner. **Owner** steps involve accounts, payment, passwords or terms. **Together** steps are run or checked by the implementer after the owner agrees to that step.

**A. Name and domain**
- [ ] Owner: choose the name after searching Play, the web, USPTO, WIPO and domain availability (spec §12).
- [ ] Owner: register the domain. The Student Pack lists free first-year domains; note the renewal price.
- [ ] Together: a small PR sets `mobile/config/release.json`. The application id is the domain reversed plus `.app`. **It can never change after the first Play upload.**

**B. Services**
- [ ] Owner: Cloudflare account; add the domain; create a private R2 bucket and a token limited to it; create a Turnstile widget for `app.<domain>`; set a billing alert.
- [ ] Owner: Neon project, Postgres 18, `aws-us-east-1`. Choose random passwords for the two application roles, at least 32 characters.
- [ ] Owner: Resend; verify the domain; add its SPF and DKIM records, and DMARC with `p=none`; turn off open and click tracking.
- [ ] Owner: Heroku with the Student Pack credit; one app in the US, container stack, one Basic dyno; a spending alert if offered.
- [ ] Owner: store the secrets in Heroku and in the GitHub `production` environment, following the runbook. Make themself the required reviewer.

**C. First deploy**
- [ ] Together: run the deploy workflow. Expected: the smoke script passes.
- [ ] Together: sign up a real workspace, receive the mail, invite a second address, and upload a logo and a document. In the mail's headers, SPF, DKIM and DMARC all read `pass`. Expected: no message in spam at Gmail and Outlook.
- [ ] Together: check the client address by failing sign-in from two networks. Limits are separate, and the audit log shows the real addresses.
- [ ] Owner: create the operator account in their own terminal and add it to an authenticator app.
- [ ] Together: 24 hours later, Neon shows the database asleep most of the night, and Heroku shows no restarts for memory.
- [ ] Together: after a week of clean mail, change DMARC to `p=quarantine`.
- [ ] Together, once the owner agrees: protect `main` so that API, Web, End-to-end, Mobile and Stack must pass.

**D. Closed test** (start as soon as C passes: the 14 days are the longest wait)
- [ ] Owner: Play Console account and identity checks. These can take days, so start them during step A.
- [ ] Owner: create the upload key with the runbook's `keytool` command, keep two offline copies, and store it in the `mobile-release` environment. Accept Play App Signing.
- [ ] Together: tag `v1.0.0`; download the APK; install it on a real phone; force-stop and reopen; sign in, open a demo, upload a file, reset a password.
- [ ] Owner: fill in the listing, Data safety, content rating and app access from `docs/play/`, and upload the AAB to the closed track.
- [ ] Owner: invite the testers. At least 12 must stay opted in for 14 days in a row. Someone who leaves and returns starts again.
- [ ] Together: fix what they report. Each new build gets a higher build number.

**E. Production access**
- [ ] Owner: apply, with answers from `closed-test.md`. Google says review usually takes seven days or less.
- [ ] Together: release to 20% first. Halt if fewer than 99% of sessions are crash-free in Play Console, or on any report of one workspace seeing another's data. Go to 100% after 3 clean days.

**Exit:** the portal and the phone demo work on the public domain, a stranger can sign up and receive mail, and the closed test has started. Production access follows on Google's schedule and does not block Plan 14.

---

## Not in this plan

- The public website, Search Console, polished listing images, architecture docs and README: Plan 14.
- A sweep for orphaned files, idempotency keys on creates, and the other minor review findings from Plans 5–12.
- Database backups beyond Neon's own history, error-tracking services, and running more than one API instance.
- iOS.
- Removing the migration owner's membership of `staffhub_app`. The owner can change any policy anyway, so it would protect nothing.

## Sources for the hosting facts (read 2026-12-26)

Check them again at Task 15.
- Heroku: [student offer](https://www.heroku.com/github-students/), [pricing](https://www.heroku.com/pricing/), [container registry](https://devcenter.heroku.com/articles/container-registry-and-runtime)
- Neon: [plans](https://neon.com/docs/introduction/plans), [roles](https://neon.com/docs/manage/roles)
- Cloudflare: [R2 pricing](https://developers.cloudflare.com/r2/pricing/), [R2 setup](https://developers.cloudflare.com/r2/get-started/), [asset headers](https://developers.cloudflare.com/workers/static-assets/headers/), [Worker limits](https://developers.cloudflare.com/workers/platform/limits/)
- Resend: [SMTP](https://resend.com/docs/send-with-smtp), [quotas](https://resend.com/docs/knowledge-base/account-quotas-and-limits)
- Render: [free services block SMTP](https://render.com/changelog/free-web-services-will-no-longer-allow-outbound-traffic-to-smtp-ports)
- Google Play: [testing rule](https://support.google.com/googleplay/android-developer/answer/14151465), [target API level](https://support.google.com/googleplay/android-developer/answer/11926878), [account deletion](https://support.google.com/googleplay/android-developer/answer/13327111)
