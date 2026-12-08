# StaffHub

[![CI](https://github.com/Daniyal025/staffhub/actions/workflows/ci.yml/badge.svg)](https://github.com/Daniyal025/staffhub/actions/workflows/ci.yml)

StaffHub is an employee services platform for a fictional organisation. One Node.js/Express REST API, secured with JWT and backed by PostgreSQL, serves two clients: a React intranet portal (news, department pages, document library, helpdesk, admin panel) and a Flutter mobile app (announcements, staff directory, leave requests, helpdesk tickets).

> Work in progress. The design is in `docs/superpowers/specs/` and the build plan in `docs/superpowers/plans/`.

## Repository layout

| Folder    | What it holds                                                           |
| --------- | ----------------------------------------------------------------------- |
| `api/`    | Express + TypeScript REST API, SQL migrations, seed data, tests         |
| `web/`    | React portal (coming next)                                              |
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

No request sends mail itself. Messages are queued in the `email_outbox` table, and a dispatcher started with the API sends them in the background, under the daily caps in `api/.env.example`. A message whose link has died while it waited (a reset link lasts 1 hour) is marked `expired` and never sent. The only mailer so far is a console mailer, in every environment, so a queued message appears in the API log instead of being delivered; the real transport arrives with deployment, and until then the API logs a warning when it starts in production. Links and tokens in it are redacted unless you set `MAIL_LOG_FULL_TEXT=true` in `api/.env` (refused when `NODE_ENV=production`). Set it to read a verification or password-reset link while testing sign-up.

Without `TURNSTILE_SECRET_KEY`, sign-up and demo sandboxes use an allow-all bot check and the API logs a warning the first time one of those requests is made. The key is required in production.

## API endpoints

All routes are under `/api/v1` and documented in full at `/docs`.

- `auth`: login, refresh, logout, logout-all, me, change-password, forgot-password, reset-password, and `password-tokens/{token}` to check an invite or reset link.
- `signup`: check a workspace name (`/signup/workspace-availability`), create a workspace (`POST /signup`), verify it from the emailed link together with the password chosen at sign-up (`/signup/verify`), and resend the link (`/signup/resend`, 5 links per workspace in all by default, set by `SIGNUP_VERIFY_MAILS_MAX`).
- `sandboxes`: open a 24-hour demo workspace (`POST /sandboxes`) and switch persona inside it (`POST /sandbox/persona`). Sandboxes send no mail.
- `departments`: list and read departments with their head and links (any signed-in user).
- `directory`: search staff and read a profile with manager and direct reports.
- `me`: edit your own contact details (`PATCH /me/profile`) and upload or remove your avatar (`/me/avatar`).
- `admin/users` (admin only): list, invite, edit, deactivate, reactivate, reset a password, and export CSV (`/admin/users/export.csv`).
- `admin/departments` (admin only): create, edit and delete departments and manage their links.

## Tests and checks

```bash
npm test -w api            # Jest + Supertest against the test database (migrations run automatically)
npm run lint -w api        # ESLint (typescript-eslint strict)
npm run typecheck -w api   # tsc --noEmit
npm run format:check       # Prettier
```

CI runs all of these on every push, against a PostgreSQL 18 service container, and checks that `api/openapi.json` matches the code.
