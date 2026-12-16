# Plan 10: Web Admin Panel, Owner Settings and Operator Console Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every workspace's admins and owner a complete admin panel in the web portal, give the platform operator a console, and prove the main flows end to end. The admin panel covers:
- the dashboard with charts;
- users, including the CSV invite import;
- departments, the post editor and leave setup;
- the ticket queue, the documents admin and the audit log;
- owner settings: logo, ownership transfer, deleting the workspace and cancelling a deletion.

It also closes the Plan 09 review's minors.

**Architecture:**
- **API:** three small additions in `api/`, each with routes, OpenAPI, tests and a contract fixture:
  - a read-only admin audit log;
  - the organisation logo;
  - an all-or-nothing invite import.
- **Admin pages:** in the existing `web/` app under `/w/:slug/admin/…`, behind `RequireAdmin`. They are feature-first like Plan 09 (`src/features/admin-<area>/…`) and reuse its client, session, query keys and components. Admin tables use TanStack Table with server-side paging kept in the URL. Charts use Recharts, each with an equivalent data table for screen readers.
- **Operator console:** at `/operator/…` with its own small client. The bearer token lives in memory only, because the API has no operator refresh.
- **End-to-end tests:** Playwright drives the real API and the web dev server through "Try a demo", so it needs no seeded passwords. They run in a new CI job.

**Tech Stack:**
- Plan 09's stack (React 19, Vite 8, TanStack Query 5, React Router 8, react-hook-form + zod 4, Tailwind 4, radix-ui, MSW 3, Vitest).
- New: `@tanstack/react-table` 8, `recharts` 3 and `@playwright/test` (Chromium only).
- API: Express, zod, Jest + Supertest, as before.

**Spec:**
- `docs/superpowers/specs/2026-12-02-staffhub-design.md`:
  - §7.1–§7.7 (the admin side of each feature);
  - §7.7 audit log and admin dashboard;
  - §7.8 (the admin panel row);
  - §10 web portal design: `/admin` behind a role guard, TanStack Table, Recharts, Playwright smoke.
- As amended by `docs/superpowers/specs/2026-12-05-multi-organisation-design.md`:
  - §6.2 roles: only the owner transfers or deletes;
  - §6.3 limits: 50 users, 100 invitations a day, 500 MB;
  - §6.5 workspace deletion with a 7-day grace period the owner can cancel;
  - §9 operator console;
  - §10.1 the organisation logo in the shell;
  - §11 the "Old 07 → 10" row.
- Roadmap: `docs/superpowers/plans/2026-12-02-staffhub-roadmap.md` "Plan 07: Web admin panel and end-to-end tests" (now 10).

## Global Constraints

- Every Plan 09 Global Constraint still binds: `docs/superpowers/plans/2026-12-09-plan-09-web-foundation.md` § Global Constraints. That covers sessions, copy, status as icon plus label, accessibility, untrusted text, MSW mocks from contract fixtures, and commits under the user's account with no tool or AI attribution.
- **Roles** (multi-org §6.2): `/admin/*` is for `admin` and `owner`. The owner-only actions are transfer ownership, delete the workspace, cancel deletion and the logo. They are shown to admins as read-only, naming the owner. The server enforces every rule; the web only hides what would fail.
- **Admin URLs:** these exist exactly, under `/w/:slug`:
  - `/admin` (the dashboard);
  - `/admin/users`, `/admin/users/import`, `/admin/users/:userId`;
  - `/admin/departments`, `/admin/departments/:departmentId`;
  - `/admin/posts`, `/admin/posts/new`, `/admin/posts/:postId`, `/admin/posts/:postId/reads`;
  - `/admin/leave`, `/admin/leave/types`, `/admin/leave/holidays`, `/admin/leave/entitlements`;
  - `/admin/helpdesk`, `/admin/helpdesk/categories`;
  - `/admin/documents`;
  - `/admin/audit-log`;
  - `/admin/settings`.

  Operator URLs:
  - `/operator/login`, `/operator`;
  - `/operator/workspaces`, `/operator/workspaces/:id`;
  - `/operator/abuse-reports`, `/operator/audit-log`.
- **Lists:** every admin list's filters and page live in the URL (`?page=`, `?status=`, …), so reload and Back keep them. Deleting the last row on a later page moves to the page before it.
- **Destructive actions:** every delete, deactivation, suspension and transfer opens a Radix confirm dialog. The dialog names the thing and the consequence ("Delete the Finance folder? This can't be undone."). Buttons are disabled while the request is pending.
- **Limits** (multi-org §6.3), always shown with the API's message:
  - `USER_LIMIT_REACHED` (50 active users);
  - `INVITE_LIMIT_REACHED` (100 invitations a day);
  - `STORAGE_QUOTA_EXCEEDED` (500 MB);
  - `FILE_TOO_LARGE` (20 MB);
  - `UNSUPPORTED_FILE_TYPE`.

  Every new problem code the admin pages can meet gets an entry in `web/src/api/messages.ts`.
- **Query keys:** each admin area owns `['admin', '<area>', …]`. Each mutation invalidates the following:
  - its own area;
  - the employee-side keys it changes: `['posts']`, `['leave']`, `['tickets']`, `['ticket', id]`, `['documents']`, `['folders']`, `['directory']`, `['departments']`;
  - `['dashboard']` and `['admin', 'dashboard']`, whenever counts move.
- **Operator sessions:**
  - The operator token is held in memory only, never in storage, and is never sent to `/api/v1/` workspace routes.
  - A 401 from `/api/v1/operator/*` clears it and opens `/operator/login`, saying "Your operator session ended. Sign in again."
  - Operator pages show only the workspace metadata the API returns (spec §9: operators never read content).
- **API additions** follow `api/` conventions: zod schemas with `.meta({ id })`, OpenAPI registered, `recordAudit` in the same transaction, and RLS through `db.forOrg`. Each change runs `npm run openapi:export -w api`, then `npm run contracts:export -w api` for any new fixture, then `npm run api:types -w web`.

## Review Focus

1. **Reaching admin pages without the right role:**
   - An employee who types `/w/acme/admin/users` sees "This page is for admins." with a link home, and no `/api/v1/admin/*` request is sent.
   - An admin on `/admin/settings` sees the owner's name and no owner controls.
   - After transferring ownership, the former owner's screen loses the owner controls at once, without a reload.

   *Tests: Tasks 3 and 14.*
2. **A hostile or messy CSV file:**
   - The import must cope with a UTF-8 BOM, CRLF line endings, quoted commas, quoted newlines and doubled quotes, blank lines, extra columns, columns in a different order, the same email twice, an unknown department, a bad date, and more than 100 rows.
   - The preview marks each bad row with its reason. Nothing is sent while any row is bad.
   - If the server refuses (`EMAIL_TAKEN`, `USER_LIMIT_REACHED`), its message points at the row, and no one is invited.

   *Tests: Tasks 6 and 7.*
3. **Server refusals at the point of action:**
   - Each refusal shows the API's message next to the action, with the form still filled in. The refusals:
     - deleting a department that still has members (`DEPARTMENT_NOT_EMPTY`);
     - deleting a folder that isn't empty (`FOLDER_NOT_EMPTY`);
     - deleting a leave type that's in use (`LEAVE_TYPE_IN_USE`);
     - deleting a category that's in use (`TICKET_CATEGORY_IN_USE`);
     - demoting the last admin (`LAST_ADMIN`);
     - editing yourself (`CANNOT_MODIFY_SELF`);
     - uploading past the quota (`STORAGE_QUOTA_EXCEEDED`);
     - publishing an archived post (`POST_INVALID_TRANSITION`).
   - A double click sends one request.

   *Tests: Tasks 6, 8, 9, 10, 11 and 12.*
4. **Stale screens after an admin change:**
   - The following show the change without a reload: resolving a ticket in the queue, publishing a post, editing a department, inviting a user and uploading a document. They appear on the admin dashboard counts and on the employee-side page (`/helpdesk/tickets/:id`, the feed, the departments page, the directory, the document library).

   *Tests: Tasks 7, 8, 9, 11 and 12.*
5. **An operator session or a workspace changing underneath the console:**
   - An operator token expires mid-use: the next action lands on `/operator/login` with "Your operator session ended. Sign in again."
   - Suspending a workspace that another operator already suspended shows `WORKSPACE_STATE_CONFLICT`'s message and refreshes the row.
   - A workspace that is pending deletion signs its owner in to the cancel page, not to the shell.

   *Tests: Tasks 14 and 15.*

---

## File Structure

**API (`api/`):**
- `src/modules/audit/{audit.repository.ts,audit.schemas.ts,audit.routes.ts,audit.openapi.ts}`: admin audit log reader. *(Task 4)*
- `src/modules/organization/*`: the logo routes and the `logoUrl` field. *(Task 5)*
- `src/modules/users/admin-users.{service,routes,schemas,openapi}.ts`: `POST /admin/users/import`. *(Task 6)*
- Tests: `test/admin-audit-log.test.ts`, `test/organization-logo.test.ts`, `test/admin-users-import.test.ts`.
- New fixtures in `test/fixtures/contracts/`: `admin-audit-log.json`, `admin-users.json`, `admin-posts.json`, `admin-leave-types.json`, `admin-entitlements.json`, `admin-folders.json`, `organization.json`, `operator-overview.json`, `operator-workspaces.json`, `operator-abuse-reports.json`. *(Tasks 4–6)*

**Web (`web/src/`):**
- `components/data-table.tsx`, `components/confirm-dialog.tsx`, `components/chart-figure.tsx`. *(Task 3)*
- `lib/csv.ts` (parser), `lib/download.ts` (authenticated file download). *(Tasks 3 and 7)*
- `app/guards.tsx` (`RequireAdmin`, `RequireOwner`), `app/shell/Sidebar.tsx` (the Admin group), `app/router.tsx` (lazy routes). *(Task 3)*
- `features/admin-dashboard/`, `admin-users/`, `admin-departments/`, `admin-posts/`, `admin-leave/`, `admin-helpdesk/`, `admin-documents/`, `admin-audit/`, `admin-settings/`. *(Tasks 7–14)*
- `operator/{client.ts,session.tsx,routes.tsx,LoginPage.tsx,OverviewPage.tsx,WorkspacesPage.tsx,WorkspacePage.tsx,AbuseReportsPage.tsx,AuditLogPage.tsx}`. *(Task 15)*
- `web/e2e/{leave.spec.ts,helpdesk.spec.ts,demo.ts}`, `web/playwright.config.ts`. *(Task 16)*

---

### Task 1: Plan 09 minors, part 1: sessions, links and deployment safety

**Files:**
- Modify: `web/src/app/session.tsx`, `web/src/features/auth/LoginPage.tsx`, `web/src/lib/safe-url.ts`, `web/src/components/bot-check.tsx`, `web/vite.config.ts`, `web/vercel.json`, `.github/workflows/ci.yml`.
- Create: `web/src/app/UnreachablePage.tsx`, `web/src/deploy.test.ts`.
- Test: `app/session.test.tsx`, `lib/safe-url.test.ts`, `features/auth/LoginPage.test.tsx`, `components/bot-check.test.tsx`, `deploy.test.ts`.

**Interfaces:**
- Produces:
  - `SessionState.status` gains `'unreachable'`;
  - `session.retry(): void` re-runs the restore;
  - `signOut()` rejects with the `ApiError` when the logout request fails, and the session stays signed in.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  // session.test.tsx
  it('a refresh that cannot reach the API at load shows "StaffHub can't be reached right now." with Try again, not the sign-in page');
  it('Try again on that page restores the session once the API answers');
  it('a logout that fails leaves you signed in and shows "Sign-out didn't reach StaffHub. Check your connection and try again."');
  // LoginPage.test.tsx
  it('signing in to beta while signed in to acme calls POST /auth/logout first, then logs in to beta');
  // safe-url.test.ts
  it.each(['java\tscript:alert(1)', 'java\nscript:alert(1)', ' javascript:alert(1)', '\u0000javascript:x'])('refuses %j', ...);
  it.each(['//evil.example/x', '\\\\evil.example/x', '/\\evil.example'])('refuses the protocol-relative %j');
  // bot-check.test.tsx
  it('outside development with no site key it renders nothing and never falls back to the test key'); // the build guard below makes this unreachable
  // deploy.test.ts
  it('vercel.json sends CSP, HSTS, nosniff, Referrer-Policy, Permissions-Policy and frame-ancestors none on every path');
  it('the CSP allows only self, Cloudflare Turnstile (script-src and frame-src https://challenges.cloudflare.com), data:/blob: images');
  it('vite.config throws for a production build without VITE_TURNSTILE_SITE_KEY');
  ```
- [ ] **Step 2: Run them:** `npm test -w web -- src/app src/lib src/features/auth src/components src/deploy`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Restore:** it resolves `unreachable` for `ApiError` `NETWORK` or status ≥ 500. `RequireSession` renders `UnreachablePage` for that state. This replaces the Plan 09 Task 4 ruling.
  - **`safeUrl`:** first remove every char in U+0000–U+001F and U+007F, plus surrounding whitespace, the way the WHATWG URL parser does. Then refuse anything starting with `//`, `\\`, `/\\` or `\\/`.
  - **Production build guard:** `vite.config.ts` reads the mode with `loadEnv`. In `production` with an empty key, it throws `VITE_TURNSTILE_SITE_KEY must be set for a production build (use 1x00000000000000000000AA only for CI)`. The CI web job's Build step sets that test key explicitly.
  - **Headers:** `vercel.json` gets a `headers` entry for `/(.*)` with:
    - `Content-Security-Policy: default-src 'self'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`;
    - `Strict-Transport-Security: max-age=63072000; includeSubDomains`;
    - `X-Content-Type-Options: nosniff`;
    - `Referrer-Policy: strict-origin-when-cross-origin`;
    - `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- [ ] **Step 4: Run them.** Expected: PASS. Run `npm run build -w web` with no key set: it fails with the message above. Then run `VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA npm run build -w web`: it passes.
- [ ] **Step 5: Commit.** `git commit -m "fix(web): handle an unreachable API, failed sign-outs, link spoofing and production headers"`

### Task 2: Plan 09 minors, part 2: what people see and hear

**Files:**
- Modify:
  - `features/posts/Markdown.tsx`;
  - `components/layout/public-layout.tsx` (`PageTitle`), and every page's `<h1>`, which moves to `PageHeading`;
  - `features/home/NeedsYou.tsx`;
  - the empty states in `DepartmentsPage`, `DirectoryPage`, `DocumentsPage`, `ApprovalsPage`, `CalendarPage`, `NotificationBell`, `NotificationsPage`;
  - `features/leave/{ApprovalsPage,CalendarPage}.tsx`;
  - `components/error-state.tsx`;
  - `features/notifications/NotificationItem.tsx`;
  - `features/signup/SignupPage.tsx`;
  - `app/theme.ts`.
- Create: `components/page-heading.tsx`.

**Interfaces:**
- Produces:
  - `<PageHeading title: string; intro?: ReactNode; actions?: ReactNode />`. It sets `document.title` to `${title} – ${organization.name} – StaffHub` (or `${title} – StaffHub` outside a workspace). After a client-side navigation, never on first load, it moves focus to its `<h1 tabIndex={-1}>`. Every later page uses it.
  - `<ErrorState error onRetry retrying? />`.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('a post body "Press <Enter> to send" shows the text "<Enter>" literally, and "<script>alert(1)</script>" shows as text with no script element');
  it('navigating from Home to Leave sets document.title "Leave – Acme Health – StaffHub" and focuses the Leave heading');
  it('the first page load does not move focus');
  it('Needs you shows its count in the heading ("Needs you, 3") and a band with the primary-soft background');
  it.each([['/w/acme/departments', 'No departments yet.', 'Admins add them in Admin, Departments.'], /* one row per page listed in Files */])('the empty state on %s names a next action');
  it('approvals keeps its page in ?page=; deciding the last request on page 2 shows page 1');
  it('the calendar ignores ?from=2026-02-31 and shows 14 days from today');
  it('while Try again refetches, the button reads "Trying again…" and is disabled');
  it('a notification is a link to its target (href /w/acme/…), and opening it marks it read');
  it('sign-up shows the API's detail for a problem code it has no field for (e.g. 429 RATE_LIMITED)');
  it('"Match system" follows a change of the OS colour scheme without a reload');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Raw HTML in post bodies:** `Markdown.tsx` replaces `skipHtml` with a remark plugin, `remarkHtmlAsText`, that turns `html` nodes into `text` nodes with the same value. `rehype-raw` stays out. This replaces the Plan 09 Task 11 ruling.
  - **Theme:** `theme.ts` subscribes to `matchMedia('(prefers-color-scheme: dark)')` `change` while the choice is `system`.
  - **Calendar dates:** they are parsed with `parseISO` + `isValid`; an invalid date falls back to today.
- [ ] **Step 4: Run the whole suite:** `npm test -w web`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "fix(web): announce page changes, show raw text in posts and tidy empty and error states"`

### Task 3: The admin foundation: guards, navigation, lazy routes, tables, dialogs, charts, downloads

**Files:**
- Modify: `web/package.json` (add `@tanstack/react-table`, `recharts`), `app/guards.tsx`, `app/router.tsx`, `app/shell/Sidebar.tsx`.
- Create: `components/{data-table.tsx,confirm-dialog.tsx,chart-figure.tsx}`, `lib/download.ts`, `app/NoAccessPage.tsx`, `features/admin-dashboard/AdminLayout.tsx`.
- Test: `app/guards.test.tsx`, `components/data-table.test.tsx`, `components/confirm-dialog.test.tsx`, `lib/download.test.ts`, `app/shell/AppShell.test.tsx`.

**Interfaces:**
- Produces:
  - `RequireAdmin` and `RequireOwner` (layout routes; outlet or `NoAccessPage`).
  - `<DataTable<T> columns: ColumnDef<T>[]; data: T[]; caption: string; empty: ReactNode; page?: { page; pageSize; total; onPage(n) } />`. It renders a real `<table>` with a `<caption>`, using TanStack's `getCoreRowModel` with `manualPagination`. It reuses `components/pagination.tsx`.
  - `<ConfirmDialog trigger title description confirmLabel tone="danger"|"default" onConfirm: () => Promise<unknown> />`. It shows the error inside the dialog, stays open on failure and disables the confirm button while pending.
  - `<ChartFigure title data: {label: string; value: number}[] children(chart) />`. It wraps a Recharts chart in a `<figure aria-labelledby>` with an `sr-only` `<table>` of the same data.
  - `downloadFile(path: string, query: Record<string,string|undefined>, fallbackName: string): Promise<void>`. It GETs through `authFetch` and turns the response into a Blob and an object URL. It clicks a temporary `<a download>`, then revokes the URL. The file name comes from `Content-Disposition`, or `fallbackName` if there is none.
  - Lazy routes: every feature route uses React Router's `lazy`, so each area is its own chunk.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('an employee on /w/acme/admin/users sees "This page is for admins." with a Back to home link, and no /api/v1/admin request is sent');
  it('an admin on /w/acme/admin sees the admin overview; RequireOwner shows an admin "Only the owner, Olivia Owner, can change these settings."');
  it('the sidebar shows an Admin group (Overview, Users, Departments, Posts, Leave, Helpdesk, Documents, Audit log, Settings) to admins and owners only');
  it('DataTable renders a caption, column headers as <th scope="col">, and the empty node when there are no rows');
  it('ConfirmDialog keeps itself open and shows the API message when onConfirm rejects; confirm is disabled while pending; two clicks call onConfirm once');
  it('downloadFile sends the bearer token, names the file from Content-Disposition, and revokes the object URL');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The Admin sidebar group sits below the main nav under a visible heading "Admin".
  - `AdminLayout` renders `<Outlet>` inside the shell's main area.
- [ ] **Step 4: Run them, then run the build:** `npm run build -w web` (with the CI key from Task 1). Expected: tests PASS, and the build prints no "chunks are larger than 500 kB" warning.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add the admin area foundation with guards, tables, dialogs, charts and downloads"`

### Task 4: API: the admin audit log

**Files:**
- Create: `api/src/modules/audit/{audit.repository.ts,audit.schemas.ts,audit.routes.ts,audit.openapi.ts}`, `api/test/admin-audit-log.test.ts`.
- Modify: the app router (mount at `/api/v1/admin/audit-log`), `api/scripts/export-contracts.ts` (`admin-audit-log.json`), `api/openapi.json`, `web/src/api/schema.d.ts`.

**Interfaces:**
- Produces: `GET /api/v1/admin/audit-log`.
  - Query: `page`, `pageSize`, plus optional `entityType`, `actorId`, `from` and `to` (`YYYY-MM-DD`). `from` and `to` are inclusive UTC days; `from` after `to` answers 422.
  - Response: `AuditLogPage` of `AuditLogEntry { id, action, entityType, entityId: uuid|null, actor: UserSummary|null, changes: Record<string, unknown>, ip: string|null, at }`, newest first.
  - `requireAdmin`.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('an admin lists the workspace's audit rows newest first with the actor as a UserSummary');
  it('filters by entityType, actorId and an inclusive from/to day range');
  it('an employee gets 403 FORBIDDEN');
  it('never returns another organisation's rows (RLS): org B's admin sees none of org A's');
  it('a deleted (anonymised) actor shows as "Deleted user"; a job row has actor null');
  it('from after to answers 422 VALIDATION_FAILED at path "from"');
  ```
- [ ] **Step 2: Run:** `npm test -w api -- admin-audit-log`. Expected: FAIL (404).
- [ ] **Step 3: Implement.** The reader joins `users` for the actor summary through `presentUserSummary`. It reads `ip` with `host(ip)`.
- [ ] **Step 4: Run it**, then `npm run openapi:export -w api && npm run contracts:export -w api && npm run api:types -w web`. Expected: PASS. The OpenAPI test passes too.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): let admins read their workspace's audit log"`

### Task 5: API: the organisation logo

**Files:**
- Modify: `api/src/modules/organization/{organization.routes.ts,organization.service.ts,organization.schemas.ts,organization.repository.ts,organization.openapi.ts}`, `api/scripts/export-contracts.ts` (`organization.json`).
- Create: `api/test/organization-logo.test.ts`.

**Interfaces:**
- Produces:
  - `Organization` gains `logoUrl: string | null`, signed for 86 400 s like avatars.
  - `PUT /api/v1/admin/organization/logo`: multipart field `logo`, `createImageUpload('logo')` (the avatar's types and limits). Owner only. It answers `Organization`.
  - `DELETE /api/v1/admin/organization/logo`: owner only; answers `Organization`.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('the owner uploads a PNG logo; GET /organization then returns a signed logoUrl that serves the bytes');
  it('uploading again replaces it and the old file is deleted after commit');
  it('DELETE removes it: logoUrl null and the file gone');
  it('an admin gets 403 FORBIDDEN; an employee gets 403 FORBIDDEN');
  it('a non-image answers 415 UNSUPPORTED_MEDIA_TYPE (same rule as avatars)');
  it('writes organization.logo_changed and organization.logo_removed audit rows');
  ```
- [ ] **Step 2: Run:** `npm test -w api -- organization-logo`. Expected: FAIL.
- [ ] **Step 3: Implement.** Follow the avatar flow in `me.routes.ts` and `me.service.ts`. The logo is stored under the organisation's prefix, and the old key is removed only after commit. Logos are outside the storage quota, like avatars; the carry-forward item already records this.
- [ ] **Step 4: Run it**, then export OpenAPI, the contracts and the web types. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): let the owner set the workspace logo"`

### Task 6: API: the invite import

**Files:**
- Modify: `api/src/modules/users/admin-users.{schemas,service,routes,openapi}.ts`, `api/scripts/export-contracts.ts` (`admin-users.json`, plus the other admin list fixtures named in File Structure).
- Create: `api/test/admin-users-import.test.ts`.

**Interfaces:**
- Produces: `POST /api/v1/admin/users/import`.
  - Body: `{ users: CreateAdminUserRequest[] }`, 1 to 100 rows.
  - Answers 201 with `{ created: AdminUser[] }`, in input order.
  - All or nothing, in one transaction. It checks room for N active users and N invitations once, then invites each row through the same `inviteOne(tx, actor, input)` that `create` now uses: one `user.created` audit row and one invite mail in the outbox per user.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('imports three rows: 201, three invited users, three invite mails queued, three audit rows');
  it('the same email twice in the batch answers 422 VALIDATION_FAILED with errors[0].path "users.2.email", and nobody is created');
  it('an email that already exists answers 409 EMAIL_TAKEN with errors[0].path "users.1.email", and nobody is created');
  it('more rows than the remaining user room answers 422 USER_LIMIT_REACHED, and nobody is created');
  it('more rows than today's remaining invitations answers 429 INVITE_LIMIT_REACHED, and nobody is created');
  it('101 rows answers 422 VALIDATION_FAILED at path "users"');
  it('an unknown departmentId answers 422 at "users.0.departmentId"');
  it('an employee gets 403');
  ```
- [ ] **Step 2: Run:** `npm test -w api -- admin-users-import`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Duplicate emails are compared case-insensitively after trimming.
  - A unique violation on `users(org_id, lower(email))` inside the batch maps to the row whose email collided.
- [ ] **Step 4: Run it and the existing `admin-users` tests**, then export OpenAPI, the contracts and the web types. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(api): import a batch of invitations in one all-or-nothing request"`

### Task 7: Users and the CSV invite import

**Files:**
- Create:
  - `web/src/lib/csv.ts` with `lib/csv.test.ts`;
  - `web/src/features/admin-users/{api.ts,UsersPage.tsx,InviteDialog.tsx,UserPage.tsx,ImportPage.tsx,import-rows.ts}` with their tests.

**Interfaces:**
- Consumes: `DataTable`, `ConfirmDialog`, `downloadFile` (Task 3); the import endpoint (Task 6).
- Produces:
  - Query keys `['admin', 'users', params]` and `['admin', 'user', id]`.
  - Every user mutation invalidates `['admin', 'users']`, `['directory']`, `['departments']`, `['dashboard']` and `['admin', 'dashboard']`.
  - `parseCsv(text: string): string[][]`: RFC 4180. It strips a leading BOM, accepts CRLF and LF, handles quoted commas, newlines and doubled quotes, and drops fully blank lines.
  - `toImportRows(table: string[][], departments: {id; name}[]): { rows: ImportRow[]; errors: string[] }`:
    - `ImportRow = { line: number; input?: CreateAdminUserRequest; problems: string[] }`.
    - Headers match case-insensitively, in any order, from the export's own headers: `Name` and `Email` are required; `Job title`, `Department`, `Role` and `Hired on` are optional; other columns are ignored.
    - `Role` is `employee` or `admin`, case-insensitive; blank means employee.
    - `Department` matches a department name case-insensitively.
    - `Hired on` is `YYYY-MM-DD`.
    - At most 100 rows.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  // csv.test.ts
  it('parses quoted commas, quoted newlines, doubled quotes, CRLF, a BOM and skips blank lines');
  // import-rows tests
  it('maps headers in any order and ignores unknown columns');
  it('marks a missing email, a bad email, an unknown department ("No department called "Radiology"."), a bad role, a bad date and a duplicate email in the file');
  it('refuses a file with no Name or Email column: "The file needs Name and Email columns."');
  it('refuses more than 100 rows: "Import up to 100 people at a time."');
  // pages
  it('the users list filters by search, department, role and status in the URL and pages with ?page=');
  it('Invite person posts the form and the new person appears in the list and the directory without a reload');
  it('USER_LIMIT_REACHED and INVITE_LIMIT_REACHED show the API message in the invite dialog, which stays filled');
  it('the user page edits name, job title, department, manager, role and hired-on; CANNOT_MODIFY_SELF, LAST_ADMIN, MANAGER_CYCLE and OWNER_PROTECTED show their messages');
  it('Deactivate (confirm) and Reactivate change the status chip; Send reset link confirms "Reset link sent to <email>."');
  it('Export CSV downloads the current filters as staffhub-users.csv');
  it('the import page previews every row with a status, disables "Invite N people" while any row has problems, then posts once and lists who was invited');
  it('a server EMAIL_TAKEN at users.1.email marks preview row 2 and invites no one');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The import page offers "Download a template". It is a CSV with the export's headers, built in the browser.
  - The preview is a `DataTable` with a Status column ("Ready" with a check icon, or each problem with an alert icon).
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add user management and the CSV invite import"`

### Task 8: Departments and quick links

**Files:** create `features/admin-departments/{api.ts,DepartmentsAdminPage.tsx,DepartmentAdminPage.tsx}` with tests.

**Interfaces:**
- Produces: the keys `['admin', 'departments']`. Mutations invalidate `['departments']`, `['directory']` and `['admin', 'dashboard']`.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('lists departments with member counts and heads; New department creates one (DEPARTMENT_EXISTS shows its message)');
  it('the department page edits name, description and head (chosen from its members), and the public department page shows it without a reload');
  it('Delete asks to confirm; DEPARTMENT_NOT_EMPTY, DEPARTMENT_HAS_POSTS and DEPARTMENT_HAS_DOCUMENTS show their messages in the dialog');
  it('quick links: add (label, https URL), edit, move up or down (position), delete; a javascript: URL is refused in the form with "Use a link that starts with https:// or http://."');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Moving a quick link swaps `position` with its neighbour, as two PATCH requests in sequence. Both buttons are disabled until both finish.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add department and quick link management"`

### Task 9: The post editor and read statistics

**Files:** create `features/admin-posts/{api.ts,PostsAdminPage.tsx,PostEditorPage.tsx,ReadsPage.tsx,PostStatus.tsx}` with tests.

**Interfaces:**
- Consumes: the `Markdown` component (Plan 09, now with `remarkHtmlAsText`), `FileUpload`.
- Produces:
  - The keys `['admin', 'posts', params]` and `['admin', 'post', id]`. Mutations invalidate `['posts']`, `['post', id]`, `['dashboard']` and `['admin', 'posts']`.
  - `<PostStatus status scheduled />`: draft (pencil, neutral); scheduled (clock, info; a published status with `publishedAt` in the future); published (check, success); archived (archive, neutral).

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('lists posts with status, kind, audience and acknowledgements, filtered by ?status=&kind=&q=');
  it('New post saves a draft { kind, title, summary, bodyMd, departmentId, isPinned, requiresAck } and opens /admin/posts/:id');
  it('the editor has Write and Preview tabs; Preview renders the Markdown with raw HTML as text');
  it('"Requires acknowledgement" and "Pin" are offered only for announcements');
  it('Publish now posts publish {}; Schedule posts { publishedAt } from a local date-time and shows "Scheduled for Mon 14 Dec, 09:00"; a past time is refused in the form');
  it('Unpublish, Archive and Delete (confirm) work; POST_INVALID_TRANSITION shows its message');
  it('the cover image uploads (field "cover"), previews and can be removed; 413/415 show the API message');
  it('publishing shows the post in the employee feed without a reload');
  it('reads: "12 of 40 people have acknowledged" with who has and who has not, as two lists');
  it('leaving the editor with unsaved changes asks "Discard your changes?"');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The editor is one react-hook-form form; Save sends only changed fields as a PATCH.
  - The unsaved-changes prompt uses React Router's `useBlocker` while the form is dirty.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add the post editor with scheduling, covers and read statistics"`

### Task 10: Leave setup and the leave queue

**Files:** create `features/admin-leave/{api.ts,LeaveAdminPage.tsx,TypesPage.tsx,HolidaysPage.tsx,EntitlementsPage.tsx}` with tests.

**Interfaces:**
- Produces: the keys `['admin', 'leave', …]`. Mutations invalidate `['leave']`, `['dashboard']` and `['admin', 'dashboard']`.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('the leave queue lists every request with status, person, type, dates and working days, filtered in the URL by status, person, department, type and from/to');
  it('Export CSV downloads the same filters as staffhub-leave.csv');
  it('a request row links to /leave/requests/:id, where the approve/reject from Plan 09 applies');
  it('types: create, edit (name, default days, tracks balance, paid, colour), deactivate; LEAVE_TYPE_EXISTS and LEAVE_TYPE_IN_USE show their messages');
  it('holidays for a chosen year: add, edit, delete (confirm); HOLIDAY_EXISTS shows its message');
  it('entitlements: pick a person and year, see their balances, set days per type (PUT), remove one; the person's balance updates without a reload');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Leave sub-pages share a tab strip: Requests, Types, Holidays, Entitlements. It uses links, not Radix tabs, because each tab has its own URL.
  - Colour is picked from the token palette's six category swatches, not free hex.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add the leave queue, leave types, holidays and entitlements"`

### Task 11: The ticket queue and helpdesk categories

**Files:**
- Create: `features/admin-helpdesk/{api.ts,QueuePage.tsx,CategoriesPage.tsx,TicketAdminPanel.tsx}` with tests.
- Modify: `features/helpdesk/TicketPage.tsx` (it renders `TicketAdminPanel` for admins).

**Interfaces:**
- Produces: `useUpdateTicket(id)`: PATCH, then invalidate `['ticket', id]`, `['tickets']`, `['admin', 'tickets']`, `['dashboard']` and `['admin', 'dashboard']`.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('the queue filters by status, priority, category, assignee, Unassigned and Overdue, and searches, all in the URL');
  it('each row shows reference, subject, requester, status, priority, overdue chip and assignee');
  it('on a ticket an admin changes status, priority, category and assignee (Assign to me, or anyone admin); the timeline and the queue update without a reload');
  it('an employee viewing their own ticket sees no admin panel');
  it('TICKET_INVALID_TRANSITION shows its message and the select returns to the saved value');
  it('categories: add, rename, move up/down, deactivate; TICKET_CATEGORY_EXISTS and TICKET_CATEGORY_IN_USE show their messages');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** The assignee choices come from `GET /admin/users?role=admin&status=active` plus the owner: two queries merged and sorted by name.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add the ticket queue, ticket admin controls and categories"`

### Task 12: Documents admin

**Files:**
- Create: `features/admin-documents/{api.ts,DocumentsAdminPage.tsx,FolderDialog.tsx,UploadDialog.tsx}` with tests.
- Modify: `features/documents/DocumentPage.tsx` (admin actions).

**Interfaces:**
- Consumes: `FolderTree` and `folderChildren` (Plan 09).
- Produces: mutations invalidate `['folders']`, `['documents']`, `['document', id]` and `['admin', 'dashboard']`.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('creates a folder at the top level or inside the selected one, optionally for one department; FOLDER_EXISTS shows its message');
  it('renames a folder or changes its department; deletes an empty folder (confirm); FOLDER_NOT_EMPTY shows its message');
  it('uploads a document (file, title, description, folder) and it appears in the library without a reload');
  it('STORAGE_QUOTA_EXCEEDED, FILE_TOO_LARGE and UNSUPPORTED_FILE_TYPE show the API message and keep the dialog filled');
  it('on a document an admin edits title and description, moves it to another folder, uploads a new version, or deletes it (confirm)');
  it('the page shows storage used: "120 MB of 500 MB used"');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Storage use comes from `GET /admin/dashboard` `storage`.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add folder and document management"`

### Task 13: The admin dashboard and the audit log viewer

**Files:** create `features/admin-dashboard/{api.ts,AdminDashboardPage.tsx}` and `features/admin-audit/{api.ts,AuditLogPage.tsx,describe-audit.ts}` with tests.

**Interfaces:**
- Produces:
  - `describeAudit(entry: AuditLogEntry): string`: a sentence for each `action` the API writes ("Alex Morgan invited Sam Rivera.", "Alex Morgan published "Fire drill"."). An unknown action falls back to `${actor} ${action} ${entityType}`.
  - Before and after values are shown as a two-column list of changed fields.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('the dashboard shows pending leave, open tickets by status and priority, overdue and unassigned counts as links into the filtered queues');
  it('headcount by department and the six-month leave trend render as charts with an equivalent table for screen readers');
  it('storage and users show as meters: "120 MB of 500 MB", "34 of 50 people"');
  it('the audit log lists entries newest first with a sentence, the time and the IP, filtered by entity type, person and dates in the URL');
  it('expanding an entry shows each changed field's before and after values as text (markup shown literally)');
  it('describeAudit covers every action string the API writes (the list is read from the API source in the test)');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The action list in the last test comes from `grep -rhoE "action: '[a-z_.]+'" api/src`. It is pinned as a constant in `describe-audit.test.ts`, with a comment naming that command.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add the admin dashboard and the audit log"`

### Task 14: Owner settings: logo, ownership transfer, deleting and cancelling

**Files:**
- Create: `features/admin-settings/{api.ts,SettingsPage.tsx,LogoSection.tsx,TransferSection.tsx,DeleteWorkspaceSection.tsx}`, `app/PendingDeletionPage.tsx`, with tests.
- Modify: `app/guards.tsx` (pending deletion), `app/shell/Sidebar.tsx` (shows the logo), `app/session.tsx` (`refreshOrganization()`).

**Interfaces:**
- Consumes: the logo endpoints (Task 5).
- Produces: `session.refreshOrganization(): Promise<void>`.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('the owner uploads a logo and the sidebar shows it at once; Remove logo restores the initials');
  it('an admin sees "Only the owner, Olivia Owner, can change these settings." and no controls');
  it('transfer: choose an active admin, confirm "Make Alex Morgan the owner? You will become an admin."; afterwards the owner controls disappear without a reload');
  it('TRANSFER_TARGET_INVALID shows its message');
  it('delete: the owner types the password and the workspace name; CONFIRMATION_MISMATCH and PASSWORD_INCORRECT show their messages; success shows the pending-deletion page');
  it('a signed-in owner of a pending_deletion workspace sees "This workspace will be deleted on 19 December 2026." with Cancel deletion and Sign out on every workspace URL, and no other API request is sent');
  it('Cancel deletion (DELETE /admin/organization/deletion) returns to Home');
  it('a sandbox owner sees "Demo workspaces close on their own." instead of the delete section (SANDBOX_NOT_DELETABLE)');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `RequireSession` checks `organization.status === 'pending_deletion'` before rendering the shell.
  - After a transfer, call `refreshUser()` and `refreshOrganization()`.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add owner settings with the logo, ownership transfer and workspace deletion"`

### Task 15: The operator console

**Files:** create `web/src/operator/*` (listed in File Structure) with tests; modify `app/router.tsx` (lazy `/operator` routes, outside every workspace).

**Interfaces:**
- Produces:
  - `operatorApi`: an `openapi-fetch` client whose fetch adds `Authorization: Bearer <operator token>`. On a 401 it clears the token and calls the session's `onEnded`.
  - `OperatorSessionProvider` with `{ status: 'signedOut' | 'signedIn'; email?; signIn(body); signOut(); endedNotice? }`.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('/operator/login takes email, password and the 6-digit code; INVALID_CREDENTIALS shows "That email, password or code is wrong."');
  it('it says "Reloading this page signs you out." and keeps the token only in memory (sessionStorage and localStorage stay empty)');
  it('the overview shows workspaces by status, live sandboxes against the cap, mail sent today against the global cap and queued, and open abuse reports');
  it('workspaces filter by status, search and "Include demos" in the URL; a row opens the detail with users, storage and dates, never content');
  it('Suspend asks for a reason and confirms; Reactivate confirms; WORKSPACE_STATE_CONFLICT shows its message and refetches');
  it('abuse reports filter by status; Resolve or Dismiss with an optional note');
  it('the platform audit log lists entries newest first');
  it('a 401 mid-use lands on /operator/login with "Your operator session ended. Sign in again."');
  it('the operator client never sends the workspace access token, and workspace pages never send the operator token');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** The console uses `PublicLayout`-style chrome with its own top bar ("StaffHub operator", Sign out), not the workspace shell.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add the operator console"`

### Task 16: Playwright end-to-end tests in CI

**Files:**
- Create: `web/playwright.config.ts`, `web/e2e/{demo.ts,leave.spec.ts,helpdesk.spec.ts}`.
- Modify:
  - `web/package.json`: add `@playwright/test` and the script `"e2e": "playwright test"`;
  - `web/vite.config.ts`: Vitest `exclude` adds `e2e/**`;
  - `.github/workflows/ci.yml`: a new `e2e` job;
  - `.gitignore`: `web/test-results/` and `web/playwright-report/`.

**Interfaces:**
- Produces: `openDemo(page): Promise<{ slug: string }>` in `e2e/demo.ts`. It opens `/try` and clicks "Open a demo workspace", then waits for `/w/demo-*/home`.

- [ ] **Step 1: Write the specs.**

  ```ts
  // leave.spec.ts
  test('employee requests leave, admin approves, employee sees it approved with a lower balance and a notification', async ({ page }) => {
    // openDemo → "Switch to employee view" → /leave/new: Annual, next Monday to Wednesday → "Request leave"
    // read "You have N days of Annual left." before; → "Switch to admin view" → Approvals → Approve
    // → "Switch to employee view" → request shows "Approved"; balance shows N − 3; bell shows an unread notification about the decision
  });
  // helpdesk.spec.ts
  test('employee raises a ticket, admin replies and resolves it, employee sees the reply and rates it', ...);
  ```
- [ ] **Step 2: Run:** `npm run e2e -w web` with Postgres running and migrated. Expected: both PASS locally.
- [ ] **Step 3: Configure.**
  - **`playwright.config.ts`:**
    - Chromium only, `baseURL: 'http://localhost:5173'`, `retries: process.env.CI ? 1 : 0`, `trace: 'on-first-retry'`.
    - `webServer` starts two servers:
      - `npm run dev -w api`, waiting for `http://localhost:4000/health`, with `env: { SANDBOX_IP_LIMIT_PER_HOUR: '1000' }` so local reruns don't hit the demo limit;
      - `npm run dev -w web`, waiting for `http://localhost:5173`.
    - Both use `reuseExistingServer: !process.env.CI`.
  - **The CI `e2e` job:**
    - It uses the `postgres:18` service as the API job does, runs `npm ci`, then `npx playwright install --with-deps chromium`.
    - It then runs `npm run db:roles -w api`, `npm run db:migrate -w api` and `npm run e2e -w web`.
    - Its env has throwaway development values for every variable `api/src/config/env.ts` requires, with `APP_WEB_URL` and `PUBLIC_API_URL` both set to `http://localhost:5173`. Turnstile and mail variables are left unset.
    - It uploads `web/playwright-report/` as an artifact on failure.
- [ ] **Step 4: Push the branch and confirm the E2E job is green in CI** (`gh pr checks`, or the run page). Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "test(web): add Playwright end-to-end tests for leave and the helpdesk"`

### Task 17: Documentation, a local walk-through and the full gate

**Files:** modify `README.md`, `docs/superpowers/specs/2026-12-05-multi-organisation-design.md` (§11 row "(done)"), `docs/superpowers/plans/2026-12-02-staffhub-roadmap.md` (a dated status line).

- [ ] **Step 1: Update the README.**
  - "Run the web portal" gains "Admin panel" and "Operator console" paragraphs. The operator one says how to create an operator with `npm run operator:create -w api` and that a TOTP app is needed.
  - "End-to-end tests" covers `npm run e2e -w web` and its prerequisites.
  - "Still to come in the web plans" is trimmed to the Plan 14 items (privacy policy, terms, abuse report form, public site).
- [ ] **Step 2: Walk every admin page** on a fresh demo, at 1280 px and 390 px, in light and dark themes. Fix anything broken with a failing test first.
- [ ] **Step 3: Run the full gate.**

  ```bash
  npm run format:check && npm run lint -w web && npm run typecheck -w web && npm test -w web \
    && VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA npm run build -w web \
    && npm run api:types -w web && git diff --exit-code web/src/api/schema.d.ts \
    && npm run lint -w api && npm run typecheck -w api && npm test -w api && npm run e2e -w web
  ```

  Expected: all pass. The build has no chunk over 500 kB.
- [ ] **Step 4: Commit.** `git commit -m "docs: document the admin panel and operator console and mark Plan 10 done"`

## Out of scope (recorded so nobody adds them)

- **The public website** (Plan 14): the privacy policy, terms and the abuse report form.
- **Deployment** (Plan 13): Vercel and Render setup, S3 storage and the real mail transport.
- **Owner settings outside spec §6.2/§10.1:** renaming the workspace and a per-organisation brand colour.
- **A bulk role change, or a bulk deactivation from the import.**
- **Operator actions beyond spec §9:** no operator ever deletes a workspace or reads its content.
- **Mobile admin actions** (Plans 11–12).
