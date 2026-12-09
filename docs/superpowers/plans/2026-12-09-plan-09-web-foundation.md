# Plan 09: Web Portal Foundation and Employee Features Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the React intranet portal for every workspace, including:
- the entry flows: enter a workspace, sign in, find my workspace, sign up, verify, invite and reset links, "Try a demo", and public account deletion;
- a getting-started checklist for new owners;
- the shell: navigation, notifications bell, global search, theme;
- every employee feature against the real API: home, news and announcements, directory, departments, leave with approvals and the team calendar, helpdesk, document library, profile.

**Architecture:** There is a new npm workspace, `web/`: Vite 8 + React 19 + TypeScript strict.
- Server state lives in TanStack Query. Routing uses a React Router data router: public pages at the root, each workspace under `/w/:slug/…`.
- One typed client (`openapi-fetch` over types generated from `api/openapi.json`) goes through one `authFetch`. `authFetch` holds the access token in memory, refreshes on 401 (single-flight, `REFRESH_RACE` retried once) and turns problems into an `ApiError`.
- Code is feature-first: `src/features/<feature>/{api.ts,components,routes}`. The shell, router, session and providers live in `src/app/`.
- Vite proxies `/api` and `/files` to the API. `vercel.json` will rewrite the same two prefixes in production, so the refresh cookie and every file URL stay first-party.

**Tech Stack:**
- React 19, Vite 8, TypeScript ^5.9 (the API's version), React Router 8, TanStack Query 5.
- react-hook-form 7 + zod 4, Tailwind CSS 4 with shadcn/ui components on `radix-ui`, lucide-react.
- react-markdown 10, date-fns 4, @marsidev/react-turnstile, the Atkinson Hyperlegible Next font.
- openapi-typescript 7 + openapi-fetch.
- Tests: Vitest 5 + jsdom + Testing Library + MSW 3. Linting: ESLint 9 + typescript-eslint 8 (the API's versions).

**Spec:**
- `docs/superpowers/specs/2026-12-02-staffhub-design.md`: §6 authentication and sessions, §7 features, §7.7 cross-cutting extras, §7.8 the web column, §10 web portal design, §12 visual design.
- As amended by `docs/superpowers/specs/2026-12-05-multi-organisation-design.md`:
  - §6.1 sign-up flow and onboarding checklist;
  - §6.5 leaving and deleting;
  - §7 "Try it" demo workspaces;
  - §10.1 web: `/w/<slug>` paths, one signed-in workspace per browser;
  - §11: the "Old 06 → 09" row.
- Roadmap: `docs/superpowers/plans/2026-12-02-staffhub-roadmap.md` "Plan 06" (now 09).

## Global Constraints

- The workspace is `web/` in the root npm workspaces (already listed in the root `package.json`), with Node 22. TypeScript, ESLint and typescript-eslint use the same versions as `api/package.json`, so the toolchain is hoisted once.
- `tsconfig` has `strict`, `noUncheckedIndexedAccess` and `noImplicitOverride`, as in the API. ESLint uses `strictTypeChecked` + `stylisticTypeChecked` + `eslint-plugin-react-hooks`. Prettier uses the root config.
- Routes the API's mails and notifications already link to, which must exist exactly:
  - `/w/:slug`;
  - `/set-password?token=`, `/reset-password?token=`, `/verify-email?token=`;
  - `/w/:slug/posts/:postId`, `/w/:slug/helpdesk/tickets/:ticketId`, `/w/:slug/leave/requests/:requestId`.

  A notification's `link` opens at `/w/<slug>` + `link`, with no translation.
- **Sessions** (spec §6, multi-org §10.1):
  - The access token lives only in memory, never in storage.
  - The refresh token is only ever the `staffhub_rt` httpOnly cookie on `/api/v1/auth`. Every auth call sends `credentials: 'same-origin'`, and the web never sends `X-Client-Type`.
  - On load, the app calls `POST /api/v1/auth/refresh` once. A 401 there means signed out.
  - Only one workspace is signed in per browser. Signing in to another workspace signs out of the first.
- **401 handling:** a request answering 401 with code `TOKEN_EXPIRED`, `TOKEN_INVALID` or `UNAUTHENTICATED` triggers one refresh, then one retry of the original request (its body cloned before the first attempt).
  - Concurrent 401s share one refresh.
  - A refresh answering 401 `REFRESH_RACE` is retried once at once.
  - Any other refresh failure signs out locally and keeps the page the person was on as `?next=`.
- Pages under `/w/:slug/` other than `login` and `forgot-password` need a session for that workspace.
- **Design tokens** are defined once in `design/tokens.json` (Task 2). Components use only the generated CSS variables and Tailwind classes built on them, never raw hex.
- **Copy:**
  - Sentence case and active voice. Buttons say what happens ("Request leave", "Raise ticket").
  - Errors say what happened and what to do, and never apologise.
  - Empty states name the next action.
  - No ALL-CAPS labels, no `·`-joined meta strings, no `→` appended to links.
- **Status** (leave, ticket, workspace) is always an icon plus a text label, never colour alone.
- **Accessibility:**
  - every input has a `<label>`;
  - every icon-only button has an `aria-label`;
  - keyboard focus is visible (`:focus-visible` ring from the `focus` token);
  - dialogs and menus come from Radix;
  - `prefers-reduced-motion` turns transitions off.
- **Untrusted text** (post bodies, comments, names, file names) is rendered as text. Markdown goes through `react-markdown` without `rehype-raw`, and links get `rel="noopener noreferrer"`, `target="_blank"` only when external, and only `http`, `https` and `mailto` URLs.
- **Never indexed:** `index.html` has `<meta name="robots" content="noindex">`, and `public/robots.txt` disallows `/`.
- **Mocks:** tests mock the API with MSW. Default handlers return the committed contract fixtures from `api/test/fixtures/contracts/*.json`, so mocks keep the real shapes. Tests override them per case.
- Commits use the user's account. No tool or AI attribution appears anywhere.

## Review Focus

1. **A session going stale mid-use:**
   - The access token expires while two queries and a mutation are in flight: one refresh, all three retried once, the mutation's body intact.
   - Two tabs refresh together: `REFRESH_RACE`, then one retry succeeds.
   - A failed refresh lands on the workspace sign-in page with `?next=` and the person returns there after signing in.

   *Tests: Tasks 3 and 4.*
2. **The wrong or a gone workspace:**
   - Opening `/w/beta/…` while signed in to `acme` shows a choice and never acme's data under beta's URL.
   - A suspended, pending-deletion or unknown workspace shows its own message.
   - A demo that expires while open shows "This demo has closed" with a way to start another.

   *Tests: Tasks 4 and 5.*
3. **Double submits and stale screens:**
   - Pressing a submit button twice sends one request (buttons are disabled while pending).
   - After requesting leave, the balance, the request list and the home dashboard show the new state without a reload. The same holds after commenting on a ticket or acknowledging an announcement.

   *Tests: Tasks 11, 13 and 14.*
4. **Hostile content:**
   - A post body with raw `<script>`/`<img onerror>` HTML or a `javascript:` link renders as inert text.
   - A comment or file name with markup shows literally.

   *Tests: Tasks 11, 14 and 15.*
5. **Failure and emptiness:**
   - A 500 or a network error shows an error state with "Try again" that refetches, not a blank page.
   - A 413/415 upload shows the API's message.
   - Every list has an empty state that names the next action.

   *Tests: Tasks 3, 8, 13, 14 and 15.*

---

## Visual direction (decided here; Task 2 builds it)

**Subject and job:** a staff intranet opened in short visits between shifts, lessons or meetings, often on a shared computer, by people of every age and eyesight. Its job is "what needs me today, and let me do it in one go". The look is a calm duty board: quiet, legible, one clear signal for what needs action.

- **One place for boldness:** the home page's "Needs you" queue, a single list of actions:
  - announcements to acknowledge;
  - leave waiting for your decision;
  - your resolved tickets, waiting for you to close or reopen them.

  It sits on a `primary-soft` band and is the only filled band in the product. Everything else is quiet: white panels on a cool canvas, 1 px lines, no shadows except on overlays.
- **Type:** Atkinson Hyperlegible Next (variable, `@fontsource-variable/atkinson-hyperlegible-next`, OFL), one family for everything. It was designed for legibility at small sizes and low vision, which suits shared ward and staff-room screens.
  - Scale: 12 / 14 / 16 / 18 / 21 / 24 / 32 px, line height 1.5 for body and 1.25 for headings.
  - Weights: 400 body, 600 headings and buttons, 700 only for the "Needs you" count.
  - `font-variant-numeric: tabular-nums` on balances, counts, dates and `HD-` references.
- **Colour:** an ink-indigo primary was chosen over teal, the healthcare default, because the product also serves schools and companies. The base is cool mineral grey, not cream. Status colours always pair with an icon and label.

  | Token | Light | Dark |
  |---|---|---|
  | `canvas` | `#F3F5F7` | `#10151D` |
  | `surface` | `#FFFFFF` | `#171E28` |
  | `ink` | `#17202B` | `#E6EAF0` |
  | `ink-muted` | `#5A6675` | `#9AA6B4` |
  | `line` | `#D8DEE5` | `#2A3442` |
  | `primary` | `#2F3FA0` | `#9AA5F5` |
  | `on-primary` | `#FFFFFF` | `#10151D` |
  | `primary-soft` | `#E7E9F8` | `#232B4A` |
  | `success` | `#1E7A4C` | `#5CC08A` |
  | `warning` | `#9A5B00` | `#E3A43A` |
  | `danger` | `#B3261E` | `#F08A80` |
  | `focus` | `#2F3FA0` | `#9AA5F5` |

- **Shape and space:**
  - 4 px grid; panel padding 24; page gutter 32 (16 below 640 px); section gap 32.
  - Radius 6 for controls, 10 for panels, 12 for overlays. Overlays alone have a shadow (`0 8px 24px rgb(16 21 29 / 0.16)`).
  - Content is left-aligned, max 1120 px; reading width 68ch for post bodies.
- **Layout:**

  ```
  ┌────────────┬──────────────────────────────────────────────┐
  │ Org name   │ [ Search people, posts, documents ]  🔔 ◐ (A) │
  │            ├──────────────────────────────────────────────┤
  │ Home       │ Good morning, Sam                             │
  │ News       │ ┌ Needs you (3) ─────────────────────────────┐ │
  │ Directory  │ │ Acknowledge "Fire drill on Thursday"  [Open]│ │
  │ Departments│ │ Decide leave for Erin, 14–16 Dec      [Open]│ │
  │ Leave      │ │ Confirm HD-1017 is fixed              [Open]│ │
  │ Helpdesk   │ └────────────────────────────────────────────┘ │
  │ Documents  │ Leave balances     │ Your tickets               │
  │            │ Pinned             │ Upcoming holidays          │
  │ Get started│                                                │
  └────────────┴──────────────────────────────────────────────┘
  ```

  Below 1024 px the sidebar becomes a top-bar menu button that opens a Radix dialog drawer.
- **Motion:** only in response to an action (menus, dialogs, toasts), 150 ms ease-out, off under reduced motion. No entrance animations.
- **Checked against generic defaults:**
  - The home page is one queue plus plain sections, not a grid of identical cards.
  - Panels carry no shadows, and the radius differs by level.
  - There are no eyebrow labels, monospace data labels or decorative gradients.

---

### Task 1: The web workspace, tooling and CI

**Files:**
- Create:
  - `web/package.json`, `web/index.html`, `web/vite.config.ts`, `web/tsconfig.json`, `web/eslint.config.mjs`;
  - `web/src/main.tsx`, `web/src/app/App.tsx`;
  - `web/src/test/setup.ts`, `web/src/test/server.ts`;
  - `web/public/robots.txt`, `web/vercel.json`;
  - `web/src/app/App.test.tsx`.
- Modify: `.github/workflows/ci.yml` (a `web` job), `.prettierignore` (`web/dist`, `web/src/api/schema.d.ts`).

**Interfaces:**
- Produces:
  - scripts `dev`, `build`, `preview`, `test` (`vitest run`), `test:watch`, `lint` (`eslint .`), `typecheck` (`tsc --noEmit`);
  - `server` (MSW `setupServer`) exported from `src/test/server.ts`, started in `setup.ts` with `onUnhandledRequest: 'error'` and reset after each test;
  - Vite dev server on port 5173, proxying `/api` and `/files` to `http://localhost:4000`.

- [ ] **Step 1: Write the failing test** `src/app/App.test.tsx`:

  ```tsx
  it('renders the app', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'StaffHub' })).toBeVisible();
  });
  it('index.html and robots.txt keep the portal out of search engines', () => {
    expect(readFileSync('index.html', 'utf8')).toContain('<meta name="robots" content="noindex">');
    expect(readFileSync('public/robots.txt', 'utf8')).toMatch(/User-agent: \*\s+Disallow: \//);
  });
  ```
- [ ] **Step 2: Run it.** Run: `npm test -w web`. Expected: FAIL (no workspace yet, then no `App`).
- [ ] **Step 3: Scaffold.**
  - Dependencies at the versions in Tech Stack. `App` renders a placeholder heading "StaffHub" for now.
  - `vite.config.ts`: `@vitejs/plugin-react`, `@tailwindcss/vite`, the `server.proxy` above, `test: { environment: 'jsdom', setupFiles: ['src/test/setup.ts'], css: false }`, and the alias `@` → `src`.
  - `vercel.json`: rewrites `/api/:path*` and `/files/:path*` to `${API_ORIGIN}` (a placeholder origin replaced in Plan 13), and `/(.*)` to `/index.html`.
  - `robots.txt`: `User-agent: *` / `Disallow: /`.
- [ ] **Step 4: Run it.** Run: `npm test -w web && npm run lint -w web && npm run typecheck -w web && npm run build -w web`. Expected: all pass.
- [ ] **Step 5: Add the CI job.** A `web` job (Node from `.nvmrc`, `npm ci`) runs `npm run format:check`, `npm run lint -w web`, `npm run typecheck -w web`, `npm test -w web` and `npm run build -w web`.
- [ ] **Step 6: Commit.** `git commit -m "feat(web): add the web workspace with Vite, React, Vitest and CI"`

### Task 2: Design tokens, themes and UI primitives

**Files:**
- Create:
  - `design/tokens.json`;
  - `web/scripts/build-tokens.ts`, `web/src/styles/tokens.css` (generated, committed), `web/src/styles/index.css`;
  - `web/src/app/theme.ts`;
  - `web/src/components/ui/{button,input,textarea,label,select,checkbox,dialog,dropdown-menu,popover,tabs,avatar,skeleton,toast}.tsx`;
  - `web/src/components/status-chip.tsx`, `web/src/components/empty-state.tsx`, `web/src/components/error-state.tsx`;
  - tests `web/scripts/build-tokens.test.ts`, `web/src/app/theme.test.ts`, `web/src/components/status-chip.test.tsx`.
- Modify: `web/index.html` (the pre-paint theme script), `web/package.json` (`tokens` script).

**Interfaces:**
- Produces:
  - `design/tokens.json`: `{ color: { light: Record<Token,string>, dark: Record<Token,string> }, font: { family, scale: number[] }, radius: { control: 6, panel: 10, overlay: 12 }, space: { unit: 4, panel: 24, gutter: 32, gutterNarrow: 16, section: 32 }, shadow: { overlay } }`, with the colour table above.
  - `buildTokensCss(tokens): string` writes `:root { --color-<token>: … }` and `[data-theme="dark"] { … }`. `index.css` maps them into Tailwind 4 with `@theme inline` (`--color-canvas: var(--color-canvas)` …), so classes read `bg-canvas`, `text-ink`, `border-line`, `bg-primary`.
  - `type ThemeChoice = 'light' | 'dark' | 'system'`, with `getThemeChoice(): ThemeChoice` and `applyTheme(choice: ThemeChoice): void`. The choice is stored in `localStorage['staffhub.theme']`; `applyTheme` sets `document.documentElement.dataset.theme` to `light` or `dark`, resolving `system` through `matchMedia('(prefers-color-scheme: dark)')`.
  - `<StatusChip tone="neutral|info|success|warning|danger" icon={LucideIcon} label="…" />`.
  - `<EmptyState title action? />` and `<ErrorState error onRetry />`. `ErrorState` shows `messageFor(error)` (Task 3) and a "Try again" button.
  - The UI primitives come from `npx shadcn@latest add …`, configured for Tailwind 4 and `radix-ui`, then restyled to the tokens: radius by level, no shadows outside overlays, a `focus-visible` ring of 2 px `focus` at 2 px offset.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('writes every light and dark colour token as a CSS variable', () => {
    const css = buildTokensCss(tokens);
    expect(css).toContain('--color-primary: #2F3FA0;');
    expect(css).toMatch(/\[data-theme="dark"\][^}]*--color-primary: #9AA5F5;/s);
  });
  it('the committed tokens.css is up to date', () => {
    expect(readFileSync('src/styles/tokens.css', 'utf8')).toBe(buildTokensCss(tokens));
  });
  it('system follows prefers-color-scheme and the choice is remembered', () => {
    mockMatchMedia(true);
    applyTheme('system');
    expect(document.documentElement.dataset.theme).toBe('dark');
    applyTheme('light');
    expect(localStorage.getItem('staffhub.theme')).toBe('light');
    expect(getThemeChoice()).toBe('light');
  });
  it('a status chip names its status in text, not only colour', () => {
    render(<StatusChip tone="success" icon={Check} label="Approved" />);
    expect(screen.getByText('Approved')).toBeVisible();
  });
  ```
- [ ] **Step 2: Run them.** Run: `npm test -w web -- scripts/build-tokens.test.ts src/app/theme.test.ts src/components/status-chip.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The tokens and the generator are run by `npm run tokens -w web`.
  - `index.html` gets an inline script that applies the stored choice before first paint, so there is no flash.
  - The font is imported once in `main.tsx`.
  - The UI primitives are added and restyled.
- [ ] **Step 4: Run them.** Expected: PASS. `npm run build -w web` passes.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add design tokens, light and dark themes and UI primitives"`

### Task 3: The typed API client

**Files:**
- Create:
  - `web/src/api/schema.d.ts` (generated, committed), `web/src/api/types.ts`;
  - `web/src/api/client.ts`, `web/src/api/errors.ts`, `web/src/api/messages.ts`;
  - `web/src/test/contracts.ts`;
  - tests `web/src/api/client.test.ts`, `web/src/api/messages.test.ts`.
- Modify: `web/package.json` (`api:types`: `openapi-typescript ../api/openapi.json -o src/api/schema.d.ts`), `.github/workflows/ci.yml` (regenerate and `git diff --exit-code web/src/api/schema.d.ts`).

**Interfaces:**
- Produces:
  - `api = createClient<paths>({ baseUrl: '', fetch: authFetch })` (openapi-fetch).
  - Type aliases in `src/api/types.ts`, from the generated `components['schemas']`: `Session`, `PublicUser`, `Organization`, and one per response a feature reads (named as in the schema, e.g. `FeedPost`, `LeaveRequest`, `Ticket`). Features import these, never the raw `components` path.
  - `unwrap<T>(result): T` throws `ApiError`.
  - `class ApiError extends Error { status: number; code: string; detail?: string; errors: { path: string; message: string }[]; requestId?: string }`. A network failure becomes `ApiError` with `status: 0`, code `NETWORK`.
  - `tokenStore`: `get(): string | null`, `set(token: string | null)`.
  - `refreshSession(): Promise<Session | null>`: single-flight; one immediate retry on `REFRESH_RACE`; null on any other 401/403. A 403 also records the problem in `lastRefreshProblem` so the session layer can show "suspended" or "expired".
  - `onSignedOut(listener: () => void): () => void`, fired when a refresh fails during a request.
  - `messageFor(error: unknown): string` is the problem-code map. Codes not in the map fall back to the problem's `detail`, then "Something went wrong. Try again." The exact copy:

    | Code | Message |
    |---|---|
    | `NETWORK` | "Can't reach StaffHub. Check your connection and try again." |
    | `INVALID_CREDENTIALS` | "That email and password don't match an account in this workspace." |
    | `ACCOUNT_DISABLED` | "This account has been deactivated. Ask an admin in your workspace." |
    | `WORKSPACE_NOT_FOUND` | "There's no workspace with that name." |
    | `WORKSPACE_SUSPENDED` | "This workspace has been suspended." |
    | `WORKSPACE_PENDING_DELETION` | "This workspace is scheduled for deletion. Only the owner can sign in, to cancel it." |
    | `WORKSPACE_EXPIRED` | "This demo has closed." |
    | `RATE_LIMITED` | "Too many attempts. Wait a minute and try again." |
    | `BOT_CHECK_FAILED` | "The bot check didn't pass. Complete it again." |
    | `SANDBOX_CAPACITY` | "Too many demos are running right now. Try again in a few minutes." |
    | `PASSWORD_INCORRECT` | "That password isn't right." |
    | `PASSWORD_TOKEN_INVALID`, `VERIFICATION_TOKEN_INVALID` | "This link has expired or was already used." |
    | `LEAVE_OVERLAP` | "You already have leave booked on some of these days." |
    | `LEAVE_INSUFFICIENT_BALANCE` | "You don't have enough days left of this leave type." |
    | `TICKET_CLOSED` | "This ticket is closed. Raise a new one if you still need help." |
    | `FILE_TOO_LARGE` | `detail` from the API (it states the limit) |
    | `UNSUPPORTED_FILE_TYPE` | "Upload a PDF, Word, Excel, PowerPoint, PNG, JPEG or WebP file." |
    | `STORAGE_QUOTA_EXCEEDED` | `detail` from the API |
    | `OWNER_MUST_TRANSFER` | "Transfer ownership to another admin before deleting your account." |
  - `contractFixture(name)` returns a parsed fixture from `api/test/fixtures/contracts/`. `defaultHandlers` (MSW) serve every contract at its path.

- [ ] **Step 1: Write the failing tests** `client.test.ts` (MSW):

  ```ts
  it('sends the in-memory access token as a bearer token');
  it('on a 401 TOKEN_EXPIRED it refreshes once and retries the request', async () => {
    // GET /api/v1/auth/me answers 401 TOKEN_EXPIRED once, then 200; refresh answers a Session
    expect(await unwrap(await api.GET('/api/v1/auth/me'))).toMatchObject({ user: { id } });
    expect(refreshCalls).toBe(1);
  });
  it('three requests failing together share one refresh, and a POST body is resent intact', async () => {
    // two GETs and POST /api/v1/leave/requests with a JSON body; all 401 once
    expect(refreshCalls).toBe(1);
    expect(secondPostBody).toEqual(firstPostBody);
  });
  it('REFRESH_RACE is retried once, then succeeds');
  it('a refresh that fails signs out: listeners fire and the token is cleared', async () => {
    expect(signedOut).toHaveBeenCalledTimes(1);
    expect(tokenStore.get()).toBeNull();
  });
  it('a problem response becomes an ApiError with status, code and field errors');
  it('a network failure becomes ApiError status 0 code NETWORK');
  it('refresh sends credentials same-origin and no X-Client-Type header');
  ```

  `messages.test.ts`:

  ```ts
  it('maps known codes, falls back to detail, then to the generic message', () => {
    expect(messageFor(new ApiError({ status: 401, code: 'INVALID_CREDENTIALS' }))).toBe(
      "That email and password don't match an account in this workspace.");
    expect(messageFor(new ApiError({ status: 413, code: 'FILE_TOO_LARGE', detail: 'Files can be at most 20 MB' })))
      .toBe('Files can be at most 20 MB');
    expect(messageFor(new Error('x'))).toBe('Something went wrong. Try again.');
  });
  ```
- [ ] **Step 2: Run them.** Run: `npm test -w web -- src/api`. Expected: FAIL.
- [ ] **Step 3: Implement** `authFetch(request: Request): Promise<Response>`:
  1. Clone the request first.
  2. Add `Authorization` when a token is held.
  3. On a 401 with one of the three codes, `await refreshSession()`; when it returns a session, retry the clone with the new token, otherwise fire the sign-out listeners.

  Then generate `schema.d.ts`.
- [ ] **Step 4: Run them.** Expected: PASS. Typecheck passes.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add the typed API client with token refresh and problem messages"`

### Task 4: Session, workspace routing and the start page

**Files:**
- Create:
  - `web/src/app/session.tsx`, `web/src/app/router.tsx`, `web/src/app/providers.tsx`;
  - `web/src/app/guards.tsx` (`RequireSession`, `WorkspaceMismatch`);
  - `web/src/features/start/StartPage.tsx`;
  - `web/src/app/NotFoundPage.tsx`, `web/src/app/WorkspaceClosedPage.tsx`;
  - `web/src/test/render.tsx`;
  - tests `web/src/app/session.test.tsx`, `web/src/app/guards.test.tsx`, `web/src/features/start/StartPage.test.tsx`.
- Modify: `web/src/app/App.tsx` (providers + `RouterProvider`).

**Interfaces:**
- Consumes: Task 3's `api`, `refreshSession`, `tokenStore`, `onSignedOut`, `lastRefreshProblem`.
- Produces:
  - `interface SessionState { status: 'loading' | 'signedOut' | 'signedIn'; user?: PublicUser; organization?: Organization; closed?: 'suspended' | 'expired' | 'pendingDeletion' }`.
  - `useSession(): SessionState & { signIn(session: Session): Promise<void>; refreshUser(): Promise<void>; signOut(): Promise<void>; signOutEverywhere(): Promise<void> }`.
    - `refreshUser` reloads `GET /api/v1/auth/me` into the session (Task 16 calls it after a profile or avatar change).
    - `signIn` stores the token, loads `GET /api/v1/organization` and clears the query cache.
    - `signOut` calls `POST /api/v1/auth/logout`, clears the token and cache and goes to `/w/<slug>/login`.
  - `useWorkspace(): Organization`, valid inside the signed-in routes.
  - `renderRoute(path: string, opts?: { session?: { user: PublicUser; organization: Organization } | null; handlers?: HttpHandler[] }): RenderResult & { router }` renders the real route tree in a memory router, with a fresh `QueryClient` (`retry: false`) and the session pre-seeded.
  - **Route tree:**
    - Public: `/`, `/find-workspace`, `/signup`, `/signup/check-email`, `/verify-email`, `/set-password`, `/reset-password`, `/try`, `/delete-account`.
    - Workspace: `/w/:slug` (to `home` or `login`), `/w/:slug/login`, `/w/:slug/forgot-password`.
    - Signed-in children of `/w/:slug` behind `RequireSession`: `home`, `get-started`, `posts`, `posts/:postId`, `directory`, `directory/:userId`, `departments`, `departments/:deptSlug`, `leave`, `leave/new`, `leave/requests/:requestId`, `leave/approvals`, `leave/calendar`, `helpdesk`, `helpdesk/new`, `helpdesk/tickets/:ticketId`, `documents`, `documents/:documentId`, `notifications`, `search`, `profile`.
    - Anything else shows `NotFoundPage`.

    Later tasks fill in these pages; until then each renders its title.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('on load a refresh restores the session and the organisation');
  it('a refresh that answers 401 leaves the visitor signed out, and /w/acme/home goes to /w/acme/login?next=%2Fw%2Facme%2Fhome');
  it('signed in to acme, /w/acme goes to /w/acme/home');
  it('signed in to acme, opening /w/beta/home shows "You're signed in to Acme Health" with "Go to Acme Health" and "Sign out and open beta", and never requests acme data', async () => {
    renderRoute('/w/beta/home', { session: acme });
    expect(await screen.findByText("You're signed in to Acme Health")).toBeVisible();
    expect(dashboardRequests).toBe(0);
  });
  it('a refresh refused with WORKSPACE_EXPIRED shows "This demo has closed" and a "Start a new demo" link to /try');
  it('a refresh refused with WORKSPACE_SUSPENDED shows the suspended message');
  it('a sign-out fired by the client mid-session lands on the sign-in page with next= set to the current page');
  it('the start page looks up a workspace name and opens /w/<slug>/login; an unknown name shows "There's no workspace with that name."');
  it('the start page links to "Find my workspace", "Create a workspace" and "Try a demo"');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The session provider runs `refreshSession()` once on mount (React 19 strict mode must not double-refresh: guard with a module-level promise).
  - `RequireSession` redirects to login with `next`, and shows `WorkspaceMismatch` when `organization.slug !== params.slug`.
  - The start page's "Enter your workspace" form calls `GET /api/v1/workspaces/{slug}`. The input lower-cases and trims; the pattern is `^[a-z0-9]+(-[a-z0-9]+)*$`, 3–32 characters.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add sessions, workspace routing and the start page"`

### Task 5: Sign-in, find my workspace and password links

**Files:**
- Create:
  - `web/src/features/auth/LoginPage.tsx`, `ForgotPasswordPage.tsx`, `FindWorkspacePage.tsx`, `SetPasswordPage.tsx` (serves both `/set-password` and `/reset-password`);
  - tests `web/src/features/auth/*.test.tsx`.

**Interfaces:**
- Consumes: `useSession().signIn`, `api`, `messageFor`.
- Produces: nothing new for later tasks.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('the sign-in page shows the workspace name from GET /workspaces/{slug} and signs in with workspace, email and password', async () => {
    // POST /api/v1/auth/login receives { workspace: 'acme', email, password }
    expect(router.state.location.pathname).toBe('/w/acme/home');
  });
  it('after sign-in it returns to a same-workspace next= path, and ignores a next= that leaves /w/acme/');
  it('wrong credentials show the INVALID_CREDENTIALS message next to the form and keep the email');
  it('the submit button is disabled while signing in, so a double click sends one request');
  it('an unknown workspace slug shows "There's no workspace with that name." with a link to find my workspace');
  it('forgot password posts { workspace, email } and always shows "If that email has an account here, a reset link is on its way."');
  it('find my workspace posts { email } and always shows "If that email has accounts, we've sent it a list."');
  it('the set-password page reads the token, greets the person, names the workspace, and on success opens /w/<slug>/login with "Your password is set. Sign in to continue."');
  it('an invalid token shows "This link has expired or was already used." and no form');
  it('a new password shorter than 10 characters is refused before sending');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** with react-hook-form + zod.
  - The password rule is 10–128 characters, from the API's `SignupRequest`/`ResetPasswordRequest`.
  - A `next` is honoured only when it starts with `/w/<this slug>/`.
  - The login page has a link "Forgot your password?" and, on the start page, "Not your workspace?" back to `/`.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add sign-in, find my workspace and the password link pages"`

### Task 6: Sign-up and email verification

**Files:**
- Create:
  - `web/src/features/signup/SignupPage.tsx`, `CheckEmailPage.tsx`, `VerifyEmailPage.tsx`;
  - `web/src/components/bot-check.tsx`;
  - tests `web/src/features/signup/*.test.tsx`;
  - `web/src/test/mock-bot-check.tsx`.

**Interfaces:**
- Produces:
  - `<BotCheck onToken={(token: string) => void} />` wraps `@marsidev/react-turnstile`'s `Turnstile` with `siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY ?? '1x00000000000000000000AA'` (Cloudflare's always-passing test key, for local development).
  - Tests `vi.mock('@/components/bot-check')` with a button "Complete bot check" that calls `onToken('test-token')`.
  - `useWorkspaceAvailability(name: string)` debounces by 400 ms and calls `GET /api/v1/signup/workspace-availability?workspace=`.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('checks the workspace name as you type: "acme-health is free" or "Taken", "Reserved", "Use 3–32 lowercase letters, digits and single hyphens"');
  it('offers the four templates Company, Healthcare, Education and Other, Company selected');
  it('submits nothing until the bot check is complete, then posts every field with turnstileToken and opens /signup/check-email');
  it('WORKSPACE_TAKEN and WORKSPACE_RESERVED show at the workspace field; EMAIL validation errors show at their fields');
  it('the check-email page names the address and resends with { workspace, email, turnstileToken } after a fresh bot check');
  it('the verify page asks for the password chosen at sign-up, posts { token, password }, signs in and opens /w/<slug>/get-started');
  it('a wrong password at verify shows the PASSWORD_INCORRECT message and keeps the token');
  it('an expired link shows the VERIFICATION_TOKEN_INVALID message and a link to sign up again');
  ```

  The verify page asking for the password is a carried-forward web item from the Plan 04 review.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The sign-up form fields come from `SignupRequest`: organisation name, workspace name, template, your name, email, password.
  - The check-email page gets the workspace and email through router state. Opened directly without them, it shows a short "Check your inbox for the link we sent" with a link to `/signup`.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add sign-up with a bot check and email verification"`

### Task 7: Try a demo and the sandbox banner

**Files:**
- Create:
  - `web/src/features/demo/TryDemoPage.tsx`, `web/src/features/demo/SandboxBanner.tsx`;
  - tests `web/src/features/demo/*.test.tsx`.

**Interfaces:**
- Consumes: `BotCheck`, `useSession().signIn`, `useWorkspace()`.
- Produces: `<SandboxBanner />`, rendered by the shell (Task 8) when `organization.isSandbox`.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('after the bot check it posts { turnstileToken }, signs in as the demo admin and opens /w/<demo slug>/home');
  it('SANDBOX_CAPACITY and RATE_LIMITED show their messages and keep the button available');
  it('the banner says "This demo workspace closes in 23 hours." from organization.expiresAt and the injected now');
  it('under one hour it says "closes in 40 minutes"');
  it('"Switch to employee view" posts { persona: "employee" }, replaces the session, clears cached data and opens home');
  it('as the employee the button reads "Switch to admin view"');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The time left uses `formatDistanceStrict` from date-fns, re-rendered every minute.
  - A refresh that later fails with `WORKSPACE_EXPIRED` is handled by Task 4.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add Try a demo and the demo workspace banner"`

### Task 8: The app shell: navigation, notifications, search and theme

**Files:**
- Create:
  - `web/src/app/shell/{AppShell,Sidebar,TopBar,AccountMenu,ThemeMenu}.tsx`;
  - `web/src/features/notifications/{api.ts,NotificationBell.tsx,NotificationsPage.tsx}`;
  - `web/src/features/search/{api.ts,SearchBox.tsx,SearchPage.tsx}`;
  - tests: `AppShell.test.tsx`, `NotificationBell.test.tsx`, `SearchBox.test.tsx`.

**Interfaces:**
- Consumes: `useSession`, `useWorkspace`, `applyTheme`, `SandboxBanner`.
- Produces:
  - query keys: `['notifications', params]` and `['notifications', 'unread-count']` (polled every 60 000 ms, not in the background);
  - `useUnreadCount()`;
  - `notificationHref(slug: string, link: string | null): string | null`, which returns `/w/${slug}${link}` when `link` starts with `/`.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('the sidebar lists Home, News, Directory, Departments, Leave, Helpdesk and Documents, marks the current page with aria-current, and shows the organisation name');
  it('Approvals appears under Leave with the pending count from dashboard.pendingApprovals when it is above 0 or the user is an admin');
  it('Get started appears for the owner and admins until dismissed');
  it('below 1024 px a "Open menu" button opens the navigation in a dialog');
  it('the bell shows the unread count as "3 unread notifications" for screen readers and lists the latest 10');
  it('opening a notification marks it read and navigates to /w/acme/leave/requests/<id>');
  it('"Mark all as read" posts read-all and the count drops to 0 without a reload');
  it('the unread count is polled every 60 seconds');
  it('search: typing "pol" shows grouped results for People, Posts and Documents, each linking to its page; "/" focuses the box');
  it('search with no results says "Nothing matches "zzz"."');
  it('the theme menu offers Light, Dark and Match system and applies the choice');
  it('the account menu offers Profile, Sign out and Sign out everywhere');
  it('a failed notifications load shows the error state, and Try again refetches');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** the shell as the layout route of the signed-in tree, following the visual direction's wireframe.
  - The search box opens a Radix popover with results (debounce 250 ms, `limit: 5`). Enter opens `/w/:slug/search?q=` with `limit: 20`.
  - The notifications page lists all notifications with an "Unread only" toggle and paging.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add the app shell with notifications, search and theme"`

### Task 9: The getting-started checklist

**Files:**
- Create:
  - `web/src/features/get-started/{GetStartedPage.tsx,checklist.ts}`;
  - `web/src/features/get-started/GetStartedPage.test.tsx`.

**Interfaces:**
- Produces:
  - `checklistState(orgId: string)` and `markReviewed(orgId: string, item: ReviewItem)`, kept in `localStorage['staffhub.getStarted.<orgId>']` as `{ reviewed: ReviewItem[]; dismissed: boolean }`;
  - `type ReviewItem = 'departments' | 'leave' | 'helpdesk'`.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('lists four items with checkboxes: Invite your first colleague, Check your departments, Check leave types and public holidays, Check helpdesk categories');
  it('"Invite your first colleague" is done when GET /admin/users total > 1, and its inline form posts { fullName, email, role } and shows "Invitation sent to …"');
  it('USER_LIMIT_REACHED and INVITE_LIMIT_REACHED show their API detail at the form');
  it('each check item shows what the template set up (e.g. "8 departments") with a link to see them, and "Looks right" marks it done');
  it('"Hide this checklist" dismisses it from the sidebar; the page stays reachable');
  it('an employee opening get-started is sent to home');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The counts come from `GET /departments`, `GET /leave/types`, `GET /leave/holidays?year=<this year>` and `GET /helpdesk/categories`.
  - The "see them" links go to the employee pages built in this plan (Departments, Leave calendar, New ticket). Plan 10 points them at the admin editors.
  - Uploading a logo is left out until Plan 10 adds the API.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add the getting-started checklist for new workspaces"`

### Task 10: Home

**Files:**
- Create:
  - `web/src/features/home/{api.ts,HomePage.tsx,NeedsYou.tsx}`;
  - `web/src/features/home/HomePage.test.tsx`.

**Interfaces:**
- Produces:
  - query key `['dashboard']`, invalidated by Tasks 11, 13 and 14 after their mutations;
  - `needsYouItems({ unacknowledged, approvals, resolvedTickets }): NeedsYouItem[]`, where `NeedsYouItem` is `{ kind: 'acknowledge' | 'decide' | 'confirm'; title: string; href: string }`.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('greets by first name with the time of day: "Good morning, Sam"');
  it('"Needs you" lists announcements awaiting your acknowledgement, leave waiting for your decision (oldest first) and your resolved tickets waiting for you to close or reopen them, each with an Open link');
  it('with nothing to do it says "You're all caught up."');
  it('shows leave balances with available and total days, your open ticket counts, pinned posts and the next holidays');
  it('a dashboard error shows the error state with Try again');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The queue reads:
    - `GET /api/v1/dashboard`;
    - `GET /api/v1/posts?kind=announcement&pageSize=20`, keeping items with `requiresAck` and no `acknowledgedAt` (the dashboard's pinned posts carry no acknowledgement state);
    - `GET /api/v1/leave/approvals?pageSize=5` when `pendingApprovals > 0`;
    - `GET /api/v1/helpdesk/tickets?status=resolved&pageSize=5`.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add the home page with the Needs you queue"`

### Task 11: News and announcements

**Files:**
- Create:
  - `web/src/features/posts/{api.ts,FeedPage.tsx,PostPage.tsx,Markdown.tsx}`;
  - tests `FeedPage.test.tsx`, `PostPage.test.tsx`, `Markdown.test.tsx`.

**Interfaces:**
- Produces:
  - `<Markdown source={string} />`, used only for post bodies (ticket comments stay plain text);
  - query keys `['posts', params]` and `['post', id]`.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('the feed shows pinned posts first, filters by News or Announcements, searches with q, and pages 20 at a time');
  it('an announcement that asks for acknowledgement shows "Acknowledge"; after it, the post, the feed and the dashboard show "Acknowledged" without a reload');
  it('pressing Acknowledge twice quickly sends one request');
  it('Markdown renders headings, lists and links, but a <script> or <img onerror> in the body appears as text and runs nothing', () => {
    render(<Markdown source={'<img src=x onerror="window.pwned=1">\n\n[x](javascript:alert(1))'} />);
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByText('x').closest('a')).toBeNull();
  });
  it('external links open in a new tab with rel="noopener noreferrer"');
  it('an empty feed says "No posts yet. Announcements from your organisation will appear here."');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `Markdown` uses `react-markdown` with `skipHtml` and a `urlTransform` that allows only `http:`, `https:` and `mailto:`.
  - The post page shows the cover image (when present), author, date and kind.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add the news feed, posts and acknowledgements"`

### Task 12: Directory and departments

**Files:**
- Create:
  - `web/src/features/directory/{api.ts,DirectoryPage.tsx,ProfilePage.tsx}`;
  - `web/src/features/departments/{api.ts,DepartmentsPage.tsx,DepartmentPage.tsx}`;
  - tests for all four pages.

**Interfaces:**
- Produces: `<PersonRow person />` and `<Avatar user />` (initials when `avatarUrl` is null), used by Tasks 13 and 14.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('the directory searches by name, title or email (q, debounced 250 ms) and filters by department; the URL keeps q and departmentId');
  it('a profile shows contact details as links (tel:, mailto:), the manager and direct reports, each linking to their profile');
  it('the departments page lists each department with its head and active member count');
  it('a department page lists its members and its quick links (external links open in a new tab)');
  it('an unknown person or department shows "We couldn't find that person." / "…that department." with a link back');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add the staff directory and department pages"`

### Task 13: Leave

**Files:**
- Create:
  - `web/src/features/leave/{api.ts,LeavePage.tsx,RequestLeavePage.tsx,RequestPage.tsx,ApprovalsPage.tsx,CalendarPage.tsx,LeaveStatus.tsx}`;
  - tests for each page.

**Interfaces:**
- Produces:
  - query keys `['leave', 'balances', year]`, `['leave', 'requests', params]`, `['leave', 'request', id]`, `['leave', 'approvals']`, `['leave', 'calendar', from, to, departmentId]`;
  - every leave mutation invalidates `['leave']` and `['dashboard']`;
  - `<LeaveStatus status />` (pending: clock icon, info; approved: check, success; rejected: x, danger; cancelled: ban, neutral).

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('the leave page shows this year's balances (available of total, pending) and your requests, newest first, with a year switch');
  it('the request form shows the working-day count live from GET /leave/working-days as dates change ("3 working days")');
  it('it shows the chosen type's available days and warns before sending when the count exceeds them');
  it('submitting posts { leaveTypeId, startDate, endDate, halfDay, reason }, opens the new request, and the balance and list update without a reload');
  it('double-clicking "Request leave" sends one request');
  it('LEAVE_OVERLAP and LEAVE_INSUFFICIENT_BALANCE show their messages above the form');
  it('half day is offered only when start and end are the same date');
  it('a pending request of yours can be cancelled after a confirm dialog; canCancel false hides the button');
  it('the request page for an approver (canDecide) offers Approve (optional note) and Reject (note required)');
  it('approvals lists pending requests oldest first; deciding one removes it and updates the count in the sidebar');
  it('the calendar shows 14 days from today with people as rows, weekends and holidays shaded, and Previous/Next 14 days; it never shows leave type or reason');
  it('the calendar filters by department');
  it('no requests: "You haven't requested any leave this year." with a Request leave button');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Dates are ISO `yyyy-MM-dd`, shown with `format(d, 'EEE d MMM')`.
  - The calendar grid is a `<table>` with row headers (person) and column headers (day), so screen readers can navigate it.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add leave requests, approvals and the team calendar"`

### Task 14: Helpdesk

**Files:**
- Create:
  - `web/src/features/helpdesk/{api.ts,TicketsPage.tsx,NewTicketPage.tsx,TicketPage.tsx,TicketStatus.tsx,Conversation.tsx,Attachments.tsx}`;
  - tests for each page and for `Attachments`.

**Interfaces:**
- Produces:
  - query keys `['tickets', params]`, `['ticket', id]`, `['ticket', id, 'comments' | 'events' | 'attachments']`;
  - mutations invalidate the ticket's keys, `['tickets']` and `['dashboard']`;
  - `<TicketStatus status />` (open: circle-dot, info; in progress: loader, warning; resolved: check, success; closed: archive, neutral).
  - `<FileUpload accept onFile />` (one file, drag-and-drop or picker), reused by Task 16 for the avatar.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('my tickets list shows reference (HD-1017), subject, status, priority and due time, filterable by status');
  it('an overdue open ticket shows "Overdue" with an alert icon');
  it('raising a ticket posts { categoryId, priority, subject, description } with priority defaulting to Medium, and opens it');
  it('the ticket page shows the conversation oldest first; adding a reply appends it without a reload; double submit sends one');
  it('a comment body with markup shows literally', async () => {
    expect(await screen.findByText('<b>help</b>')).toBeVisible();
  });
  it('admins see an "Internal note" toggle and notes marked "Internal"; employees never see the toggle');
  it('the timeline tab lists events in order with who and when');
  it('attachments upload one file with progress state, list name and size, and download by link; 415 and 413 show the API's message; a closed ticket hides upload');
  it('a resolved ticket offers "Reopen" and "Close ticket"; a resolved or closed, unrated ticket offers a 1–5 rating');
  it('TICKET_CLOSED on a reply shows its message');
  it('no tickets: "You haven't raised any tickets." with a Raise ticket button');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The upload sends `FormData` with field `file` through `api.POST(…, { body, bodySerializer: (b) => b })`.
  - The ticket header shows the reference, a status chip, priority, the due time (`formatDistanceToNowStrict`) and the assignee.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add the helpdesk: tickets, conversation, timeline and attachments"`

### Task 15: Document library

**Files:**
- Create:
  - `web/src/features/documents/{api.ts,DocumentsPage.tsx,DocumentPage.tsx,FolderTree.tsx}`;
  - tests for both pages.

**Interfaces:**
- Produces: query keys `['folders']`, `['documents', params]`, `['document', id]`.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('the folder tree nests folders by parentId with document counts; choosing one lists its documents and keeps ?folder= in the URL');
  it('with no folder chosen, top-level documents are listed');
  it('searching (q) lists ranked results across every folder you may see, with the folder name');
  it('a document page lists every version, newest first, with who uploaded it, when, file name and size');
  it('Download asks GET /documents/{id}/download (with versionId for an older version) and navigates to the returned url');
  it('a file name with markup shows literally');
  it('an empty folder says "This folder is empty."; no documents at all says "No documents yet. Admins add them from the admin panel."');
  it('a download error shows its message and keeps the page');
  ```
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** The download link points to `/files/…` through the proxy, same-origin, and the server sends `Content-Disposition: attachment`.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add the document library with folders, search and downloads"`

### Task 16: Profile, account and the public account-deletion page

**Files:**
- Create:
  - `web/src/features/profile/{api.ts,ProfilePage.tsx,ChangePasswordForm.tsx,DeleteAccountDialog.tsx}`;
  - `web/src/features/account-deletion/DeleteAccountPage.tsx`;
  - tests for each.

**Interfaces:**
- Consumes: `FileUpload`, `useSession().signIn/refreshUser/signOut/signOutEverywhere`.

- [ ] **Step 1: Write the failing tests.**

  ```ts
  it('shows your name, job title, department and email, and edits phone, extension and location with PATCH /me/profile');
  it('uploads an avatar (field avatar) and removes it; the top bar avatar updates without a reload');
  it('change password posts { currentPassword, newPassword }, stores the new session, and says "Password changed. Other devices are signed out."');
  it('a wrong current password shows the PASSWORD_INCORRECT message');
  it('"Sign out everywhere" posts logout-all and lands on the sign-in page');
  it('delete my account asks for the password in a dialog, posts DELETE /me { password }, signs out and shows "Your account has been deleted."');
  it('for the owner it shows the OWNER_MUST_TRANSFER message');
  it('the public /delete-account page takes workspace, email and password, signs in, confirms with "Delete my account permanently", then deletes and signs out');
  ```

  The public page is a carried-forward web item and a Play Store requirement (multi-org §6.5).
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(web): add the profile, account settings and the account-deletion page"`

### Task 17: Documentation, a local walk-through and the full gate

**Files:**
- Modify:
  - `README.md`: a "Run the web portal" section;
  - `api/.env.example`: comments on `APP_WEB_URL` and `PUBLIC_API_URL` for local web use;
  - `docs/superpowers/specs/2026-12-05-multi-organisation-design.md` (§11: mark the "Old 06 → 09" row "(done)");
  - `docs/superpowers/plans/2026-12-02-staffhub-roadmap.md` (a dated status line).
- Create: `.claude/launch.json` entries `api` (`npm run dev -w api`, port 4000) and `web` (`npm run dev -w web`, port 5173), if not present.

- [ ] **Step 1: Document.**
  - **README "Run the web portal":** start the API, then `npm run dev -w web`, and open `http://localhost:5173`.
    - Set `APP_WEB_URL=http://localhost:5173` and `PUBLIC_API_URL=http://localhost:5173` in `api/.env`, so mailed links and file URLs go through the web origin.
    - `VITE_TURNSTILE_SITE_KEY` is optional (it defaults to Cloudflare's test key).
    - Explain `npm run api:types -w web` and `npm run tokens -w web`.
  - **README:** in "Still to come in the web plans", remove the items this plan delivered and keep the admin and operator ones.
- [ ] **Step 2: Walk every page against the local API** in the browser preview, on the seeded `sample-hospital` workspace and on a fresh demo:
  - start page;
  - sign in as the demo admin and the demo employee;
  - home, news (acknowledge), directory, departments;
  - leave (request, cancel, approve as the manager, calendar);
  - helpdesk (raise, reply, attach a PDF);
  - documents (download), search, notifications, theme, profile.

  Light and dark, 1280 px and 390 px. Fix what breaks, each fix with a failing test first.
- [ ] **Step 3: Run the full gate.** Run: `npm run format:check && npm run lint -w web && npm run typecheck -w web && npm test -w web && npm run build -w web && npm run api:types -w web && git diff --exit-code web/src/api/schema.d.ts`. Expected: everything passes, no diff.
- [ ] **Step 4: Commit.** `git commit -m "docs: document the web portal and mark Plan 09 done"`

---

## Out of scope (recorded so nobody adds them)

- Every `/admin` page:
  - users and the CSV invite import;
  - departments, posts editor, leave setup, ticket queue, documents admin;
  - audit log, admin dashboard charts;
  - owner settings (logo, transfer, delete workspace).

  The operator console UI is also out. All of these are Plan 10.
- The Playwright smoke test (Plan 10).
- The public marketing site, privacy policy, terms and abuse report form (Plan 14).
- Push notifications or Server-Sent Events (notifications are polled, spec §15).
- Offline mode and a per-organisation brand colour (multi-org §10.1: "a later extra").
