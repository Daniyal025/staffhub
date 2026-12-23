# StaffHub Roadmap

**Spec:** `docs/superpowers/specs/2026-12-02-staffhub-design.md`

> **Status (5 Dec 2026):** StaffHub is now a multi-organisation platform. See `docs/superpowers/specs/2026-12-05-multi-organisation-design.md`. Its §11 replaces the numbering below and now governs. In short:
> - three new plans come after Plan 02:
>   - 03 Tenancy core: `2026-12-05-plan-03-tenancy-core.md`;
>   - 04 Sign-up and sandboxes;
>   - 05 Lifecycle and operator;
> - the old Plans 03–11 below become 06–14, with the changes listed in that §11.
>
> Plans 01 and 02 are merged.
>
> 6 Dec 2026: Plan 03 (tenancy core) is built: every organisation's data is isolated by row-level security, and the seed creates two sample workspaces.
>
> 7 Dec 2026: Plan 04 (sign-up and sandboxes) is built: any organisation can create and verify its own workspace, 24-hour demo sandboxes are available, and all mail goes through a capped outbox.
>
> 8 Dec 2026: Plan 05 (lifecycle and operator) is merged. Plan 06 (posts and notifications) is built: each workspace has news and announcements with scheduling, acknowledgements and read statistics, and in-app notifications; demo and sample workspaces come with posts.
>
> 9 Dec 2026: Plan 06 is merged. Plan 07 (leave) is built: each workspace has its own leave types, entitlements and public holidays; people request and cancel leave with a live working-day count; line managers or admins approve or reject it; admins list, export and see balances; everyone sees a team calendar of who is away. Demo and sample workspaces come with three months of leave.
>
> 9 Dec 2026: Plan 07 is merged. Plan 08 (helpdesk, documents, dashboards and search) is built: each workspace has its own ticket categories and `HD-####` numbers, tickets with SLA due times, assignment, comments, internal notes, attachments and ratings; a document library with department-scoped folders, versions and signed downloads within a storage quota; employee and admin dashboards; and one search across people, posts and documents. Demo and sample workspaces come with tickets and documents, and the API exports contract fixtures for the mobile app.
>
> 12 Dec 2026: Plan 08 is merged. Plan 09 (web foundation) is built: the React portal serves every workspace at `/w/<slug>`, with sign-up and email verification, "Try a demo" with a persona switch, the getting-started checklist, the home page's "Needs you" queue, news with acknowledgements, the directory and departments, leave with approvals and the team calendar, the helpdesk, the document library, search, notifications, light and dark themes, the profile and account settings, and the public account-deletion page.
>
> 16 Dec 2026: Plan 09 is merged. Plan 10 (web admin) is built: admins and owners have an admin panel with the dashboard and its charts, users with the CSV invite import, departments, the post editor, leave setup, the ticket queue, the documents admin and the audit log; the owner sets the logo, transfers ownership and deletes the workspace, with a 7-day grace period they can cancel; the platform operator has a console for workspaces and abuse reports; and Playwright tests walk leave and the helpdesk end to end in CI.
>
> 16 Dec 2026: Plan 10 is merged. Plan 11 (mobile foundation) is built: the Flutter app enters a workspace and signs in with bearer tokens kept in secure storage, finds a workspace by email, resets a password, and opens a demo behind the bot check in a WebView; it has home, news with acknowledgements, the staff directory, notifications, your profile with light and dark themes, sign-out everywhere, account deletion and the demo persona switch; and a contract test decodes every API answer it reads from the API's fixtures.
>
> 23 Dec 2026: Plan 11 is merged. Plan 12 (mobile leave, helpdesk and admin actions) is built: the app's bar has five tabs; employees see their leave balances, request leave with a live working-day count and cancel it, and raise and follow helpdesk tickets with files, comments, a timeline and a rating; approvers approve or reject leave; admins work the ticket queue and post a quick announcement; notifications and Home open leave and tickets; the API says when a session ended because the account was disabled; goldens pin the key screens in light and dark; and one acceptance story requests leave end to end, in CI and on an Android emulator.

The spec covers four subsystems, so it ships as eleven plans. Each plan ends in working, tested software on `main`. Only Plan 01 is written in full now. Each later plan is written in detail when the one before it is merged, so it can use the real interfaces rather than guessed ones. The outlines below fix each plan's scope, its exit criteria and the skills that govern it.

## Milestones

| Milestone | Plans | What exists afterwards |
|---|---|---|
| **M1: API complete** | 01–05 | Every endpoint for every R and X feature, with tests, OpenAPI and seeded demo data |
| **M2: Web portal** | 06–07 | Employee portal and admin panel running against the local API, with a Playwright smoke test |
| **M3: Mobile app** | 08–09 | Android and web builds of the Flutter app with every mobile feature |
| **M4: Live** | 10–11 | Deployed demo, APK release, docs, README media, portfolio pages |

Rules for every plan:
- TDD: write the failing test, make it pass, commit.
- Conventional commit messages, committed and pushed as the repo owner.
- No AI or tool attribution anywhere.
- CI must be green before the next plan starts.

---

## Plan 01: Foundation and authentication (API) [written]
File: `2026-12-02-plan-01-foundation-auth.md`.

Covers the monorepo and tooling, the API skeleton, env config, the Postgres connection and migrations, the error model, the clock, password hashing, JWT and refresh rotation, login/refresh/logout/me/change-password, RBAC middleware, OpenAPI with Swagger, a minimal seed and CI.

**Exit:** the CI `api` job is green, and a manual `curl` login against the local API returns tokens.

## Plan 02: People: users, departments, directory, audit (API)
- `lib/audit.ts`: `recordAudit(q, entry)`, used by every admin mutation from here on.
- `Mailer` interface (console transport, plus a provider transport later), and `password_tokens` flows: admin invite (set-password link), forgot password, reset password.
- `FileStorage` interface with a local-disk implementation (S3 comes in Plan 10), used here for avatars.
- Departments CRUD and `department_links`. Department page endpoint: details, head, members, links. Department news and documents are added to it in Plans 03 and 05.
- Admin users: list with filters and pagination, create (sends invite), edit, change role, deactivate/reactivate (revokes tokens), reset password, CSV export. `is_demo_protected` guard.
- Directory: full-text search on the generated `search` column, department filter, profile with manager and direct reports. Profile self-edit and avatar upload.
- Full demo seed: about 8 departments and about 60 people. The fictional organisation name is checked against real organisations first.

**Exit:** RBAC tests prove an employee gets 403 on every admin route and 404 on other people's private data.

## Plan 03: Posts and notifications (API)
- Migration: `posts`, `post_acknowledgements`, `notifications`.
- News and announcements CRUD for admins: draft/publish/archive, schedule via `published_at`, pin, department audience, cover upload.
- Feed for employees: only published posts visible to their department, pinned first, full-text search, `?kind=`.
- Acknowledge, plus read statistics for admins.
- `notify(q, {userIds, type, title, body, link})` inside the caller's transaction. List, unread count, mark read and mark all read.

**Exit:** a scheduled post is invisible before `published_at` (tested with `FixedClock`), and a department-scoped post is invisible to other departments.

## Plan 04: Leave (API)
- Migration: `leave_types`, `leave_entitlements`, `public_holidays`, `leave_requests` with the `btree_gist` exclusion constraint, and the `v_leave_balances` view.
- Pure `countWorkingDays(start, end, holidays, halfDay)`, unit-tested against a table of cases (weekends, holidays, half day, year boundary).
- Request, cancel, list mine, balances. Admin: queue, approve/reject with note (re-checks the balance under a row lock), types, entitlements, holidays, CSV export.
- Team calendar: approved leave in a date range, by department.
- Notifications on decisions. Audit on admin actions.

**Exit:** tests show that overlapping requests return 409 `LEAVE_OVERLAP`, insufficient balance returns 422 `LEAVE_INSUFFICIENT_BALANCE`, and approving two requests at once cannot overdraw a balance.

## Plan 05: Helpdesk, documents, dashboards, search (API)
- Tickets: `HD-####` reference sequence, category, priority, SLA `due_at` from priority (urgent 4 h, high 1 d, medium 3 d, low 5 d), a status state machine with allowed transitions, assignment, comments with internal notes, an events timeline, attachments, a satisfaction rating.
- Documents: folders, upload, versioning, signed download URLs from `FileStorage`, type and size checks, search, department scoping.
- Dashboards: employee summary and admin summary (one endpoint each, with SQL aggregates).
- Global search across people, posts and documents. OpenAPI JSON fixtures are exported for the mobile contract tests.

**Exit:** M1. `api/openapi.json` is complete, and the fixtures are written to `api/test/fixtures/contracts/`.

## Plan 06: Web portal foundation and employee features
Skills: `frontend-design` (visual direction), `design:design-system` (tokens).
- `design/tokens.json` → Tailwind theme. Vite + React 19 + TS strict, ESLint, Vitest, MSW.
- `openapi-typescript` types plus one `apiFetch` wrapper (refresh on 401, `REFRESH_RACE` retry once, problem-code → message map).
- Auth provider, login page with one-click demo buttons, the shell (sidebar, top bar, notifications bell, global search, theme toggle).
- Employee features: home dashboard, news and announcements, directory, department pages, leave (balances, request, history, team calendar), helpdesk, document library, profile.
- `vercel.json` rewrite for local parity (Vite proxy `/api` → `localhost:4000`).

**Exit:** Vitest is green, and every employee feature works against the local API.

## Plan 07: Web admin panel and end-to-end tests
- `/admin`: dashboard with charts, users (table, invite, role, deactivate, reset, export), departments and links, posts editor (Markdown preview, schedule, pin, audience, read stats), leave queue, types, entitlements and holidays, ticket queue, documents and folders, audit log viewer.
- Playwright smoke: employee requests leave → admin approves → employee sees an approved balance and a notification. Plus a ticket round trip.

**Exit:** M2. Playwright runs in CI.

## Plan 08: Mobile foundation, auth, read features
Skills, in this order: `flutter:flutter-conventions-index`, `flutter:project-structure-and-packages`, `flutter:lint-and-style-config`, `flutter:codegen-and-toolchain`, `flutter:app-startup-and-bootstrap`, `flutter:state-management-riverpod`, `flutter:error-handling-typed-results`, `flutter:navigation-and-routing`, `flutter:design-system-structure`, `flutter:adaptive-layout`, `flutter:i18n-rtl-l10n`, `flutter:accessibility-as-code`, `flutter:ui-states-and-feedback`, `flutter:testing-strategy`.
- Rework `mobile/`: app id `com.staffhub.mobile`, `very_good_analysis`, Riverpod 3, go_router, dio, freezed, json_serializable, flutter_secure_storage, gen_l10n, theme from `design/tokens.json`.
- Composition root, `ApiClient` with auth interceptor (single-flight refresh), `Result`/`Failure`, `Clock`.
- Login (demo buttons), shell (bottom nav / rail), home, announcements (acknowledge), news, directory (search, profile, call/email via `url_launcher`), notifications, profile, theme.
- A "waking the server" state for cold starts.

**Exit:** `flutter analyze --fatal-infos` and `flutter test` are green, and the app runs on Windows desktop and Chrome against the local API.

## Plan 09: Mobile leave, helpdesk, admin actions
Skills: `flutter:forms-and-input`, `flutter:async-safety`, `flutter:widget-golden-and-a11y-testing`, `dart-flutter:flutter-add-integration-test`, `flutter:flutter-performance`.
- Leave: balances, request form (date range, half day, live working-day count), history, cancel.
- Helpdesk: list, create with an attachment (`file_picker`), detail with comments and timeline, rating.
- Admin: approvals queue (approve/reject with note), ticket status and assignment, quick announcement.
- Contract tests decode every API fixture into the Dart models. Goldens for key screens. One integration test: login → request leave.

**Exit:** M3.

## Plan 10: Deployment, demo safety, releases
Skills: `railway:use-railway` only if Railway is chosen over Render, `flutter:release-and-store-shipping`, `flutter:ci-pipeline-and-gates`.
- Check current free tiers again. Then set up Neon, Render, an S3-compatible bucket (`S3FileStorage`), a mail provider, and two Vercel projects (portal and mobile web build with phone frame).
- `DEMO_MODE` banner and limits, `demo-reset.yml` nightly reseed, production CORS and cookie settings, `/health` for the warm-up ping.
- `release-mobile.yml`: signed APK on a `v*` tag → GitHub Release. Keystore in repo secrets, never committed.
- Branch protection on `main`.

**Exit:** M4a. Both demo URLs work with demo logins, and the `v1.0.0` APK installs on a real phone.

## Plan 11: Documentation and showcase
Skills: `design:ux-copy`, `design:design-critique`, `flutter:design-review-workflow`.
- `docs/requirements.md` (user stories with IDs and acceptance criteria, mapped to tests), `architecture.md`, `api.md`, `user-guide.md`, `admin-guide.md`, `runbook.md`, `adr/0001…`, `CHANGELOG.md`.
- README: what it is, live links, demo logins, architecture diagram, screenshots, a 60–90 s recording, how to run locally, tests and CI badges.
- A design and QA review pass across web and mobile.
- Portfolio case-study pages: one per resume project. This needs the user's go-ahead to open the portfolio folder.
- Make the repo public (the user's decision).

**Exit:** M4. Every resume bullet maps to a feature, a test and a doc section in `docs/requirements.md`.
