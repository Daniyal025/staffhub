# StaffHub: Multi-Organisation Platform Design

**Date:** 5 December 2026 · **Status:** for approval · **Amends:** `2026-12-02-staffhub-design.md` (the base spec). Where the two disagree, this document wins. Everything it does not mention stays as the base spec says.

## 1. Intent

StaffHub changes from an employee portal for one fictional organisation into a platform that **any organisation can sign up for and use**: companies, hospitals, schools, offices. Each organisation gets its own private workspace, with its own staff, departments, leave rules, helpdesk and documents.

The Android app ships on the **Google Play Store**. The web portal and a public product website go **live on the owner's own domain** and are indexed by Google.

**Why:** StaffHub stays a portfolio project, not a business. There is no revenue goal, no payments and no sales. The owner is an AI engineer, and their time is only worth spending if the result reads as serious software engineering. A multi-organisation product with database-enforced data isolation, self-serve sign-up, a Play Store listing and a public site is a much stronger claim than a single-company demo. Every resume claim must still be true in the code.

## 2. Goals, non-goals, anti-goals

**Goals**
1. A new organisation can sign up, verify its email and start inviting staff in about a minute, with no help from the operator.
2. Organisations are isolated by the database itself (Postgres row-level security), not only by application code. Tests prove that one organisation can never read or change another's data.
3. Sign-up has safeguards against bots, spam and abuse: a bot check, email verification, rate limits, per-workspace size limits and automatic clean-up of abandoned workspaces.
4. Starter templates (Company, Healthcare, Education, Other) give a new workspace sensible departments, leave types and helpdesk categories.
5. A "Try it" button gives every visitor their own throwaway demo workspace, filled with seeded data and deleted after 24 hours.
6. The Android app is published to production on Google Play, and it meets Play's policies.
7. A public product website ranks in Google for the product name and passes basic SEO and performance checks.
8. Every resume feature from the base spec still ships.

**Non-goals**
- Billing, payments, paid plans or a pricing page. The product is free.
- SAML/OIDC single sign-on, SCIM provisioning, per-organisation custom domains, data residency choices, compliance certifications (SOC 2, ISO 27001, HIPAA).
- One login spanning several organisations. An account belongs to exactly one organisation. The same email address may hold separate accounts in different organisations.
- Renaming built-in terms per organisation (a hospital still sees "Department", not "Ward").
- iOS App Store release. Push notifications (FCM) stay later work, as in the base spec.
- Automatic public-holiday import by country.

**Anti-goals (a failure even if it runs)**
- Any path where one organisation's data reaches another: a query, a search result, a file URL, a CSV export, an email, a log line.
- Sign-up becomes a spam relay, or outbound email ruins the domain's sending reputation.
- Marketing copy claims what isn't true ("HIPAA compliant", "enterprise-grade SLA", made-up customer logos or numbers).
- A product name that collides with a real product or trademark (see §12).
- Hosting costs that surprise the owner.

## 3. Constraints

- Everything in the base spec §3 still applies, with one change: hosting comes from the owner's GitHub Student Developer Pack offers rather than only free tiers. The exact providers are chosen in the deployment plan. Student credits expire, so the system must stay portable: all hosts sit behind environment config, as before.
- Student Pack offers are generally for learning and non-commercial use. That fits, because StaffHub is free and makes no money. The deployment plan re-checks each offer's terms.
- **Postgres 15 or later** in every environment. The design relies on `ON DELETE SET NULL (column)` with composite foreign keys (§5.3) and on row-level security. Local development already runs 18.
- Google Play (verify current rules when the mobile release plan is written):
  - a one-time $25 developer registration, paid by the owner;
  - new personal developer accounts must run a closed test with at least 12 testers, opted in for 14 continuous days, before applying for production access;
  - a privacy-policy URL, a Data safety form and a content rating;
  - account deletion both inside the app and through a web page;
  - an Android App Bundle (AAB) signed with an upload key under Play App Signing;
  - the current target API level requirement.
- Solo build. The added work costs three extra plans (§11), plus changes inside later plans.

## 4. Approaches considered (data isolation)

| Option | Trade-off | Result |
|---|---|---|
| **A. Shared tables, each row tagged `org_id`, isolation enforced by Postgres row-level security** | One database and one schema, so it's cheap to host. A forgotten filter in code cannot leak, because the database hides other organisations' rows. Costs: every request runs inside an organisation-scoped transaction, and Plans 01–02 code moves to it | **Chosen** (owner's decision) |
| B. Shared tables, `org_id` filtered only in application code | Simplest and fastest to build, but one missing `where org_id = …` leaks data between strangers. A weaker engineering story | Rejected |
| C. A schema or database per organisation | Strongest isolation, but every migration runs once per organisation, database connections multiply, and per-visitor demo workspaces would create thousands of schemas. Poor fit for student or free hosting | Rejected |

## 5. Tenancy architecture

### 5.1 Organisations

A new `organizations` table:

| Column | Notes |
|---|---|
| `id` | uuid |
| `slug` | `citext`, unique, 3–32 chars, `^[a-z0-9]+(-[a-z0-9]+)*$`, not in the reserved list (§6.4). Shown to users as the **workspace name** and used in URLs. It cannot be changed after creation (keeps links and the mobile app's saved workspace stable) |
| `name` | display name |
| `template` | `company` / `healthcare` / `education` / `other` |
| `status` | `pending_verification` / `active` / `suspended` / `pending_deletion` |
| `is_sandbox`, `expires_at` | for "Try it" demo workspaces (§7) |
| `max_users` | default 50 active users |
| `storage_quota_bytes` | default 500 MB |
| `logo_key` | optional |
| `last_active_at` | updated at most once an hour, on sign-in or refresh |
| `deletion_requested_at` | set when the owner asks to delete the workspace |

The `organizations` table is not row-level-secured per organisation. The application role reads it only through the narrow paths in §5.5.

### 5.2 Every tenant table carries `org_id`

Every existing and future table holding organisation data gets `org_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE`. That covers users, departments, department links, tokens, audit, posts, leave, tickets, documents, notifications and the rest. Child rows whose parent already carries `org_id` still get their own copy, because row-level security policies must not depend on joins.

Uniqueness becomes per organisation:
- `users (org_id, email)`
- `departments (org_id, name)` and `(org_id, slug)`
- and the same pattern for every future natural key. The ticket reference `HD-####` becomes a per-organisation counter, not a global sequence.

Token hashes stay globally unique.

### 5.3 Cross-organisation references are impossible by construction

Every tenant table gets `UNIQUE (org_id, id)`. Every reference between tenant tables becomes a **composite foreign key** that includes `org_id`, for example `FOREIGN KEY (org_id, manager_id) REFERENCES users (org_id, id) ON DELETE SET NULL (manager_id)`. So even code running with the wrong context cannot point a row at another organisation's row. The column-list form of `SET NULL` keeps `org_id` intact; that is why Postgres 15 or later is required.

### 5.4 Row-level security

- Three database roles, none of which needs the `BYPASSRLS` attribute (some managed Postgres hosts don't allow it):
  - the **owner/migration role**, which runs migrations and owns the tables;
  - **`staffhub_app`**, which the API's request handlers connect as. It does not own any table and has only the grants it needs;
  - **`staffhub_platform`**, used only by the `platform/` module (§5.5).
- The two application roles are cluster-level objects, so a setup script creates them, not a migration. The runbook, the CI and the test setup all run that script, and migrations only grant privileges to the roles.
- Every tenant table gets `ENABLE` and `FORCE ROW LEVEL SECURITY` with two policies:
  - `tenant_isolation`, applying `TO staffhub_app` for all commands:
    - `USING (org_id = current_setting('app.org_id', true)::uuid)`
    - `WITH CHECK (org_id = current_setting('app.org_id', true)::uuid)`
  - `platform_access`, applying `TO staffhub_platform` with `USING (true) WITH CHECK (true)`.

    Its table grants are limited to what sign-up, sandboxes, the jobs and the operator console need. Most tenant tables are granted only `SELECT` and `DELETE`, plus `INSERT` on the tables that sign-up and sandbox seeding write. Operator metadata (§9) comes from count and size queries, never from content columns.
- When no organisation is set, the setting is null and the policy matches nothing. **The system fails closed.**
- The API sets the organisation per transaction with `select set_config('app.org_id', $1, true)`. Transaction-local settings stay safe behind a transaction-mode connection pooler.

### 5.5 How the API runs queries

- `Db` gains `forOrg(orgId): OrgDb`.
  - `OrgDb.withTransaction(fn)` opens a transaction, sets `app.org_id` as its first statement, then runs `fn`.
  - Repositories on organisation data receive the transaction client only.
  - The plain pool `query` remains only for `ping` and platform code. The builder decides how to stop request code from reaching it: a type split, an ESLint restriction, or both.
- **Authenticated requests:** the access token (JWT) gains an `org` claim. `requireAuth` puts `orgId` on the request, and every handler runs its work in `db.forOrg(req.auth.orgId)`.
- **Unauthenticated entry points** must learn the organisation before touching tenant tables:
  - *Login:* the client sends the workspace slug with the email and password. The API resolves the slug to an `org_id` with one read of `organizations` (active workspaces only), then continues inside that organisation's context.
  - *Refresh tokens and password/verification tokens:* the token string carries the organisation, as `<orgId>.<secret>`. The stored hash covers the whole string. The API parses out the organisation, sets the context, then looks up the hash.
  - *Signed file URLs:* storage keys are prefixed `orgs/<orgId>/…`. The signed payload covers the key, so a link cannot be pointed at another organisation's prefix.
- **Platform work** uses a second, separate pool, connected as `staffhub_platform`, and is limited to a `platform/` module. Platform work means sign-up, sandbox creation, the clean-up jobs and the operator console. A test or lint rule ensures request handlers outside `platform/` never import it.
- **Bot check on every client.** The sign-up and "Try a demo" endpoints require a valid Turnstile token from every caller. There is no unprotected mobile path. The Flutter app shows the Turnstile widget in a small WebView; on the Flutter web build it is embedded directly. The API verifies the token server-side with Cloudflare before doing anything else.

### 5.6 Proving isolation (required tests)

1. **Database level:**
   - as `staffhub_app` with no organisation set, every tenant table returns zero rows;
   - with organisation A set, only A's rows come back;
   - inserting or updating a row with B's `org_id` fails the `WITH CHECK`.
   The suite enumerates tenant tables from the catalogue, so a new table without a policy fails the build.
2. **API level, a cross-organisation sweep** like the existing RBAC sweep:
   - two seeded organisations;
   - for every route in the OpenAPI document, an admin of A calls it with B's ids and gets 404;
   - search, lists and CSV exports never contain B's rows.
3. **Token level:** a refresh, reset or verification token from A, edited to claim organisation B, is rejected.

## 6. Sign-up and safeguards

### 6.1 Flow

1. **Create a workspace**, on the public site or in the app. The form takes:
   - organisation name;
   - workspace name, with a live availability check;
   - template;
   - the owner's full name, email and password;
   - a Cloudflare Turnstile bot check (a free CAPTCHA alternative).
2. The workspace is created as `pending_verification`, and a verification email is sent. The link is valid for 24 hours and can be resent with a cooldown.
3. Clicking the link activates the workspace and signs the owner in.
4. The owner lands on an **onboarding checklist**:
   - invite people (one by one, or a CSV of name, email, department and role);
   - review departments, leave types, helpdesk categories and public holidays;
   - upload a logo.

### 6.2 Roles

- **`owner`:** exactly one per organisation, the person who signed it up. The owner has every admin right, and only the owner can transfer ownership or delete the workspace. Transfer goes to an active admin.
- **`admin`:** as in the base spec.
- **`employee`:** as in the base spec.
- **Line managers** are not a role. Anyone with active direct reports (`manager_id`) can approve or reject those reports' leave. When a requester has no active manager, any admin decides. Admins can always decide. This replaces the base spec's "only admins approve leave".

### 6.3 Limits and abuse controls

| Control | Value |
|---|---|
| Workspace creation | 3 per IP per day, 1 pending per email address |
| Unverified workspace | deleted after 7 days |
| Active users per workspace | 50 (`max_users`) |
| Storage per workspace | 500 MB (`storage_quota_bytes`); 20 MB per file, as before |
| Invitations | 100 per workspace per day |
| All outbound email | a per-workspace daily cap (200) and a global daily cap set from the mail provider's limit; once a cap is reached, mail is queued or refused with a clear error, never silently dropped |
| Inactive workspace | no sign-in for 180 days → warning email to the owner → deleted 30 days later unless someone signs in |
| Abuse | a "Report abuse" link on the public site; the operator can suspend a workspace, which blocks sign-ins and outbound mail |

Plan 10's carried-forward mail items now land here: redact tokens from the console mailer, send password-reset mail outside the request path, and add a per-user cooldown on reset mail. The base spec's `DEMO_MODE` outbound allow-list is replaced by §7 (sandboxes send no email).

### 6.4 Workspace names

- Reserved names include `www`, `app`, `api`, `admin`, `demo`, `try`, `help`, `support`, `status`, `docs`, `blog`, `mail`, `static`, `assets`, the product name and similar. The builder keeps the list in one file.
- "Find my workspace" takes an email address and sends that address a list of its workspaces. The response is identical whether or not any exist, so it can't be used to discover who has accounts.

### 6.5 Leaving and deleting (also a Play Store requirement)

- **An employee deletes their own account** (in the app, on the web, or through a public deletion-request page):
  - the account is deactivated;
  - personal fields (name, email, phone, avatar, profile) are anonymised to "Deleted user";
  - tokens are revoked;
  - the organisation's records (tickets, leave history, audit) stay, pointing at the anonymised user.

  An owner must transfer ownership first.
- **The owner deletes the workspace:**
  - it moves to `pending_deletion` with a 7-day grace period, during which the owner can cancel;
  - after that, a job deletes the organisation row (all tenant rows cascade) and every stored file under `orgs/<orgId>/`.
- The privacy policy states these rules truthfully.

## 7. "Try it" demo workspaces

- The public site and the mobile login screen show a **Try a demo** button (behind Turnstile on the web).
- Each click creates a sandbox organisation (`is_sandbox`, `expires_at` = now + 24 h) from the existing deterministic seed generator. Each sandbox has 8 departments, about 60 people, and months of posts, leave and tickets as later plans add them. The visitor is signed in as the sandbox admin, with a one-click switch to an employee persona.
- Sandboxes:
  - never send email;
  - accept only small uploads;
  - show a banner with the time left;
  - cannot be converted into real workspaces.
- Limits: 3 sandboxes per IP per hour, and a global cap on live sandboxes (default 200). Past the cap, the button says to try again later.
- An hourly job deletes expired sandboxes and their files.
- Sandbox creation must finish in under 3 seconds. The builder may pre-hash the demo personas' passwords or insert in bulk to get there.
- This replaces the base spec's shared demo logins, `is_demo_protected` and the nightly reset (§9.3). A visitor can do anything in their own sandbox, so nothing needs protecting.
- Google Play reviewers use the same **Try a demo** button, so no reviewer credentials are needed.

## 8. Starter templates

A template only seeds starting data. Owners edit everything afterwards.

| Template | Departments | Leave types | Helpdesk categories |
|---|---|---|---|
| Company | Engineering, Sales, Marketing, Finance, HR, Operations | Annual, Sick, Casual, Unpaid | IT, HR, Facilities, Finance |
| Healthcare | Emergency, Nursing, Radiology, Pharmacy, Laboratory, Administration, HR, IT | Annual, Sick, Casual, Study, Unpaid | IT, HR, Facilities, Biomedical equipment, Finance |
| Education | Academics, Administration, Admissions, Library, Sports, IT, HR, Finance | Annual, Sick, Casual, Study, Unpaid | IT, HR, Facilities, Academic support, Finance |
| Other | General | Annual, Sick, Unpaid | IT, HR, Facilities |

Consequence for the base spec: helpdesk categories become a per-organisation table (`ticket_categories`: name, position, is_active), replacing the fixed enum. Leave types and public holidays were already admin-managed and become per-organisation. Default entitlement days per leave type come from the template; the builder picks sensible numbers.

## 9. Operator console

A small console for the platform operator (the owner of the deployment, not of any organisation):
- list workspaces with status, template, user count, storage used, created and last-active dates;
- suspend and reactivate a workspace;
- review abuse reports;
- see sandbox count and email volume against the caps.

- **Operator accounts** live in their own `platform_operators` table, outside every organisation. They are created only by a CLI command and sign in on a separate route, with TOTP two-factor authentication required.
- **Access rules:**
  - operators never read the content of an organisation (posts, tickets, documents, profiles), only the metadata above;
  - every operator action is written to a platform audit log.

## 10. Clients

### 10.1 Web

- **Domains** (the base spec's first-party cookie design is kept):
  - the **public site** at the apex domain;
  - the **portal** at `app.<domain>`, with the API reached through the portal's `/api/*` rewrite.

  Workspaces live under a path, `app.<domain>/w/<slug>/…`, not under per-organisation subdomains. This avoids wildcard DNS and certificates and keeps the refresh cookie on a single host.
- **One signed-in workspace per browser at a time.** Signing in to a second workspace signs out of the first.
- **Organisation logo** in the portal shell. A per-organisation brand colour is a later extra, not v1.

### 10.2 Mobile

- First launch shows: **Enter your workspace**, **Create a workspace**, and **Try a demo**.
- The last workspace is remembered, and can be changed from the login screen.
- Profile → **Delete my account** (§6.5).
- Everything else follows base spec §11.
- **The phone-frame web build of the app still ships** (base spec goal 3), so desktop visitors without an Android phone can see the mobile app. It is served from the portal's own origin, at `app.<domain>/m/`, so it needs no extra CORS origin or cookie rules. It uses Bearer tokens as before.

### 10.3 Public website (marketing and SEO)

- **Pages:**
  - home;
  - features;
  - one page each for companies, healthcare and education (what the template sets up, with honest copy);
  - "Try a demo" and sign-up;
  - privacy policy;
  - terms of use;
  - account-deletion request;
  - report abuse;
  - a link to the Play Store listing.
- **Built as static, pre-rendered HTML** so Google indexes it without running JavaScript. Builder's call between a separate static-site generator in a `site/` folder and pre-rendering inside `web/`. The lighter option wins if both meet the targets.
- **SEO targets:**
  - unique titles and descriptions;
  - Open Graph tags;
  - a `SoftwareApplication` structured-data block;
  - `sitemap.xml` and `robots.txt`;
  - Google Search Console verified;
  - Lighthouse 90 or better for Performance, Accessibility, Best Practices and SEO on the home page.
- **Never indexed:** `app.<domain>` and every workspace page send `noindex` and are disallowed in `robots.txt`.
- **Legal pages:** the privacy policy and terms are drafted plainly ("free, provided as is, no uptime promise"), the owner reviews them, and they are not presented as legal advice.

## 11. Roadmap changes

| Plan | Change |
|---|---|
The tenancy work is split into three plans. Each one is mergeable and green on its own:

| Plan | Change |
|---|---|
| **New Plan 03: Tenancy core** (done) | `organizations`; `org_id`, composite keys and row-level security on every existing table; the three roles and the setup script; `forOrg` and the platform pool; the org claim in tokens; org-prefixed tokens; workspace-aware login and "find my workspace"; the owner role and transfer; all §5.6 isolation tests. The seed creates two fixed test organisations |
| **New Plan 04: Sign-up and sandboxes** (done) | Sign-up with Turnstile and email verification; templates and `ticket_categories` seeding hooks; sandboxes and their seeder; all §6.3 limits and mail caps (including the carried-forward Plan 10 mail items) |
| **New Plan 05: Lifecycle and operator** (done) | Account and workspace deletion; the clean-up jobs (unverified, inactive, expired sandboxes, pending deletion, stored files); the operator console API with TOTP; the platform audit log; abuse reports |
| **Old 03 → 06 Posts and notifications** (done) | Per-organisation from the start |
| **Old 04 → 07 Leave** (done) | Line-manager approval (§6.2); per-organisation types, entitlements and holidays |
| **Old 05 → 08 Helpdesk, documents, dashboards, search** (done) | `ticket_categories` table; per-organisation `HD-####` counter; storage quota checks |
| **Old 06 → 09 Web foundation** (done) | Workspace routing (`/w/<slug>`), sign-up, onboarding checklist, "Try a demo" |
| **Old 07 → 10 Web admin** (done) | Owner settings (logo, transfer, delete workspace), CSV invite import, operator console UI |
| **Old 08 → 11 Mobile foundation** (done), **Old 09 → 12 Mobile** (done) | Workspace entry, demo button with the Turnstile WebView, delete account. Start the Play closed test (12 testers × 14 days) as soon as Plan 12's build is usable, not at the end |
| Old 10 → 13 Deployment | Student Pack hosts (must allow creating roles; no `BYPASSRLS` needed); the role setup script in production; mail provider with SPF, DKIM and DMARC; scheduled clean-up jobs; Play Console setup; AAB release workflow; production access application |
| Old 11 → 14 Docs and showcase | Public website (§10.3); Search Console; Play Store listing assets; README states the isolation design and links the tests |

## 12. Product name

The name is decided before the public website, the Play Store listing and the mobile app id. The app id is permanent on Play, and the old roadmap set it during mobile setup (Plan 09 after renumbering).

- **Why "StaffHub" can't ship publicly:** Microsoft shipped a product called **Microsoft StaffHub**, a shift-worker app retired in 2019. Publishing under that name on Play and in Google search risks a trademark complaint and confusion in search.
- **Who decides:** the owner picks the new name.
- **What gets checked first:** Play Store search, a trademark search (USPTO and WIPO), a web search, and domain availability.
- **Internal names stay:** the repository name, package names and database names stay "staffhub", which costs nothing to keep.
- **The base spec's fictional organisation name is no longer needed.** Sandboxes and test organisations still use invented names, checked against real organisations.

## 13. Decisions in this document

**Made by the owner:**
- Not a business: no payments, no revenue goal.
- Any organisation can use it.
- Ship on the Play Store and the public web.
- Open self-serve sign-up with safeguards.
- Isolation approach A (row-level security).

**Made by the designer (please check):**
- One account per organisation; the same email may exist in several organisations.
- The workspace name is permanent after creation.
- Line managers approve their reports' leave, without a new role.
- An `owner` role.
- Path-based workspace URLs on `app.<domain>`, and one signed-in workspace per browser.
- Limits: 50 users, 500 MB, 3 sign-ups per IP per day, 200 emails per workspace per day, 180 + 30 days inactivity.
- Sandboxes last 24 hours, with a cap of 200 live sandboxes.
- The template contents in §8.
- Operators see metadata only and use two-factor sign-in.
- The public site is static and pre-rendered.
- The product gets a new name before public launch.
- Turnstile is the bot check, required from every client, including the app through a WebView.
- Three database roles, using a role-scoped platform policy instead of `BYPASSRLS`.
- Tenancy is split into three plans (03–05), making 14 plans in total.
- The phone-frame app demo is kept, served from the portal origin.

**Left to the builder:**
- how request code is kept away from the platform pool;
- the reserved-name list;
- default entitlement numbers;
- how sandboxes are made fast;
- the job scheduler (in-process vs scheduled CI), as long as jobs are idempotent and safe to run twice;
- the static-site tooling;
- the exact anonymisation fields.
