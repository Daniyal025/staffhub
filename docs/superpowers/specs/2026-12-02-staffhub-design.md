# StaffHub — System Design

**Date:** 2 December 2026 · **Status:** for approval · **Supersedes:** the 1 Dec 2026 design note

## 1. Intent

StaffHub is an employee services platform for a fictional organisation. It rebuilds two lost resume projects as one connected, production-style system that is deployed and usable:

- **Employee Services Mobile App** (Flutter): announcements, staff directory, leave requests, helpdesk tickets, secure login with employee and admin roles.
- **Intranet & Employee Portal** (React): news, department pages, document library, helpdesk ticketing, admin panel for content and users, role-based access control.

Both clients share one Node.js/Express REST API secured with JWT and backed by PostgreSQL.

**Why:** a hiring team should be able to open the repo or the live demo and see a real product, built and documented like professional work. The resume bullets set the minimum. We add features where they make the product more convincing, but never at the cost of finishing the resume features.

## 2. Goals, non-goals, anti-goals

**Goals**
1. Every resume claim is fully true in the code, the deployment and the docs.
2. Production habits are visible: layered code, migrations, server-side authorisation, validation, typed errors, structured logs, tests, CI, an OpenAPI contract, a runbook.
3. Easy to evaluate: a live web portal and a web build of the mobile app shown in a phone frame, both with one-click demo logins. Also a signed Android APK, screenshots, a short screen recording, and a README with an architecture diagram.
4. One visual language across web and mobile.

**Non-goals (v1)**
- SharePoint or .NET, multi-tenancy, real AKU data or branding, roles beyond `employee` and `admin`, offline mode. iOS builds stay possible in the code but are not published.

**Anti-goals (a failure even if it runs)**
- It looks like a tutorial CRUD clone.
- A feature in the README or on the resume is missing or half-built.
- Anything imitates a real organisation.
- Backdated commits, or any AI or tool attribution in commits, PRs or docs.
- The public demo can be vandalised permanently (see §9.3).

## 3. Constraints

- The stack must match the resume: Flutter/Dart, Node.js, Express, React, REST, JWT, SQL. TypeScript on the API and the web.
- Free-tier hosting only.
- Solo build. The order is fixed: resume features first, extras after.
- Dev machine: Windows 11, Node 22, Flutter 3.50 / Dart 3.14, local PostgreSQL 18, no Docker, no Android emulator. A real phone is needed to test the APK before release.
- The repo is private while being built. It must be made public, or the APK hosted elsewhere, before it is shared, because releases in a private repo are not downloadable by visitors.

## 4. Approaches considered

| Option | Trade-off | Result |
|---|---|---|
| **A. One monorepo: `api/`, `web/`, `mobile/`, `docs/`** | Two resume projects but one repo. Fixed with two portfolio case-study pages and two clear README sections | **Chosen** (user decision) |
| B. Two repos sharing one deployed API | Separate links, but the mobile app depends on the other repo and docs get duplicated | Rejected |
| C. ASP.NET Core + SQL Server | Matches AKU's stack but contradicts the resume | Rejected |

Sub-decision, the API contract: the API's validation schemas (zod) generate the OpenAPI document. The web generates its TypeScript types from that document. The Flutter app hand-writes `freezed` models and tests them against JSON fixtures the API test suite exports. This avoids the heavy Dart OpenAPI generator while still catching contract drift in CI.

## 5. Architecture

```mermaid
flowchart LR
  subgraph Clients
    W[React portal<br/>Vercel]
    M[Flutter app<br/>Android APK + web build]
  end
  W -- "/api/* rewrite<br/>(first-party cookie)" --> A
  M -- "HTTPS + Bearer JWT" --> A
  A[Express API<br/>TypeScript · Render] --> DB[(PostgreSQL<br/>Neon)]
  A --> S[(S3-compatible<br/>object storage)]
  A --> E[Email provider<br/>console in dev]
  GH[GitHub Actions] -. CI · nightly demo reset · release APK .-> A
```

### 5.1 Repository layout

```
staffhub/
  api/                 Express + TypeScript
    src/
      app.ts           builds the Express app (no listen) for tests
      server.ts        listen + graceful shutdown
      config/          env parsing with zod (fails fast on bad config)
      db/              pg pool, transaction helper, query helpers
      lib/             errors, logger, auth tokens, pagination, clock, storage, mailer
      middleware/      requestId, auth, requireRole, validate, rateLimit, errorHandler
      modules/<feature>/
        <feature>.routes.ts       HTTP + validation + OpenAPI registration
        <feature>.service.ts      business rules, transactions, authorisation of ownership
        <feature>.repository.ts   hand-written parameterised SQL only
        <feature>.schemas.ts      zod request/response schemas
      openapi/         document assembly, served at /docs
    db/migrations/     plain SQL up/down files (dbmate)
    db/seed/           demo data (TypeScript seed script)
    test/              Jest + Supertest against a real test database
  web/                 React 19 + Vite + TypeScript
  mobile/              Flutter app (existing starter, reworked)
  docs/                requirements, guides, runbook, ADRs, superpowers specs and plans
  design/tokens.json   shared design tokens (colour, type scale, radius, spacing)
  .github/workflows/   ci.yml, release-mobile.yml, demo-reset.yml
```

Root `package.json` uses npm workspaces for `api` and `web`. Flutter stays outside npm.

### 5.2 API layering rules

- Route → service → repository. A repository never imports a service, and a route never runs SQL.
- **Authorisation lives in the server.** `requireAuth` and `requireRole('admin')` sit on routes. Services enforce ownership (an employee sees only their own leave and tickets). Clients only hide UI.
- Every input is validated with zod at the route. Every SQL statement is parameterised.
- Errors use RFC 9457 `application/problem+json` with a stable machine `code` (for example `LEAVE_INSUFFICIENT_BALANCE`). Clients map codes to messages.
- A `Clock` is injected wherever "now" matters (tokens, leave year, SLA due dates), so tests are deterministic.
- Lists are paginated with `?page=&pageSize=` and return `{ items, page, pageSize, total }`.
- pino JSON logs with a request id. Passwords and tokens are redacted.
- Hardening: helmet, a CORS allowlist, rate limits on auth routes, a JSON body limit, upload type and size checks, `trust proxy` set for Render.

### 5.3 Libraries (API)

Express 5, `pg`, `dbmate` (SQL migrations), `zod` + `@asteasolutions/zod-to-openapi` + `swagger-ui-express`, `jsonwebtoken` (JWT; CommonJS, so it works with Jest without ESM flags), `cookie-parser`, `@node-rs/argon2` (argon2id hashing, prebuilt binaries), `pino` + `pino-http`, `helmet`, `cors`, `express-rate-limit`, `multer`, `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`. Tests: Jest + `@swc/jest` + Supertest. Lint: ESLint (typescript-eslint, strict) + Prettier.

## 6. Authentication and sessions

- Passwords are hashed with argon2id. Login is rate limited per IP and per email.
- **Access token:** a JWT signed with HS256, 15-minute lifetime, claims `sub`, `role`, `dept`. It is held in memory (web) or in secure storage (mobile).
- **Refresh token:** an opaque random value, stored only as a SHA-256 hash, 7-day lifetime, **rotated on every use**, grouped in a family. Reuse of a rotated token revokes the whole family (theft detection).
  - Web: an `httpOnly; Secure; SameSite=Lax` cookie scoped to `/api/auth`. The portal calls the API through a Vercel rewrite (`/api/* → Render`), so the cookie is first-party and not blocked by third-party-cookie rules.
  - Mobile: sent in the request body and kept in `flutter_secure_storage`. The API tells clients apart by the request header `X-Client-Type: mobile`. Without it, the refresh token only travels in the cookie.
  - Two web tabs can refresh at the same moment. When a token that was rotated less than 30 s ago is presented, the API answers `401 REFRESH_RACE` without revoking the family, and the web client retries once with the new cookie.
- Logout revokes the family. "Sign out everywhere" revokes all families. A deactivated user's tokens stop working on their next refresh, and their access token is rejected by an `is_active` check.
- Account flows: change password (needs the current one); admin-created users get a one-time set-password link; "forgot password" sends a reset link through the mailer (console in dev, a free email provider in prod).

## 7. Features

**R** = required by the resume. **X** = added for a production feel. All R items ship before any X item.

### 7.1 Identity, users and departments
- R: login, logout, roles `employee`/`admin`, server-side RBAC.
- R: admin user management: create, edit, deactivate/reactivate, change role, reset password.
- R (web): department pages with description, head, members, department news, department documents and quick links. Admin edits them.
- X: profile edit (phone, extension, location, avatar), forgot/reset password, sign out everywhere, CSV export of users.

### 7.2 Staff directory
- R (mobile, also web): searchable directory (full-text over name, title, department), filter by department, profile page.
- X: tap to call or email (mobile), reporting line (manager and direct reports).

### 7.3 News and announcements
- One `posts` table with `kind = news | announcement`.
  - **News** (R, web; also mobile): articles with a cover image, summary and Markdown body.
  - **Announcements** (R, mobile; also web): short notices that can be pinned, can target one department or everyone, and can require acknowledgement.
- R: admin creates, edits, schedules (`published_at`), archives.
- X: "I have read this" acknowledgement with read statistics for admins, plus full-text search.

### 7.4 Leave requests
- R: an employee submits a request (type, date range, optional half-day on single-day requests, reason). It is pending until an admin approves or rejects it with a note. The employee can cancel while it is pending.
- R: balances per leave type and year. Entitlement minus approved minus pending, computed by the SQL view `v_leave_balances`.
- Rules (enforced in the service, with database constraints as a backstop):
  - Working days exclude weekends and public holidays. A pure, unit-tested `countWorkingDays` function does this.
  - Requests are rejected when the balance is insufficient (`LEAVE_INSUFFICIENT_BALANCE`).
  - A request cannot overlap another pending or approved one. A Postgres exclusion constraint on `daterange` (`btree_gist`) enforces this.
  - Approval re-checks the balance inside a transaction with a row lock.
- X: team calendar ("who is away this week"), public holiday management, leave types and yearly entitlements managed by admins, CSV export.

### 7.5 Helpdesk
- R: tickets with category (IT, HR, Facilities, Finance), priority (low/medium/high/urgent), status (`open → in_progress → resolved → closed`, and `resolved → open` to reopen), a human reference (`HD-1042`), and comments.
- R: employees create and track their own tickets. Admins see the queue, assign, change status and priority.
- X: attachments, internal (admin-only) notes, a status history timeline, SLA due dates by priority with an overdue flag, and a 1–5 satisfaction rating on resolve.

### 7.6 Document library
- R: admin uploads into folders (optionally scoped to a department). Everyone downloads through short-lived signed URLs. Search and filter.
- X: version history (uploading a new version keeps the old ones), allowed file types (pdf, docx, xlsx, pptx, png, jpg), a 20 MB limit.

### 7.7 Cross-cutting extras (X)
- In-app notifications (bell plus unread count, polled every 60 s). They fire on leave decisions, ticket updates and new announcements, and are created in the same transaction as the event.
- Dashboards. Employee home: balances, open tickets, pinned announcements, upcoming holidays. Admin: pending approvals, tickets by status and priority, headcount by department, leave trend chart.
- Audit log of admin actions (who, what, before/after as JSON, IP), viewable in the admin panel.
- Global search on the web (people, posts, documents).
- Light and dark themes on both clients.

### 7.8 What each client covers

| Feature | Web portal | Mobile app |
|---|---|---|
| Login, profile, notifications | ✓ | ✓ |
| News | ✓ (primary) | ✓ |
| Announcements + acknowledge | ✓ | ✓ (primary) |
| Staff directory | ✓ | ✓ (primary) |
| Department pages | ✓ (primary) | read-only via the directory |
| Leave: request, balances, history | ✓ | ✓ (primary) |
| Leave: admin approve/reject | ✓ | ✓ |
| Helpdesk: create, track, comment | ✓ (primary) | ✓ (primary) |
| Helpdesk: admin queue and status | ✓ | ✓ (status and assign) |
| Document library | ✓ (primary) | — |
| Admin panel (users, departments, content, leave setup, holidays, audit log, dashboard) | ✓ | — |

Admins have real mobile actions (approve leave, work tickets, post an announcement), so the mobile admin role is substantive.

## 8. Data model (PostgreSQL)

Extensions: `citext`, `pgcrypto`, `btree_gist`. All ids are `uuid`. Every table has `created_at`/`updated_at`, and a trigger maintains `updated_at`.

| Table | Key columns and constraints |
|---|---|
| `departments` | name (unique), slug, description, head_user_id |
| `department_links` | department_id, label, url, position |
| `users` | email `citext` unique, password_hash, full_name, job_title, phone, extension, location, avatar_key, department_id, manager_id, role (`employee`/`admin`), is_active, is_demo_protected, hired_on, search tsvector (generated) + GIN |
| `refresh_tokens` | user_id, family_id, token_hash unique, expires_at, revoked_at, replaced_by |
| `password_tokens` | user_id, purpose (`invite`/`reset`), token_hash, expires_at, used_at |
| `posts` | kind, title, summary, body_md, cover_key, department_id (null = everyone), is_pinned, requires_ack, status (`draft`/`published`/`archived`), published_at, author_id, search tsvector + GIN |
| `post_acknowledgements` | (post_id, user_id) PK, acknowledged_at |
| `leave_types` | code unique, name, default_days, is_paid, colour |
| `leave_entitlements` | (user_id, leave_type_id, year) unique, days `numeric(4,1)` |
| `public_holidays` | date unique, name |
| `leave_requests` | user_id, leave_type_id, period `daterange`, half_day, working_days `numeric(4,1)`, reason, status, decided_by, decided_at, decision_note; EXCLUDE USING gist (user_id WITH =, period WITH &&) WHERE status IN (pending, approved) |
| `v_leave_balances` (view) | user, type, year, entitled, approved, pending, available |
| `tickets` | ref_number (sequence → `HD-####`), requester_id, assignee_id, category, priority, status, subject, description, due_at, resolved_at, satisfaction |
| `ticket_comments` | ticket_id, author_id, body, is_internal |
| `ticket_events` | ticket_id, actor_id, type, from_value, to_value |
| `ticket_attachments` | ticket_id, storage_key, file_name, mime, size_bytes |
| `document_folders` | name, parent_id, department_id |
| `documents` | folder_id, title, description, department_id, current_version_id, search tsvector + GIN |
| `document_versions` | document_id, version_no, storage_key, file_name, mime, size_bytes, uploaded_by |
| `notifications` | user_id, type, title, body, link, read_at |
| `audit_log` | actor_id, action, entity_type, entity_id, changes jsonb, ip, at |

Migrations are forward-only SQL files (dbmate) with down sections for local use only. The seed script builds the demo organisation: about 8 departments, about 60 people, 3 months of posts, leave and tickets, and sample PDFs.

## 9. Deployment and operations

### 9.1 Hosting (free tiers)
- **Web portal:** Vercel (`vercel.json` rewrite `/api/*` → API).
- **Mobile web build** (phone-frame demo): a second Vercel project. It calls the API with Bearer tokens (CORS allowlisted).
- **API:** Render free web service, Node 22. Free services sleep after inactivity. The clients show a "waking the server…" state, and the portfolio page pings `/health` on load.
- **Database:** Neon free Postgres (it suspends when idle and resumes in about a second).
- **Object storage:** an S3-compatible free tier (Cloudflare R2, Backblaze B2 or Supabase Storage). Pick at deploy time after checking current free-tier terms; the code only knows a `FileStorage` interface (local disk in dev).
- **APK:** built and signed by a GitHub Actions workflow on a `v*` tag, attached to a GitHub Release.

Current free-tier limits are checked again at deploy time. Hosts are a deployment detail behind config and can be swapped without code changes.

### 9.2 Environments and config
`development` (local Postgres 18, local disk storage, console mailer), `test` (a separate local database, truncated between tests), `production`. All config comes from environment variables validated at startup, and `.env.example` documents each one.

### 9.3 Public demo safety
- Demo logins (`employee@…`, `admin@…`) carry `is_demo_protected`. They cannot change their email or password, be deactivated or be deleted.
- `DEMO_MODE=true` shows a banner, limits upload size, and blocks outbound email except to seeded addresses.
- A nightly GitHub Actions job resets and reseeds the demo database.

### 9.4 CI (GitHub Actions)
- `api`: install, lint, typecheck, start the Postgres service, migrate, run Jest with coverage, export the OpenAPI spec and JSON fixtures.
- `web`: lint, typecheck, Vitest, build. Playwright smoke runs against the built app with the API (login, request leave, admin approves).
- `mobile`: `dart format --set-exit-if-changed`, `flutter analyze --fatal-infos`, `flutter test`, contract tests against the API fixtures.
- Branch protection on `main` requires green CI.

## 10. Web portal design

React 19, Vite, TypeScript strict, React Router (data routers), TanStack Query (server state, with refresh-on-401 handled in one fetch wrapper), react-hook-form + zod, Tailwind CSS + shadcn/ui (Radix primitives, accessible by default), TanStack Table for admin tables, Recharts for dashboards, `react-markdown` for post bodies. Types are generated from OpenAPI (`openapi-typescript`). Tests: Vitest + Testing Library + MSW, Playwright smoke.

Structure is feature-first (`src/features/<feature>/{api,components,routes}`), with `src/app` for the shell, router, auth provider and layout. Admin routes live under `/admin` behind a role guard (the server still enforces).

## 11. Mobile app design

Follows the house Flutter conventions:
- Feature-first, layered View → ViewModel (Riverpod 3 `Notifier`/`AsyncNotifier`) → Repository → API service.
- `dio` with one auth interceptor that does single-flight refresh on 401. `freezed` + `json_serializable` models.
- A sealed `Result<T, Failure>` for repository calls, with failures mapped from API problem codes.
- `go_router` with an auth redirect and a `StatefulShellRoute` for bottom navigation (NavigationRail on wide screens).
- `flutter_secure_storage` for the refresh token, an injected `Clock`, strings in ARB via `gen_l10n`.
- Semantics on every interactive node. `very_good_analysis` lint. The existing `material_ui` package is kept.
- Tabs: Home · News · Directory · Leave · Helpdesk. Profile and notifications sit in the app bar. Admins get an Approvals section and ticket actions.
- Tests: unit tests for repositories and notifiers (mocktail), widget tests per screen, golden tests for key screens, one integration test of login → request leave.

## 12. Visual design

One token set (`design/tokens.json`) feeds both the Tailwind theme and a Flutter `ThemeExtension`. A calm, clinical-professional look suits a healthcare employer: a neutral base, one confident primary colour, generous spacing, clear status colours that always pair with an icon and label. The detailed direction is chosen during the web build using the frontend-design skill, then mirrored in Flutter. The fictional organisation's name is chosen and checked against real organisations before seeding.

## 13. Documentation (resume claim: "documented requirements and procedures")

`docs/requirements.md` (user stories with acceptance criteria and IDs), `docs/architecture.md`, `docs/api.md` (pointer to Swagger plus auth flow), `docs/user-guide.md`, `docs/admin-guide.md`, `docs/runbook.md` (local setup, env vars, migrations, deploy, demo reset, backup and restore, secret rotation, troubleshooting), `docs/adr/` (one short ADR per major decision), `CHANGELOG.md`, and a README with screenshots, demo links and the diagram.

## 14. Build order

1. Foundation: monorepo, tooling, CI skeleton, API skeleton, DB, auth.
2. API features: users and departments → posts → directory → leave → helpdesk → documents → notifications, audit, dashboards.
3. Web portal: shell and auth → employee features → admin panel.
4. Mobile app: shell and auth → announcements, news, directory → leave → helpdesk → admin actions.
5. Deploy, demo safety, APK release, docs, README media.
6. X extras not already folded into the phases above.

## 15. Calls made by the builder (please check)

- PostgreSQL over MySQL. It's in the original design; it also brings exclusion constraints, `daterange` and generated tsvector columns, which show strong SQL.
- `dbmate` for plain-SQL migrations, and hand-written SQL with no ORM.
- Jest for the API (kept from the original design) and Vitest for the web (native to Vite).
- One `posts` table serves both "news" and "announcements".
- Notifications are polled, not pushed. Push (FCM) and Server-Sent Events are later work.
- The mobile web build is deployed as a recruiter-friendly demo next to the APK.
- Admins approve leave. There is no manager role, because roles beyond employee/admin are a non-goal.
- The repo stays private until the user makes it public for sharing.
