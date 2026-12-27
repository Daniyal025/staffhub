# StaffHub

[![CI](https://github.com/Daniyal025/staffhub/actions/workflows/ci.yml/badge.svg)](https://github.com/Daniyal025/staffhub/actions/workflows/ci.yml)

StaffHub is an employee services platform for a fictional organisation. One Node.js/Express REST API, secured with JWT and backed by PostgreSQL, serves two clients: a React intranet portal (news, department pages, document library, helpdesk, admin panel) and a Flutter mobile app (announcements, staff directory, leave requests, helpdesk tickets).

> Work in progress. The design is in `docs/superpowers/specs/` and the build plan in `docs/superpowers/plans/`.

## Repository layout

| Folder    | What it holds                                                           |
| --------- | ----------------------------------------------------------------------- |
| `api/`    | Express + TypeScript REST API, SQL migrations, seed data, tests         |
| `web/`    | React portal: Vite, TypeScript, TanStack Query, Tailwind                |
| `mobile/` | Flutter app                                                             |
| `docs/`   | Design, plans, and (later) requirements, user and admin guides, runbook |

## Run the API locally

**Prerequisites:** Node.js 22+ and PostgreSQL 16+.

1. Create a database role and two databases (one for development, one for tests):

   ```sql
   CREATE ROLE staffhub LOGIN PASSWORD '<choose-a-local-password>' CREATEDB;
   CREATE DATABASE staffhub_dev OWNER staffhub;
   CREATE DATABASE staffhub_test OWNER staffhub;
   ```

2. Configure the API:

   ```bash
   cp api/.env.example api/.env   # then fill in the passwords and JWT_ACCESS_SECRET
   ```

3. Install, migrate, seed and start:

   ```bash
   npm install
   npm run db:roles -w api      # creates the staffhub_app and staffhub_platform roles (same password in the dev and TEST_ urls)
   npm run db:migrate -w api    # runs as the owner role from MIGRATION_DATABASE_URL
   npm run db:seed -w api       # seeds two workspaces: sample-hospital and sample-college
   npm run dev -w api
   ```

The API listens on `http://localhost:4000`. Interactive API docs are at `http://localhost:4000/docs`. The seed creates two workspaces, `sample-hospital` and `sample-college`. Each has `admin@staffhub.test` (the workspace owner) and `employee@staffhub.test`, both with the password set in `SEED_DEMO_PASSWORD`. Sign in with the workspace name as well as the email and password.

### Mail in development

No request sends mail itself. Messages are queued in the `email_outbox` table, and a dispatcher started with the API sends them in the background, under the daily caps in `api/.env.example`. A message whose link has died while it waited (a reset link lasts 1 hour) is marked `expired` and never sent. Without `MAIL_SMTP_URL` a queued message appears in the API log instead of being delivered. Production refuses to start without it. Links and tokens in it are redacted unless you set `MAIL_LOG_FULL_TEXT=true` in `api/.env` (refused when `NODE_ENV=production`). Set it to read a verification or password-reset link while testing sign-up.

Without `TURNSTILE_SECRET_KEY`, sign-up and demo sandboxes use an allow-all bot check and the API logs a warning the first time one of those requests is made. The key is required in production.

## Run the web portal

Start the API first (above), then, from the repository root:

```bash
npm run dev -w web
```

and open <http://localhost:5173>. The dev server forwards `/api` and `/files` to the API on port 4000, so the refresh cookie and every file link stay on one origin, as they are in production.

- In `api/.env`, set `APP_WEB_URL=http://localhost:5173` so emailed links open the portal, and `PUBLIC_API_URL=http://localhost:5173` so signed file links go through the same origin.
- `VITE_TURNSTILE_SITE_KEY` (in `web/.env.local`) is optional. Without it, local development skips the bot check: the API accepts every request when `TURNSTILE_SECRET_KEY` is unset. Other builds without a key use Cloudflare's test key.
- Open **Try a demo** on the start page for a private 24-hour workspace with sample people, leave, tickets and documents. Each address can open three demos an hour.
- `npm run api:types -w web` regenerates `web/src/api/schema.d.ts` from `api/openapi.json`; run it after changing an API route. CI fails if the two differ.
- `npm run tokens -w web` rebuilds the Tailwind theme from `design/tokens.json`.

### Admin panel

Admins and the owner see an **Admin** group in the sidebar, at `/w/<slug>/admin`:

- the dashboard, with headcount and leave charts (each with a data table), ticket counts and storage and people meters;
- users (invite, edit, deactivate, and an all-or-nothing CSV invite import with a row-by-row preview), departments, the post editor with read statistics, leave types, holidays and entitlements, the ticket queue and categories, folders and documents, and the audit log;
- owner settings: the workspace logo, transferring ownership and deleting the workspace, which waits 7 days and can be cancelled from the page every member sees meanwhile.

Every list keeps its filters and page in the URL, and every delete, deactivation, suspension and transfer asks first. Employees who open an admin page are told it is for admins. A demo workspace's **Switch to employee view** shows the same data as staff see it.

### Operator console

The platform operator's console is at <http://localhost:5173/operator>, outside every workspace. Create an operator first (see [Operator setup](#operator-setup)): signing in needs the email, the password and a 6-digit code from an authenticator app (TOTP). The console shows workspaces by status, demos and mail against their caps, and open abuse reports; it lists and searches workspaces, suspends (with a reason) and reactivates them, and resolves or dismisses abuse reports. It shows each workspace's people, storage and dates, never its content. The operator token is kept in memory only, so reloading the page signs the operator out.

Checks for the portal:

```bash
npm run lint -w web        # ESLint
npm run typecheck -w web   # tsc --noEmit
npm test -w web            # Vitest + Testing Library against a mock API (MSW)
npm run build -w web       # production build into web/dist
```

### End-to-end tests

```bash
npm run e2e -w web
```

Playwright (Chromium) opens a fresh demo through **Try a demo** and walks leave (request, approve, balance and notification) and the helpdesk (raise, reply, resolve, rate) against the real API. It needs PostgreSQL running and migrated (`npm run db:migrate -w api`) and `api/.env` filled in; it starts the API and the web dev server itself, or reuses ones already running on ports 4000 and 5173. Install the browser once with `npx playwright install chromium` (from `web/`). CI runs it in its own job and keeps the report when it fails.

### Stack tests

`npm run e2e:stack -w web` tests the production image behind the edge Worker, with a real mail server and S3-compatible storage: sign-up mail, uploads, downloads, the phone demo and the browser policy. The **Stack** job in `.github/workflows/ci.yml` starts all of it from `deploy/stack.compose.yml` and shows the order to do it by hand.

## Deploy

`docs/deploy/runbook.md` covers the hosts, every setting, deploying, rolling back and moving to another host. Deploys are started by hand from `main` with the **Deploy** workflow.

## API endpoints

All routes are under `/api/v1` and documented in full at `/docs`.

- `auth`: login, refresh, logout, logout-all, me, change-password, forgot-password, reset-password, and `password-tokens/{token}` to check an invite or reset link.
- `signup`: check a workspace name (`/signup/workspace-availability`), create a workspace (`POST /signup`), verify it from the emailed link together with the password chosen at sign-up (`/signup/verify`), and resend the link (`/signup/resend`, 5 links per workspace in all by default, set by `SIGNUP_VERIFY_MAILS_MAX`).
- `sandboxes`: open a 24-hour demo workspace (`POST /sandboxes`) and switch persona inside it (`POST /sandbox/persona`). Sandboxes send no mail.
- `departments`: list and read departments with their head and links (any signed-in user).
- `directory`: search staff and read a profile with manager and direct reports.
- `me`: edit your own contact details (`PATCH /me/profile`), upload or remove your avatar (`/me/avatar`), and delete your own account (`DELETE /me`, with your password). A deleted account is anonymised: the name becomes "Deleted user", the contact details and avatar go, and the organisation's records (audit entries, documents, tickets) stay. The owner must transfer ownership first.
- `admin/users` (admin only): list, invite, edit, deactivate, reactivate, reset a password, and export CSV (`/admin/users/export.csv`).
- `admin/departments` (admin only): create, edit and delete departments and manage their links. A department that still has posts or document folders cannot be deleted (409 `DEPARTMENT_HAS_POSTS` or `DEPARTMENT_HAS_DOCUMENTS`).
- `posts`: the news and announcements feed (`GET /posts`, with `kind`, `q` and paging), one post with its body (`GET /posts/{id}`), and acknowledging an announcement that asks for it (`POST /posts/{id}/acknowledge`, idempotent). The feed shows published posts whose time has come, for everyone or for your department; pinned posts come first.
- `admin/posts` (admin only): write news and announcements as drafts, edit them, publish now or schedule up to a year ahead (`/publish`), unpublish, archive, delete, set or remove a cover image (`/cover`), and see who has acknowledged an announcement (`/acknowledgements`). Every change is in the audit log.
- `notifications`: your in-app notifications (`GET /notifications`, optionally only unread), the unread count (`/notifications/unread-count`), and marking one or all as read. An announcement's audience is notified once, when it goes live.
- `leave`: active leave types, a working-day count for a date range (`/leave/working-days`), your balances for a year (`/leave/balances`), your requests (list, submit, read, `/cancel`), the requests you may decide (`/leave/approvals`, with `/approve` and `/reject`), public holidays (`/leave/holidays`), and the team calendar of who is away (`/leave/calendar`, at most 62 days, which never shows the leave type or reason). Working days skip Saturdays, Sundays and public holidays; a request cannot overlap another of yours or exceed your balance. A request is decided by the requester's line manager, or by any admin; with no active manager, an admin decides. Nobody decides their own request; an admin or owner whom nobody else could decide for (for example the owner of a new workspace) is approved at once, and the audit log records it. Approvers and the requester get notifications.
- `admin/leave` (admin only): leave types (`/types`; a type with requests cannot be deleted, 409 `LEAVE_TYPE_IN_USE`), public holidays (`/holidays`), per-person entitlements that override a type's default days (`/entitlements`), every request with filters (`/requests`) and as CSV (`/requests/export.csv`, at most 5,000 rows, audited), and anyone's balances (`/balances`). Every change is in the audit log.
- `helpdesk`: active ticket categories, your own tickets (list, raise, read), and on a ticket you raised (or any ticket, for an admin) its comments, events timeline and attachments, plus `/reopen`, `/close` and `/rating` (1–5, once resolved or closed). Tickets are numbered `HD-1001`, `HD-1002` and so on in each workspace. The priority sets the due time, counted in calendar hours from creation:

  | Priority | Due after |
  | -------- | --------- |
  | urgent   | 4 hours   |
  | high     | 1 day     |
  | medium   | 3 days    |
  | low      | 5 days    |

  Internal notes are seen and written only by admins. A closed ticket takes no comments or attachments (409 `TICKET_CLOSED`); at most 10 attachments per ticket. The requester and the assignee are notified of replies, status changes and attachments (never the person who made the change), and an admin is notified when a ticket is assigned to them.

- `admin/helpdesk` (admin only): ticket categories (`/categories`; a category with tickets cannot be deleted, 409 `TICKET_CATEGORY_IN_USE`), the queue of every ticket with filters for status, priority, category, assignee, unassigned, overdue and text (`/tickets`), and changing a ticket's status, priority, category or assignee (`PATCH /tickets/{id}`; only admins can be assigned). Someone who stops being an admin, is deactivated or deletes their account is unassigned from their open tickets. Every change is in the audit log.
- `documents`: the folders you may see (`/documents/folders`), documents in a folder, at the top level or by text search (`GET /documents`), one document with its version history (`/documents/{id}`), and a signed download link for the current or an older version (`/documents/{id}/download`). Department scope is set on top-level folders and applies to everything inside them: people see unscoped folders and their own department's; admins see everything.
- `admin/documents` (admin only): create, rename, re-scope and delete folders (`/admin/documents/folders`; a folder with subfolders or documents cannot be deleted, 409 `FOLDER_NOT_EMPTY`), upload a document (`POST /admin/documents`, multipart), edit its title, description or folder, upload a new version (`/versions`), and delete it with all its files. Every change is in the audit log.
- `dashboard`: your leave balances, your ticket counts, pinned posts, upcoming holidays, leave requests waiting for you and unread notifications. `admin/dashboard` (admin only): pending leave, tickets by status, open tickets by priority, overdue and unassigned tickets, headcount by department, working days of leave taken per month, storage used against the quota, and active users against the limit.
- `search`: one query across people, posts you may see and documents you may see (`GET /search?q=`, 5 of each by default and at most 20).
- `admin/organization/deletion` (owner only): schedule the workspace for deletion (`POST`, with the password and the workspace name typed again) or cancel (`DELETE`). For 7 days only the owner can sign in, to cancel; then the workspace and all its files are removed.
- `abuse-reports`: anyone can report a workspace (`POST /abuse-reports`, with a Turnstile token; 5 per IP per hour).
- `operator`: the deployment operator's console, with its own sign-in (`/operator/auth/login`, email, password and an authenticator code) and its own token. It shows counts and workspace metadata (never members' names or emails), suspends and reactivates workspaces, resolves abuse reports, and reads the platform audit log. Every operator action is recorded. A workspace token never opens an operator route, and the reverse.

Ticket attachments and documents may be PDF, Word, Excel, PowerPoint, PNG, JPEG or WebP, recognised from the file's bytes (415 otherwise), at most 20 MB each (1 MB in a demo workspace). Every workspace has a 500 MB storage quota across attachments and document versions (413 `STORAGE_QUOTA_EXCEEDED` once full).

### Operator setup

Set `OPERATOR_JWT_SECRET` in `api/.env` (at least 32 random characters, different from `JWT_ACCESS_SECRET`); without it the operator routes are off. Then create an operator:

```bash
npm run operator:create -w api -- --email you@example.com
```

It prints the password and the authenticator secret and `otpauth://` URI once. Add the URI to an authenticator app (most can read it from a QR code). Each 6-digit code works once. Operator tokens last `OPERATOR_TOKEN_TTL_SECONDS` (30 minutes) and are not refreshed. Sign-in allows 5 attempts per 15 minutes per IP and per email.

### Workspace lifecycle

Clean-up jobs run with the API every `LIFECYCLE_JOB_INTERVAL_MS` (hourly by default; set `LIFECYCLE_JOBS_ENABLED=false` to turn them off, for example on all but one instance). Each removal leaves a `workspace.purged` entry in the platform audit log and then deletes the workspace's files. If the file store fails, the files are queued and a later pass removes them.

| What                                                                    | When it is removed                                                                        |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Demo sandbox                                                            | At its expiry (24 hours)                                                                  |
| Workspace never verified                                                | 7 days after sign-up                                                                      |
| Workspace scheduled for deletion                                        | 7 days after the request, unless the owner cancels                                        |
| Workspace with no sign-in                                               | Warned by email after 180 days, removed 30 days after the warning unless someone signs in |
| Mail no longer waiting to be sent (sent, failed, suppressed or expired) | 30 days after it was queued                                                               |

A suspended workspace is never removed for inactivity; it waits for the operator.

### Scheduled announcements

An announcement published now notifies its audience at once. A scheduled one is picked up by a job that runs every `SCHEDULED_POSTS_INTERVAL_MS` (every minute by default, at least 10 seconds), alongside the clean-up jobs and switched off with them by `LIFECYCLE_JOBS_ENABLED=false`. Each announcement notifies its audience once, even if it is later unpublished and published again.

### Still to come in the web plans

- The privacy policy, stating the data-retention and lifecycle rules above, and the terms of use.
- The abuse report form, which needs a Turnstile token.
- The public website.

## Run the mobile app

The Flutter app in `mobile/` covers workspace entry and sign-in, "Try a demo", home, news with acknowledgements, the staff directory, leave (balances, requests with a live working-day count, cancelling, and approvals for approvers), the helpdesk (tickets with attachments, comments, a timeline and ratings, and the admin queue), a quick announcement for admins, notifications that open what they point to, and your profile (appearance, sign out everywhere, delete account). With the API and the portal running, from `mobile/`:

```powershell
flutter run -d chrome --web-port 5180 --dart-define=API_URL=http://localhost:4000 --dart-define=PORTAL_URL=http://localhost:5173
```

[`mobile/README.md`](mobile/README.md) has the details: the CORS origin to add, running on an Android emulator, the on-device acceptance test, the goldens and the app's checks.

## Tests and checks

```bash
npm test -w api            # Jest + Supertest against the test database (migrations run automatically)
npm run lint -w api        # ESLint (typescript-eslint strict)
npm run typecheck -w api   # tsc --noEmit
npm run format:check       # Prettier
npm run contracts:export -w api   # rewrite api/test/fixtures/contracts (the mobile app's fixtures) from a seeded test database
```

CI runs all of these on every push, against a PostgreSQL 18 service container, and checks that `api/openapi.json` matches the code.
