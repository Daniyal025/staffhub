# Plan 11: Mobile Foundation, Sign-in and Read Features Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the `mobile/` Flutter template into the StaffHub app's foundation. People can enter their workspace and sign in, or try a demo behind the Turnstile bot check. Once in, they can read home, announcements (and acknowledge them), news, the directory and notifications. Their profile offers theme, sign-out and **Delete my account**. The app stays signed in through rotating refresh tokens.

**Architecture:**
- **Layers:** feature-first, View → ViewModel (Riverpod 3 `Notifier`/`AsyncNotifier`) → Repository → `dio`. Recoverable I/O returns a sealed `Result<T, Failure>`, and failures are mapped from the API's problem `code`.
- **Auth:**
  - One authed `Dio` carries an auth interceptor. On a 401 it runs a single-flight refresh through a second, bare `Dio` and retries once.
  - The refresh token lives in `flutter_secure_storage`; the access token stays in memory.
  - Every request sends `X-Client-Type: mobile`, so the API returns the refresh token in the response body.
- **Routing:** `go_router` has an auth redirect and a `StatefulShellRoute`. A `NavigationBar` is used below 600 dp and a `NavigationRail` from 600 dp.
- **Two server-side additions:**
  - The demo route (`POST /api/v1/sandboxes`) answers mobile clients the way login does.
  - The web portal gains a `/mobile/bot-check` page. The app shows it in a WebView (Android and iOS) or an iframe (the web build), and receives the Turnstile token from it.

**Tech Stack:** Flutter 3.50.1, Dart 3.14.0, material_ui 1.12.0, flutter_riverpod 3.5.0, go_router 18.2.1, dio 5.11.1, freezed 4.0.3 + freezed_annotation 3.1.0, json_serializable 6.15.2 + json_annotation 4.12.0, build_runner 2.17.1, flutter_secure_storage 11.2.0, shared_preferences 2.5.6, url_launcher 6.3.3, webview_flutter 4.14.1, web 1.1.2, flutter_markdown_plus 1.1.0, cached_network_image 4.1.1, flutter_localizations + intl (SDK-pinned), very_good_analysis 11.1.0, mocktail 1.0.5. API side: Express/Jest. Web side: React/Vitest.

**Spec:**
- `docs/superpowers/specs/2026-12-02-staffhub-design.md`: §6 (sessions; mobile refresh token in the body), §7.8 (what each client covers), §11 (mobile design), §12 (visual design).
- `docs/superpowers/specs/2026-12-05-multi-organisation-design.md`: §6.5 (account deletion), §7 (demos), §10.2 (mobile), §11 (roadmap row "Old 08 → 11").
- Roadmap: `docs/superpowers/plans/2026-12-02-staffhub-roadmap.md`, "Plan 08: Mobile foundation, auth, read features".

## Global Constraints

**Toolchain and packages**
- Flutter 3.50.1 stable, Dart SDK `^3.14.0`. Add packages at the versions in Tech Stack with `flutter pub add`. The lockfile is committed.
- Import Material from `package:material_ui/material_ui.dart` only, never `package:flutter/material.dart` (deprecated since 3.47). `material_ui` keeps its own Material copy, so a dependency built on the SDK's Material can't see our `Theme`. Style those dependencies explicitly; Task 10 does this for markdown.
- Generated code is not committed: `*.g.dart`, `*.freezed.dart` and `lib/l10n/gen/`. Run `dart run build_runner build --delete-conflicting-outputs` and `flutter gen-l10n` before analyze and test, locally and in CI.

**App identity and configuration**
- App id and Android namespace: `com.staffhub.mobile`. Display name: `StaffHub`.
- Base URLs come from compile-time defines:
  - `API_URL`, default `http://localhost:4000`;
  - `PORTAL_URL`, default `http://localhost:5173`.
  - Never hard-code a host anywhere else.

**Auth**
- Every API request sends `X-Client-Type: mobile`.
- The refresh token is stored only through `TokenStore` (`flutter_secure_storage`). The access token is never persisted.
- Refresh tokens rotate on every use, so a stored token is replaced after each refresh.

**Copy and accessibility**
- Every user-facing string lives in `lib/l10n/app_en.arb`. Write in sentence case and plain words.
- Error wording for codes the web already maps repeats `web/src/api/messages.ts` exactly:

  | Code | Message |
  |---|---|
  | NETWORK | "Can't reach StaffHub. Check your connection and try again." |
  | INVALID_CREDENTIALS | "That email and password don't match an account in this workspace." |
  | ACCOUNT_DISABLED | "This account has been deactivated. Ask an admin in your workspace." |
  | WORKSPACE_NOT_FOUND | "There's no workspace with that name." |
  | WORKSPACE_SUSPENDED | "This workspace has been suspended." |
  | WORKSPACE_EXPIRED | "This demo has closed." |
  | RATE_LIMITED | "Too many attempts. Wait a minute and try again." |
  | BOT_CHECK_FAILED | "The bot check didn't pass. Complete it again." |
  | SANDBOX_CAPACITY | "Too many demos are running right now. Try again in a few minutes." |
  | PASSWORD_INCORRECT | "That password isn't right." |
  | OWNER_MUST_TRANSFER | "Transfer ownership to another admin before deleting your account." |
  | Any other code | "Something went wrong. Try again." |

- Every interactive node has a semantic label (icon buttons also get a tooltip). Status is never shown by colour alone. Never clamp the text scaler. Use `start`/`end` geometry only.

**Design tokens**
- Colours, radii and spacing equal `design/tokens.json`, light and dark; a test enforces it.
- Font: the platform default (see Task 3's ruling note).
- Dark mode uses the dark token set, not an automatic inversion.

**Code rules**
- Read "now" only from the injected `Clock` (`lib/core/clock/clock.dart`); never call `DateTime.now()` outside `SystemClock`.
- Lint: `very_good_analysis` 11.1.0 with `strict-casts`, `strict-inference` and `strict-raw-types`. `public_member_api_docs` is off (this is an app, not a library), but repositories, services and notifiers document their public methods with `///`.
- Each task is green on these four commands before its commit:
  - `dart format --output=none --set-exit-if-changed $(git ls-files 'lib/*.dart' 'test/*.dart')`
  - `flutter analyze --fatal-infos`
  - `flutter test`
  - for any task touching `api/` or `web/`, that workspace's own gates.

**Commits:** use the repository's configured author, with no tool or assistant attribution in commits, code or docs.

## Review Focus

1. **Several requests hit an expired access token at once.** For example, Home loads the dashboard, the organisation and the unread count together after 15 idle minutes. Exactly one refresh call should go out, every request should be retried once with the new token, and nobody should be signed out. Test in Task 5.
2. **The app reopens after the refresh token expired, the demo closed, or the account was deactivated.** The person should land on sign-in with the matching message ("Your session ended. Sign in again.", "This demo has closed.", or the deactivated wording). The remembered workspace should be kept and nothing should loop. Tests in Tasks 5 and 6.
3. **The server is asleep on a cold start, or the phone is offline.** After 3 s the start screen should explain that the server is waking, then carry on when it answers. Offline should show "Can't reach StaffHub…" with Try again, and keep the stored session (no sign-out). Test in Task 6.
4. **Large text (text scale 2.0) on a 320 dp wide screen**, on sign-in and on a post. Nothing should overflow, and every action should stay reachable by scrolling. Tests in Tasks 7 and 10.
5. **A post body with `javascript:` or `file:` links, raw HTML or images.** Only `http`, `https`, `mailto` and `tel` links should open. HTML should show as literal text, and images should show as their alt text, never fetched. Test in Task 10.

---

## File Structure

```
api/src/platform/platform.routes.ts          (modify: sandboxes answer like login for mobile)
api/src/platform/platform.openapi.ts         (modify: describe the mobile answer)
api/test/sandboxes.test.ts                   (modify: mobile case)
web/src/features/mobile/BotCheckBridgePage.tsx (+ .test.tsx, bot-check-bridge.ts + .test.ts)
web/src/app/router.tsx                       (modify: /mobile/bot-check route)
.github/workflows/ci.yml                     (modify: mobile job)
mobile/
  pubspec.yaml, analysis_options.yaml, l10n.yaml, build.yaml, .gitignore
  android/app/build.gradle.kts, android/app/src/main/kotlin/com/staffhub/mobile/MainActivity.kt
  lib/main.dart
  lib/app/app.dart                 StaffHubApp (MaterialApp.router, themes, l10n)
  lib/app/router.dart              routerProvider, routes, redirect
  lib/app/start_screen.dart        restoring / waking / unreachable
  lib/app/shell/app_shell.dart     navigation bar ↔ rail, app bar, sandbox banner
  lib/core/config/app_config.dart
  lib/core/clock/clock.dart
  lib/core/result/result.dart, failure.dart
  lib/core/api/api_providers.dart  bare + authed Dio
  lib/core/api/failure_from_error.dart
  lib/core/api/auth_interceptor.dart
  lib/core/api/paged.dart          Paged<T>
  lib/core/l10n/failure_message.dart
  lib/core/storage/token_store.dart, workspace_prefs.dart, theme_prefs.dart
  lib/core/platform/launcher.dart
  lib/core/theme/staffhub_tokens.dart, app_theme.dart
  lib/core/widgets/async_body.dart, person_avatar.dart, media_url.dart
  lib/features/auth/…              models, auth_api, session_repository, auth_controller, screens
  lib/features/demo/…              demo_repository, bot_check view (io/web), demo screen, sandbox banner
  lib/features/organization/…      organization model, repository, provider
  lib/features/home/…              dashboard model, repository, notifier, screen
  lib/features/posts/…             post models, repository, feed + detail notifiers, screens
  lib/features/directory/…         person models, repository, list + profile notifiers, screens
  lib/features/notifications/…     model, repository, notifier, screen, unread count
  lib/features/profile/…           profile notifier, screen, delete-account dialog
  lib/l10n/app_en.arb
  test/…                           mirrors lib/; test/support/ holds FakeAdapter, fakes, pumpApp
  test/contract/fixtures_decode_test.dart
```

---

### Task 1: The demo route answers mobile clients like login

**Files:**
- Modify: `api/src/platform/platform.routes.ts`, `api/src/platform/platform.openapi.ts`, `api/openapi.json` (regenerated), `web/src/api/schema.d.ts` (regenerated)
- Test: `api/test/sandboxes.test.ts`

**Interfaces:**
- Consumes: `sessionBody(req, res, env, result)` from `api/src/modules/auth/auth.routes.ts`. It already exists: a web caller gets the cookie, and a caller sending `X-Client-Type: mobile` gets `refreshToken` and `refreshTokenExpiresAt` in the body and no cookie.
- Produces:
  - `POST /api/v1/sandboxes` with `X-Client-Type: mobile` answers 201 with `{ user, accessToken, accessTokenExpiresAt, refreshToken, refreshTokenExpiresAt, workspace: { slug, name, expiresAt } }` and sets no `staffhub_rt` cookie.
  - Without the header, the answer is unchanged.

- [ ] **Step 1: Write the failing test.** In `api/test/sandboxes.test.ts`, add `it('a mobile demo request gets the refresh token in the body and no cookie', …)`:
  - Post with `.set('X-Client-Type', 'mobile')` and the passing Turnstile token.
  - Expect 201.
  - Expect `res.body.refreshToken` to be a non-empty string and `res.body.refreshTokenExpiresAt` to parse as a date.
  - Expect `res.headers['set-cookie']` to be undefined.
  - Then `POST /api/v1/auth/refresh` with `X-Client-Type: mobile` and body `{ refreshToken }` answers 200.
- [ ] **Step 2:** Run `npm test -w api -- sandboxes`. Expected: the new test FAILS (no `refreshToken`; a cookie is set).
- [ ] **Step 3:** In the `/sandboxes` handler, replace `webSessionBody(res, env, session)` with `sessionBody(req, res, env, session)`, keeping `workspace` spread in. Leave the sign-up verify handler unchanged; it is web-only. In `platform.openapi.ts`:
  - change the description sentence "The refresh token is always set as the staffhub_rt cookie." to "Web callers get the refresh token as the staffhub_rt cookie; a request sending X-Client-Type: mobile gets it in the body instead, as from sign-in.";
  - add the optional `X-Client-Type` header and the optional `refreshToken`/`refreshTokenExpiresAt` properties to `SandboxSession`, reusing the auth module's header schema.
- [ ] **Step 4:** Run `npm test -w api -- sandboxes`, then `npm run openapi:export -w api` and `npm run api:types -w web`. Expected: all sandboxes tests PASS. `git diff --stat` shows `api/openapi.json` and `web/src/api/schema.d.ts` changed only in the sandbox route and schema.
- [ ] **Step 5:** Run `npm test -w api`, `npm run lint -w api`, `npm run typecheck -w api` and `(cd web && npx tsc --noEmit)`. All green. Commit: `feat(api): give mobile clients the demo refresh token in the body`.

---

### Task 2: The portal's bot-check bridge page for the app

**Files:**
- Create: `web/src/features/mobile/bot-check-bridge.ts`, `web/src/features/mobile/bot-check-bridge.test.ts`, `web/src/features/mobile/BotCheckBridgePage.tsx`, `web/src/features/mobile/BotCheckBridgePage.test.tsx`
- Modify: `web/src/app/router.tsx` (a top-level lazy route `/mobile/bot-check` beside `/try`, outside the workspace session)

**Interfaces:**
- Consumes: `BotCheck` from `web/src/components/bot-check.tsx`. In development without a site key it emits `LOCAL_TOKEN` ("local-development") at once.
- Produces:
  - Page URL `{PORTAL_URL}/mobile/bot-check?origin=<app origin>`. The `origin` parameter is only needed by the iframe in the web build.
  - **Message contract:**
    1. If `window.StaffHubBotCheck?.postMessage` exists (the webview_flutter JavaScript channel), the page calls it with the token string.
    2. Otherwise, if the page is framed, it calls `window.parent.postMessage({ type: 'staffhub-bot-check', token }, allowedOrigin)`.
  - `export function allowedParentOrigin(param: string | null, own: string, dev: boolean): string | null` returns `param` when it equals `own`, or when `dev` is true and it matches `^http://localhost:\d+$`; otherwise it returns `null`.

- [ ] **Step 1: Write the failing tests.**
  - In `bot-check-bridge.test.ts`, `allowedParentOrigin`:
    - `('https://app.x.dev','https://app.x.dev',false)` → that origin;
    - `('http://localhost:5180','http://localhost:5173',true)` → `'http://localhost:5180'`;
    - the same with `dev=false` → `null`;
    - `('https://evil.test','https://app.x.dev',true)` → `null`;
    - `(null, …)` → `null`.
  - In `BotCheckBridgePage.test.tsx`:
    - "hands the token to the app's JavaScript channel": define `window.StaffHubBotCheck = { postMessage: vi.fn() }`, render the route, and expect the mock to have been called with `'local-development'`. Then delete the global.
    - "a framed page posts the token to an allowed parent origin only": stub `window.parent` with `{ postMessage: vi.fn() }` and render `?origin=http://localhost:5180`. Expect `postMessage` called with `({ type: 'staffhub-bot-check', token: 'local-development' }, 'http://localhost:5180')`. With `?origin=https://evil.test`, expect no call and the text "This page only works inside the StaffHub app.".
    - The page heading is "Checking you're a person".
- [ ] **Step 2:** Run `npx vitest run src/features/mobile` (in `web/`). Expected: FAIL (modules missing).
- [ ] **Step 3:** Implement `allowedParentOrigin` and `BotCheckBridgePage`. It is a centred panel with the `<h1>` and `<BotCheck onToken={…}>`; the token is delivered once per mount. Register the lazy route through the existing `page()` helper.
- [ ] **Step 4:** Run `npx vitest run src/features/mobile`. Expected: PASS.
- [ ] **Step 5:** Run `npm test -w web`, `(cd web && npx tsc --noEmit && npx eslint .)` and `npx prettier --check web/src`. Commit: `feat(web): add the bot-check bridge page the mobile app embeds`.

---

### Task 3: Mobile toolchain, identity, theme from tokens, CI

**Files:**
- Modify: `mobile/pubspec.yaml`, `mobile/analysis_options.yaml`, `mobile/.gitignore`, `mobile/android/app/build.gradle.kts`, `mobile/android/app/src/main/AndroidManifest.xml` (label `StaffHub`; `INTERNET` permission), `mobile/web/index.html` + `mobile/web/manifest.json` (name `StaffHub`), `.github/workflows/ci.yml`, `api/.env.example` (`CORS_ORIGINS=http://localhost:5173,http://localhost:5180`)
- Move: `mobile/android/app/src/main/kotlin/com/daniyal/staffhub_mobile/MainActivity.kt` → `…/kotlin/com/staffhub/mobile/MainActivity.kt` (package `com.staffhub.mobile`)
- Create: `mobile/l10n.yaml`, `mobile/build.yaml`, `mobile/lib/l10n/app_en.arb`, `mobile/lib/core/theme/staffhub_tokens.dart`, `mobile/lib/core/theme/app_theme.dart`, `mobile/lib/core/config/app_config.dart`, `mobile/lib/app/app.dart`, `mobile/lib/main.dart` (replaces the template)
- Delete: `mobile/test/widget_test.dart`
- Test: `mobile/test/core/theme/staffhub_tokens_test.dart`, `mobile/test/app/app_test.dart`

**Interfaces:**
- Produces:
  - `class StaffHubTokens extends ThemeExtension<StaffHubTokens>`:
    - colour fields `canvas, surface, ink, inkMuted, line, primary, onPrimary, primarySoft, success, warning, danger, focus`;
    - `double radiusControl, radiusPanel, radiusOverlay, spaceUnit, spacePanel, gutter, gutterNarrow, section`;
    - `static const StaffHubTokens light`, `static const StaffHubTokens dark`;
    - `copyWith` and `lerp`.
  - `ThemeData buildTheme(StaffHubTokens tokens, Brightness brightness)` in `app_theme.dart`. It maps the tokens onto `ColorScheme` (primary, onPrimary, surface, error = danger, outline = line, …) and component shapes (control radius on inputs and buttons, panel radius on cards).
  - `class AppConfig { const AppConfig({required this.apiUrl, required this.portalUrl}); final Uri apiUrl; final Uri portalUrl; factory AppConfig.fromEnvironment(); }`, and `final appConfigProvider = Provider<AppConfig>((ref) => throw UnimplementedError())`, overridden in `main()`.
  - `class StaffHubApp extends ConsumerWidget`: `MaterialApp.router` titled `StaffHub`, with `theme`/`darkTheme` from the tokens, `themeMode` from `themeModeProvider` (Task 12; for now a `Provider<ThemeMode>` returning `ThemeMode.system`), `localizationsDelegates`/`supportedLocales` from `AppLocalizations`, and `routerConfig` from `routerProvider` (Task 6; for now a one-route router).
- Config files:
  - `l10n.yaml`: `arb-dir: lib/l10n`, `template-arb-file: app_en.arb`, `output-dir: lib/l10n/gen`, `output-localization-file: app_localizations.dart`, `synthetic-package: false`, `nullable-getter: false`.
  - `build.yaml` restricts `json_serializable` to `explicit_to_json: true` and `field_rename: none`.
  - `analysis_options.yaml` includes `package:very_good_analysis/analysis_options.yaml`, sets the strict analyzer flags, excludes `**/*.g.dart`, `**/*.freezed.dart`, `lib/l10n/gen/**` and `build/**`, and turns off `public_member_api_docs`.

- [ ] **Step 1: Write the failing tests.**
  - `staffhub_tokens_test.dart`, "light and dark tokens equal design/tokens.json":
    - read `File('../design/tokens.json')`;
    - for each colour key, compare the hex in `color.light` and `color.dark` with `StaffHubTokens.light`/`.dark` (`ink-muted` → `inkMuted`, `on-primary` → `onPrimary`, `primary-soft` → `primarySoft`);
    - compare `radius.control/panel/overlay` and `space.unit/panel/gutter/gutterNarrow/section`.
  - `app_test.dart`, "the app uses the light tokens by default and the dark tokens in dark mode": pump `StaffHubApp` in a `ProviderScope` with `appConfigProvider` overridden, and read `Theme.of(context).extension<StaffHubTokens>()` under `platformBrightness` light and dark.
- [ ] **Step 2:** Run `flutter test` in `mobile/`. Expected: FAIL (no such libraries).
- [ ] **Step 3:** Set up the project:
  - add the packages (Tech Stack versions; dev: build_runner, freezed, json_serializable, very_good_analysis, mocktail; SDK: flutter_localizations);
  - set `flutter: generate: true`;
  - write the config files, `.gitignore` entries for the generated paths, and the identity changes;
  - write the tokens, theme, config, `StaffHubApp` and a `main()` that calls `runApp(ProviderScope(overrides: [appConfigProvider.overrideWithValue(AppConfig.fromEnvironment())], child: const StaffHubApp()))`.
  - The ARB starts with `appTitle: "StaffHub"`; later tasks add their strings.
  - **Font ruling:** the platform default is used because `tokens.json` names Atkinson Hyperlegible Next, whose web package ships only woff2, which Flutter cannot load, and downloading font files needs the user's OK. Record this as a ledger ruling and carry it forward.
- [ ] **Step 4:** Run `dart run build_runner build --delete-conflicting-outputs && flutter gen-l10n && flutter analyze --fatal-infos && flutter test`. Expected: analyze reports no issues; 2 tests PASS.
- [ ] **Step 5: Add the CI `mobile` job** in `.github/workflows/ci.yml`:
  - `ubuntu-latest`, `defaults.run.working-directory: mobile`;
  - `subosito/flutter-action@v2` with `flutter-version: 3.50.1`, `channel: stable`, `cache: true`;
  - steps: `flutter pub get`; `dart run build_runner build --delete-conflicting-outputs`; `flutter gen-l10n`; the format command from Global Constraints; `flutter analyze --fatal-infos`; `flutter test`.
  - Check the YAML parses with `python -c "import yaml,sys;print(list(yaml.safe_load(open('.github/workflows/ci.yml'))['jobs']))"`. Expected: `['api', 'web', 'e2e', 'mobile']`.
  - Commit: `chore(mobile): set up the StaffHub app toolchain, identity and design tokens`.

---

### Task 4: Core spine: Clock, Result and Failure, the API client, failure messages

**Files:**
- Create:
  - `mobile/lib/core/clock/clock.dart`
  - `mobile/lib/core/result/result.dart`, `mobile/lib/core/result/failure.dart`
  - `mobile/lib/core/api/api_providers.dart`, `mobile/lib/core/api/failure_from_error.dart`, `mobile/lib/core/api/paged.dart`
  - `mobile/lib/core/l10n/failure_message.dart`
  - `mobile/lib/core/widgets/async_body.dart`, `mobile/lib/core/widgets/media_url.dart`
  - `mobile/test/support/fake_adapter.dart`, `mobile/test/support/pump_app.dart`
- Test: `mobile/test/core/api/failure_from_error_test.dart`, `mobile/test/core/l10n/failure_message_test.dart`, `mobile/test/core/widgets/media_url_test.dart`, `mobile/test/core/widgets/async_body_test.dart`

**Interfaces:**
- Produces:
  - `abstract interface class Clock { DateTime now(); }`, `class SystemClock implements Clock`, `final clockProvider = Provider<Clock>((ref) => const SystemClock())`.
  - `sealed class Result<T, F extends Failure>` with `final class Ok<T, F extends Failure>(T value)` and `final class Err<T, F extends Failure>(F failure)`.
  - `sealed class Failure` with:
    - `NetworkFailure()`: no answer or a timeout;
    - `ApiFailure({required int status, required String code, String? detail, List<FieldError> fieldErrors})`;
    - `UnexpectedFailure(Object cause)`: an unreadable body or a programming error.
    - `FieldError({required String path, required String message})`.
  - `Failure failureFromError(Object error)`. It maps `DioException`:
    - connection errors and timeouts → `NetworkFailure`;
    - a response with an `application/problem+json` or JSON body carrying `code` → `ApiFailure`;
    - anything else → `UnexpectedFailure`.
  - `Future<Result<T, Failure>> guard<T>(Future<T> Function() call)` wraps a call and never throws.
  - `@Freezed(genericArgumentFactories: true) class Paged<T>` with `items, page, pageSize, total` and getter `bool get hasMore => page * pageSize < total`, plus `fromJson(json, T Function(Object?) fromJsonT)`.
  - Two Dio providers:
    - `final bareDioProvider = Provider<Dio>(…)`: `baseUrl` = `AppConfig.apiUrl`, connect and receive timeouts 60 s, default header `X-Client-Type: mobile`;
    - `final apiDioProvider = Provider<Dio>(…)`: the same options plus the auth interceptor added in Task 5.
  - `String failureMessage(Failure failure, AppLocalizations l10n)`. It maps `NetworkFailure` → `errorNetwork`, each listed `ApiFailure.code` → its message (Global Constraints table), and others → `errorGeneric`.
  - `Uri? resolveMediaUrl(String? url, Uri apiUrl)`: `null` stays `null`; an absolute `http(s)` URL is returned as-is; a path starting with `/` is resolved against `apiUrl`; any other scheme → `null`.
  - `class AsyncBody<T> extends StatelessWidget` (`value: AsyncValue<T>`, `data: Widget Function(T)`, `onRetry: VoidCallback`, `isEmpty: bool Function(T)?`, `empty: Widget?`). It renders:
    - loading: a centred progress indicator with semantics label "Loading";
    - error: the failure message with a "Try again" button;
    - empty: the `empty` widget;
    - data: `data(value)`.
  - Test support:
    - `class FakeAdapter implements HttpClientAdapter` scripts answers per `METHOD path` and records requests (method, path, headers, data);
    - `Future<void> pumpApp(WidgetTester, Widget, {List<Override> overrides})` wraps a widget in `ProviderScope` + `MaterialApp` with the l10n delegates and the light theme.

- [ ] **Step 1: Write the failing tests.**
  - `failure_from_error_test.dart`:
    - a 401 with body `{"type":"about:blank","title":"Unauthorized","status":401,"code":"TOKEN_EXPIRED"}` → `ApiFailure(status: 401, code: 'TOKEN_EXPIRED')`;
    - a 400 with `errors: [{path: 'email', message: 'Invalid email'}]` → its `fieldErrors`;
    - `DioExceptionType.connectionTimeout` and `connectionError` → `NetworkFailure`;
    - a 502 with an HTML body → `UnexpectedFailure`;
    - `guard` returns `Ok(1)` for `() async => 1` and `Err(NetworkFailure())` for a connection error.
  - `failure_message_test.dart`: for each code in the Global Constraints table, the exact English message; an unknown code → "Something went wrong. Try again.".
  - `media_url_test.dart`: `'/files/a.png'` against `http://localhost:4000` → `http://localhost:4000/files/a.png`; `'https://cdn.x/a.png'` unchanged; `'javascript:alert(1)'` → `null`.
  - `async_body_test.dart`: the error state shows the network message and "Try again" calls `onRetry`; the empty state shows the empty widget.
- [ ] **Step 2:** Run `flutter test test/core`. Expected: FAIL.
- [ ] **Step 3:** Implement. Add the ARB keys `errorNetwork`, `errorGeneric` and `errorInvalidCredentials` (and so on, one per code), plus `actionTryAgain` and `stateLoading`.
- [ ] **Step 4:** Run `dart run build_runner build --delete-conflicting-outputs && flutter gen-l10n && flutter test test/core`. Expected: PASS.
- [ ] **Step 5:** Run the full mobile gate. Commit: `feat(mobile): add the clock, typed results, API client and failure messages`.

---

### Task 5: Sessions: token storage, single-flight refresh, auth state

**Files:**
- Create:
  - `mobile/lib/core/storage/token_store.dart`, `mobile/lib/core/storage/workspace_prefs.dart`
  - `mobile/lib/features/auth/models/public_user.dart`, `mobile/lib/features/auth/models/session.dart`
  - `mobile/lib/features/auth/data/auth_api.dart`, `mobile/lib/features/auth/data/session_repository.dart`
  - `mobile/lib/core/api/auth_interceptor.dart`
  - `mobile/lib/features/auth/auth_controller.dart`
- Modify: `mobile/lib/core/api/api_providers.dart` (attach the interceptor)
- Test: `mobile/test/core/api/auth_interceptor_test.dart`, `mobile/test/features/auth/session_repository_test.dart`, `mobile/test/features/auth/auth_controller_test.dart`

**Interfaces:**
- Consumes: Task 4's `bareDioProvider`, `apiDioProvider`, `guard`, `Failure` and `clockProvider`.
- **Storage:**
  - `abstract interface class TokenStore { Future<String?> readRefreshToken(); Future<void> writeRefreshToken(String token); Future<void> clear(); }`, with `SecureTokenStore` backed by `FlutterSecureStorage` under key `staffhub.refreshToken`, and `tokenStoreProvider`.
  - `abstract interface class DemoSessionStore { Future<String?> readSlug(); Future<void> writeSlug(String slug); Future<void> clear(); }`, with `SharedPrefsDemoSessionStore` (key `staffhub.demo.slug`) and `demoSessionStoreProvider`. A signed-in demo keeps its slug here instead of in `WorkspacePrefs`.
- `@freezed class RememberedWorkspace { slug, name }` and `abstract interface class WorkspacePrefs { Future<RememberedWorkspace?> read(); Future<void> write(RememberedWorkspace w); Future<void> clear(); }`, with `SharedPrefsWorkspacePrefs` (keys `staffhub.workspace.slug`, `staffhub.workspace.name`), `workspacePrefsProvider`, and `sharedPreferencesProvider` (overridden in `main()` with `await SharedPreferences.getInstance()`).
- **Models:**
  - `@freezed class PublicUser { id, email, fullName, role (UserRole enum: employee|admin|owner, with unknown values decoded as employee), String? departmentId, String? jobTitle, String? avatarUrl }`. Admin rights are `role != employee`.
  - `@freezed class SessionTokens { accessToken, DateTime accessTokenExpiresAt, refreshToken, DateTime refreshTokenExpiresAt }`.
  - `@freezed class Session { PublicUser user, String workspaceSlug }`.
- **`AuthApi`** (bare Dio, no interceptor):
  - `Future<({PublicUser user, SessionTokens tokens})> login({required String workspace, required String email, required String password})`;
  - `refresh(String refreshToken)`, with the same return type;
  - `Future<void> logout(String refreshToken)`.
- **`SessionRepository`:**
  - `signIn({required RememberedWorkspace workspace, required String email, required String password})` → `Result<Session, Failure>`. It stores the refresh token, holds the access token in memory, writes `workspace` to `WorkspacePrefs` and clears `DemoSessionStore`.
  - `restore()` → `Result<Session?, Failure>`. With no stored token it returns `Ok(null)` without a network call. Otherwise it refreshes and then returns the session from `GET /auth/me`. The workspace slug comes from `DemoSessionStore` when it holds one, else from `WorkspacePrefs`. REFRESH_INVALID, REFRESH_EXPIRED, REFRESH_REUSED, ACCOUNT_DISABLED, WORKSPACE_* → clear the token and return `Err`. `NetworkFailure` → keep the token and return `Err`.
  - `refreshAccessToken()` → `Future<String?>`: single flight. Concurrent callers share one `Future`. A REFRESH_RACE answer re-reads the stored token and retries once.
  - `Future<Session> adoptSession({required PublicUser user, required SessionTokens tokens, required String workspaceSlug, required bool isDemo})`: stores the tokens and, when `isDemo`, writes `DemoSessionStore`. Used by Tasks 8 and 12 for demo and persona sessions.
  - `signOut()`: best-effort `logout`, then always clear the token, the access token and `DemoSessionStore` (never `WorkspacePrefs`).
  - `String? get accessToken`.
- **`AuthInterceptor extends QueuedInterceptor`** (a plain `Interceptor` with an internal lock is acceptable if `QueuedInterceptor` serialises errors in a way that breaks the concurrency test):
  - `onRequest`: adds `Authorization: Bearer <token>` when present.
  - `onError`: on a 401 whose request carried a token, for any path not under `/api/v1/auth/` except `/auth/me`, it awaits `refreshAccessToken()` and retries once with `extra['staffhub.retried'] = true`. If there is no new token it calls `onSessionEnded(SessionEndReason.expired)`.
  - On a 403 with code `WORKSPACE_EXPIRED`, `WORKSPACE_SUSPENDED` or `ACCOUNT_DISABLED` it calls `onSessionEnded(SessionEndReason.fromCode(code))`.
- **`AuthController`:**
  - `sealed class AuthState`: `AuthRestoring()`, `AuthUnreachable()`, `AuthSignedOut({SessionEndReason? reason})`, `AuthSignedIn(Session session)`.
  - `enum SessionEndReason { expired, demoClosed, suspended, disabled, deleted, signedOut }`.
  - `class AuthController extends Notifier<AuthState>` with `restore()`, `signIn({required RememberedWorkspace workspace, required String email, required String password}) → Future<Result<void, Failure>>`, `adopt(Session)`, `sessionEnded(SessionEndReason)`, `signOut()` and `signOutEverywhere()` (`POST /auth/logout-all` through the authed Dio, then a local sign-out).
  - `final authControllerProvider = NotifierProvider<AuthController, AuthState>(AuthController.new)`.

- [ ] **Step 1: Write the failing tests**, all with `FakeAdapter` and an in-memory `TokenStore` fake.
  - `auth_interceptor_test.dart`:
    - "three requests that get 401 together cause exactly one refresh and are all retried with the new token". Script `GET /api/v1/dashboard`, `/organization` and `/notifications/unread-count` to answer 401 TOKEN_EXPIRED when the old token is sent and 200 with the new one. The refresh answers once, after a 50 ms delay. Fire all three with `Future.wait`. Expect 3 successes, `adapter.count('POST /api/v1/auth/refresh') == 1`, and the stored refresh token replaced.
    - "a failed refresh ends the session as expired": refresh answers 401 REFRESH_EXPIRED. Expect `onSessionEnded(SessionEndReason.expired)` called once, the original call to give `Err(ApiFailure(code: 'TOKEN_EXPIRED'))`, and the token store cleared.
    - "a 403 WORKSPACE_EXPIRED ends the session as demoClosed without refreshing".
    - "a request already retried is not refreshed again".
    - "every request sends X-Client-Type: mobile".
  - `session_repository_test.dart`:
    - "restore with no stored token makes no request and returns null";
    - "restore offline keeps the token and returns NetworkFailure";
    - "restore with REFRESH_REUSED clears the token";
    - "REFRESH_RACE retries once with the token re-read from storage";
    - "signIn stores the refresh token from the body and remembers the workspace".
  - `auth_controller_test.dart` (`ProviderContainer.test()` with the repository faked by mocktail):
    - `restore` → `AuthSignedIn` when the repository returns a session, `AuthSignedOut()` for `null`, `AuthUnreachable` for `NetworkFailure`;
    - `sessionEnded(demoClosed)` → `AuthSignedOut(reason: demoClosed)`, with the remembered workspace untouched.
- [ ] **Step 2:** Run `flutter test test/core/api test/features/auth`. Expected: FAIL.
- [ ] **Step 3:** Implement. The interceptor gets `refreshAccessToken` and `onSessionEnded` as constructor callbacks, wired in `apiDioProvider` through `ref.read`, so there is no import cycle.
- [ ] **Step 4:** Run codegen, then `flutter test test/core/api test/features/auth`. Expected: PASS.
- [ ] **Step 5:** Run the full gate. Commit: `feat(mobile): keep sessions with single-flight token refresh`.

---

### Task 6: Router, start screen with "waking the server", welcome screen

**Files:**
- Create: `mobile/lib/app/router.dart`, `mobile/lib/app/start_screen.dart`, `mobile/lib/features/auth/ui/welcome_screen.dart`, `mobile/lib/core/platform/launcher.dart`
- Modify: `mobile/lib/app/app.dart` (use `routerProvider`)
- Test: `mobile/test/app/router_test.dart`, `mobile/test/app/start_screen_test.dart`, `mobile/test/features/auth/welcome_screen_test.dart`

**Interfaces:**
- Consumes: `authControllerProvider`, `AuthState`, `workspacePrefsProvider`.
- **`Launcher`:** `abstract interface class Launcher { Future<bool> open(Uri uri); }`, with `UrlLauncher` (`launchUrl` with `LaunchMode.externalApplication`) and `launcherProvider`.
- **Route paths** (`abstract final class Routes`):

  | Name | Path |
  |---|---|
  | start | `/start` |
  | welcome | `/welcome` |
  | workspace | `/workspace` |
  | login | `/login` |
  | demo | `/demo` |
  | home | `/home` |
  | news | `/news` |
  | post | `/news/:postId` |
  | directory | `/directory` |
  | person | `/directory/:userId` |
  | notifications | `/notifications` |
  | profile | `/profile` |

- **`routerProvider`:** `Provider<GoRouter>` with `refreshListenable` driven by `authControllerProvider` changes. The redirect works like this:
  - `AuthRestoring` or `AuthUnreachable` → `/start`;
  - `AuthSignedOut` on a signed-in path or `/start` → `/login` when a workspace is remembered, else `/welcome`;
  - `AuthSignedIn` on a public path (`/start`, `/welcome`, `/workspace`, `/login`, `/demo`) → `/home`;
  - an unknown path → a "Page not found" screen with "Go home".
  - Pages use material_ui's `MaterialPage` through `pageBuilder`, so transitions follow the platform.
  - The shell routes are declared with placeholder `Text` screens until Task 9.
- **`StartScreen`:**
  - while restoring, a progress indicator;
  - after 3 s still restoring (a `Timer` created in the screen's notifier `StartNotifier`, cancelled on dispose), the waking text: title "Waking the server" and body "The free server sleeps when no one has used it for a while. The first visit can take up to a minute.";
  - for `AuthUnreachable`, the network message with "Try again" (calls `restore()`).
- **`WelcomeScreen`:** the app name, the line "Your organisation's news, people and requests in one place.", and three actions in this order:
  1. "Enter your workspace" → `/workspace`;
  2. "Create a workspace" → `launcher.open(portalUrl.resolve('/signup'))`;
  3. "Try a demo" → `/demo`.

- [ ] **Step 1: Write the failing tests.**
  - `router_test.dart`, with a fake `AuthController` whose state the test sets:
    - restoring → shows `StartScreen`;
    - signed out with no remembered workspace → `WelcomeScreen`;
    - signed out with `acme` remembered → `/login`;
    - signed in at `/welcome` → `/home`;
    - `/nowhere` signed in → "Page not found".
  - `start_screen_test.dart`:
    - "after 3 s still restoring, explains that the server is waking": pump, `tester.pump(const Duration(seconds: 3))`, then expect "Waking the server";
    - "unreachable shows the network message and Try again restores": tap and verify `restore()` was called.
  - `welcome_screen_test.dart`:
    - the three buttons in order (by `find.byType(FilledButton/OutlinedButton/TextButton)` text order);
    - "Create a workspace" calls the fake `Launcher` with `http://localhost:5173/signup`.
- [ ] **Step 2:** Run `flutter test test/app test/features/auth/welcome_screen_test.dart`. Expected: FAIL.
- [ ] **Step 3:** Implement. `StaffHubApp` becomes a `ConsumerStatefulWidget` whose `initState` calls `unawaited(ref.read(authControllerProvider.notifier).restore())`. `restore()` never throws: every outcome becomes an `AuthState`.
- [ ] **Step 4:** Run the same tests. Expected: PASS.
- [ ] **Step 5:** Run the full gate. Commit: `feat(mobile): route by session state and explain cold starts`.

---

### Task 7: Workspace entry, sign-in, find my workspace, forgot password

**Files:**
- Create:
  - `mobile/lib/features/auth/data/workspace_repository.dart`
  - `mobile/lib/features/auth/ui/workspace_screen.dart`, `mobile/lib/features/auth/ui/workspace_notifier.dart`
  - `mobile/lib/features/auth/ui/login_screen.dart`, `mobile/lib/features/auth/ui/login_notifier.dart`
  - `mobile/lib/features/auth/ui/find_workspace_sheet.dart`, `mobile/lib/features/auth/ui/forgot_password_sheet.dart`
- Test: `mobile/test/features/auth/workspace_screen_test.dart`, `mobile/test/features/auth/login_screen_test.dart`, `mobile/test/features/auth/workspace_repository_test.dart`

**Interfaces:**
- Consumes: `bareDioProvider`, `guard`, `AuthController.signIn`, `WorkspacePrefs`, `failureMessage`.
- **`WorkspaceRepository`:**
  - `lookUp(String slug)` → `Result<RememberedWorkspace, Failure>` (`GET /api/v1/workspaces/{slug}`);
  - `findWorkspaces(String email)` → `Result<void, Failure>` (`POST /api/v1/workspaces/find`);
  - `requestPasswordReset({required String workspace, required String email})` → `Result<void, Failure>` (`POST /api/v1/auth/forgot-password`).
- `String normaliseWorkspaceSlug(String input)`: trims, lower-cases, and turns runs of spaces or underscores into one `-`. Validation then follows the API's pattern `^[a-z0-9]+(-[a-z0-9]+)*$`, length 3–32.
- **`WorkspaceScreen`:** field "Workspace name" (hint "The name in your workspace's web address, for example acme"), "Continue", and a "Find my workspace" text button that opens `FindWorkspaceSheet`. On success it remembers the workspace and goes to `/login`.
- **`LoginScreen`:**
  - heading "Sign in to {workspaceName}" with the slug under it, and "Change workspace" (clears `WorkspacePrefs`, then `/workspace`);
  - fields "Email" (email keyboard, autofill email) and "Password" (obscured, with a show/hide toggle labelled "Show password"/"Hide password", autofill password);
  - "Sign in", which is disabled while submitting so a double tap signs in once;
  - "Forgot password?" opens `ForgotPasswordSheet`;
  - when reached with a `SessionEndReason`, a banner above the form: expired → "Your session ended. Sign in again."; demoClosed → "This demo has closed."; suspended/disabled → the API wording; deleted → "Your account has been deleted.".
- **Sheet confirmations:**
  - find workspace: "If that email has accounts, we've sent it a list.";
  - forgot password: "If that email has an account in this workspace, we've sent it a link to set a new password.".

- [ ] **Step 1: Write the failing tests.**
  - `workspace_repository_test.dart`: `normaliseWorkspaceSlug('  Acme Health ')` → `'acme-health'`; `lookUp` 404 → `Err(ApiFailure(code: 'WORKSPACE_NOT_FOUND'))`.
  - `workspace_screen_test.dart`:
    - typing "Acme" and Continue requests `GET /api/v1/workspaces/acme` and lands on login;
    - a 404 shows "There's no workspace with that name." under the field;
    - "ab" shows a length message without a request.
  - `login_screen_test.dart`:
    - a double tap on Sign in sends one `POST /api/v1/auth/login` with body `{workspace: 'acme', email, password}`;
    - 401 INVALID_CREDENTIALS shows its message;
    - reached after `SessionEndReason.expired` shows "Your session ended. Sign in again.";
    - "Change workspace" clears the remembered workspace;
    - **large text**: at `textScaler: TextScaler.linear(2)` and a 320×640 surface there are no overflow exceptions (`tester.takeException()` is null) and "Sign in" can be scrolled into view and tapped;
    - the forgot-password sheet posts `{workspace: 'acme', email}` and shows its confirmation.
- [ ] **Step 2:** Run `flutter test test/features/auth`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement with `Form` + `GlobalKey<FormState>`, `TextInputAction.next`/`done`, and `AutofillGroup`. All strings go in the ARB.
- [ ] **Step 4:** Run `flutter test test/features/auth`. Expected: PASS.
- [ ] **Step 5:** Run the full gate. Commit: `feat(mobile): enter a workspace and sign in`.

---

### Task 8: Try a demo: the Turnstile view, demo sessions, the demo banner

**Files:**
- Create:
  - `mobile/lib/features/demo/bot_check/bot_check_view.dart`: the `BotCheckViewBuilder` typedef + provider, with a conditional import of `bot_check_view_io.dart` (webview_flutter) and `bot_check_view_web.dart` (iframe via `package:web` + `HtmlElementView`)
  - `mobile/lib/features/demo/bot_check/bridge_message.dart`
  - `mobile/lib/features/demo/data/demo_repository.dart`
  - `mobile/lib/features/demo/ui/demo_screen.dart`, `mobile/lib/features/demo/ui/demo_notifier.dart`
  - `mobile/lib/features/organization/models/organization.dart`, `mobile/lib/features/organization/data/organization_repository.dart`, `mobile/lib/features/organization/organization_provider.dart`
  - `mobile/lib/features/demo/ui/sandbox_banner.dart`
- Test: `mobile/test/features/demo/bridge_message_test.dart`, `mobile/test/features/demo/demo_screen_test.dart`, `mobile/test/features/demo/sandbox_banner_test.dart`, `mobile/test/features/organization/organization_repository_test.dart`

**Interfaces:**
- Consumes: Task 1's mobile sandbox answer, Task 2's bridge page and message contract, `SessionRepository.adoptSession(…, isDemo: true)`, `AuthController.adopt`, `Clock`.
- **Bot check view:**
  - `typedef BotCheckViewBuilder = Widget Function({required Uri pageUrl, required ValueChanged<String> onToken, required VoidCallback onFailed});` with `botCheckViewBuilderProvider`.
  - `Uri botCheckPageUrl(AppConfig config, {String? appOrigin})` → `{portalUrl}/mobile/bot-check`, with `?origin=<appOrigin>` on the web.
  - `String? tokenFromBridgeMessage(Object? data, {required String messageOrigin, required String portalOrigin})` returns the token only when `messageOrigin == portalOrigin` and `data` is a map with `type == 'staffhub-bot-check'` and a non-empty string `token`.
  - The io view: a `WebViewWidget` with JavaScript unrestricted, the JavaScript channel `StaffHubBotCheck` forwarding `message.message` to `onToken`, and navigation limited to `portalUrl`'s origin plus `https://challenges.cloudflare.com`.
- **`DemoRepository.create(String turnstileToken)`** → `Result<({Session session, SessionTokens tokens, DemoWorkspace workspace}), Failure>` (`POST /api/v1/sandboxes`), where `@freezed DemoWorkspace { slug, name, DateTime expiresAt }`. A demo workspace is not written to `WorkspacePrefs`; demos close within a day.
- **Organisation:**
  - `@freezed class Organization { id, slug, name, String? logoUrl, bool isSandbox, DateTime? expiresAt }` (other fields ignored);
  - `OrganizationRepository.fetch()` → `Result<Organization, Failure>` (`GET /api/v1/organization`, authed Dio);
  - `final organizationProvider = FutureProvider.autoDispose<Organization>` that throws the `Failure`. It is watched by the shell and kept alive while signed in.
- **`DemoScreen`:**
  - title "Try a demo";
  - body "You'll get your own demo workspace with sample people and content, signed in as its admin. It closes after 24 hours.";
  - then the bot-check view. On a token it calls `create()`. While creating it shows "Setting up your demo…".
  - BOT_CHECK_FAILED, SANDBOX_CAPACITY and RATE_LIMITED show their messages with "Try again", which remounts the bot-check view with a new `Key`.
- **`SandboxBanner`** (shown in the shell when `organization.isSandbox`): "This is a demo workspace. It closes in {time}." Time is ICU-plural hours when 1 h or more, else minutes; 0 → "This demo workspace has closed.". A `minuteTickerProvider` (`StreamProvider<DateTime>` built from `Clock` + `Stream.periodic(1 min)`) keeps it current.
- `Duration demoTimeLeft(DateTime expiresAt, DateTime now)` clamps at `Duration.zero`.

- [ ] **Step 1: Write the failing tests.**
  - `bridge_message_test.dart`:
    - a good message → the token;
    - the wrong origin → `null`;
    - a wrong `type`, an empty token or a non-map → `null`.
  - `demo_screen_test.dart`, overriding `botCheckViewBuilderProvider` with a fake button labelled "Pass bot check" that calls `onToken('tok')`:
    - tapping it posts `POST /api/v1/sandboxes` with `{turnstileToken: 'tok'}` and header `X-Client-Type: mobile`;
    - the refresh token from the answer is stored;
    - the auth state becomes `AuthSignedIn` with workspace slug `demo-ab12cd34`;
    - 503 SANDBOX_CAPACITY shows its message and "Try again" shows the bot check again.
  - `sandbox_banner_test.dart`, with a fixed `Clock` at `2026-12-16T10:00:00Z`: expiresAt `+23 h 10 min` → "It closes in 23 hours."; `+40 min` → "It closes in 40 minutes."; past → "This demo workspace has closed.".
  - `organization_repository_test.dart`: decodes `../api/test/fixtures/contracts/organization.json`.
- [ ] **Step 2:** Run `flutter test test/features/demo test/features/organization`. Expected: FAIL.
- [ ] **Step 3:** Implement. Android: confirm `webview_flutter` needs no manifest change beyond `INTERNET` (Task 3).
- [ ] **Step 4:** Run the same tests. Expected: PASS.
- [ ] **Step 5:** Run the full gate. Commit: `feat(mobile): try a demo behind the bot check`.

---

### Task 9: The shell and Home

**Files:**
- Create:
  - `mobile/lib/app/shell/app_shell.dart`
  - `mobile/lib/features/home/models/dashboard.dart`, `mobile/lib/features/home/data/dashboard_repository.dart`, `mobile/lib/features/home/home_notifier.dart`, `mobile/lib/features/home/ui/home_screen.dart`
  - `mobile/lib/features/posts/models/post.dart`, `mobile/lib/features/posts/data/posts_repository.dart` (models and `feed` only; Task 10 adds the rest)
  - `mobile/lib/core/widgets/person_avatar.dart`
- Modify: `mobile/lib/app/router.dart` (a `StatefulShellRoute.indexedStack` with branches home, news, directory)
- Test: `mobile/test/app/shell/app_shell_test.dart`, `mobile/test/features/home/home_screen_test.dart`, `mobile/test/features/home/dashboard_repository_test.dart`, `mobile/test/features/posts/posts_repository_test.dart`

**Interfaces:**
- Consumes: `organizationProvider`, `SandboxBanner`, `unreadCountProvider` (declared here as `FutureProvider.autoDispose<int>` on `GET /api/v1/notifications/unread-count`; Task 12 reuses it), `Clock`.
- **`AppShell`:**
  - The app bar title is the organisation name, with its logo (24 dp, `resolveMediaUrl`, decorative) when `logoUrl` is set.
  - Actions:
    - a bell `IconButton` with a badge, tooltip and semantics "Notifications, {count} unread" (ICU plural; "Notifications" when 0) → `/notifications`;
    - a `PersonAvatar` button labelled "Your profile" → `/profile`.
  - The body holds the `SandboxBanner` (when a demo) above the branch navigator.
  - Below 600 dp wide: a `NavigationBar` with destinations Home (`home_outlined`), News (`newspaper_outlined`), Directory (`people_outline`). From 600 dp: a `NavigationRail` with the same destinations and labels shown.
  - Re-selecting the current tab pops it to its root.
  - The unread count reloads when the app resumes (`AppLifecycleListener` `onResume` → `ref.invalidate(unreadCountProvider)`).
- **Dashboard model:** `@freezed Dashboard { List<LeaveBalanceSummary> leaveBalances, TicketCounts tickets, List<PinnedPost> pinnedPosts, List<Holiday> upcomingHolidays, int pendingApprovals, int unreadNotifications }`, with nested types matching `dashboard.json`.
- **`DashboardRepository.fetch()`** → `Result<Dashboard, Failure>`.
- **`HomeNotifier extends AsyncNotifier<HomeView>`**, where `@freezed HomeView { Dashboard dashboard, List<PostSummary> toAcknowledge }`. `toAcknowledge` comes from `PostsRepository.feed(kind: PostKind.announcement)`, filtered to `requiresAck && acknowledgedAt == null`.
- **Posts (created here, extended in Task 10):** `enum PostKind { news, announcement }`; `@freezed PostSummary { id, kind, title, summary, String? coverUrl, DepartmentRef? department, bool isPinned, bool requiresAck, DateTime publishedAt, PostAuthor author, DateTime? acknowledgedAt }` and `PostDetail` (the same plus `bodyMd`), matching `posts-feed.json`/`post-detail.json`. `PostsRepository.feed({PostKind? kind, String? q, int page = 1})` → `Future<Result<Paged<PostSummary>, Failure>>`.
- **`HomeScreen`** (pull-to-refresh). Sections in order, each hidden when empty:
  1. the greeting "Good morning/afternoon/evening, {firstName}" from `Clock` local hour (5–11 morning, 12–17 afternoon, else evening);
  2. "To acknowledge" (tap → post);
  3. "Pinned";
  4. "Your leave": each balance as "{available} of {entitled} days left" with the type's colour dot plus its name; types with `tracksBalance == false` show "Not tracked";
  5. "Your tickets": open, in progress, overdue counts; overdue shown with a warning icon and the word "overdue";
  6. "Upcoming holidays": name and date via `DateFormat.MMMEd(locale)`;
  7. when `pendingApprovals > 0`: "{n} leave requests are waiting for you." (ICU plural) with the line "Approving on mobile is coming soon. Use the web portal for now.".

- [ ] **Step 1: Write the failing tests.**
  - `dashboard_repository_test.dart`: decodes `dashboard.json`.
  - `posts_repository_test.dart`:
    - decodes `posts-feed.json` and `post-detail.json`;
    - `feed(kind: PostKind.announcement, q: 'flu', page: 2)` requests `/api/v1/posts?page=2&pageSize=20&kind=announcement&q=flu`.
  - `app_shell_test.dart`:
    - at 400 dp wide a `NavigationBar` with 3 destinations, at 800 dp a `NavigationRail`;
    - the bell's semantics label is "Notifications, 3 unread" for a count of 3;
    - a demo organisation shows the banner and a normal one doesn't.
  - `home_screen_test.dart`, with a fixed `Clock` at local 09:00:
    - "Good morning, Sam";
    - an announcement with `requiresAck: true, acknowledgedAt: null` appears under "To acknowledge";
    - "17 of 20 days left";
    - with `pendingApprovals: 2`, "2 leave requests are waiting for you.";
    - an API error shows the network message and Try again refetches.
- [ ] **Step 2:** Run `flutter test test/app/shell test/features/home test/features/posts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the same tests. Expected: PASS.
- [ ] **Step 5:** Run the full gate. Commit: `feat(mobile): add the app shell and home`.

---

### Task 10: News and announcements: feed, post, acknowledge

**Files:**
- Create:
  - `mobile/lib/features/posts/feed_notifier.dart`, `mobile/lib/features/posts/post_notifier.dart`
  - `mobile/lib/features/posts/ui/news_screen.dart`, `mobile/lib/features/posts/ui/post_screen.dart`, `mobile/lib/features/posts/ui/post_body.dart`
  - `mobile/lib/core/formatting/dates.dart`
- Modify: `mobile/lib/features/posts/data/posts_repository.dart` (add `post` and `acknowledge`)
- Test: `mobile/test/features/posts/posts_repository_test.dart` (extend), `mobile/test/features/posts/news_screen_test.dart`, `mobile/test/features/posts/post_screen_test.dart`, `mobile/test/features/posts/post_body_test.dart`, `mobile/test/core/formatting/dates_test.dart`

**Interfaces:**
- Consumes: Task 9's `PostKind`, `PostSummary`, `PostDetail` and `PostsRepository.feed`; `Paged<T>`, `apiDioProvider`, `Launcher`, `resolveMediaUrl`, `Clock`.
- **`PostsRepository` additions:**
  - `post(String id)` → `Result<PostDetail, Failure>`;
  - `acknowledge(String id)` → `Result<PostDetail, Failure>`.
- **`FeedNotifier`** (`AsyncNotifier.autoDispose` family on `FeedQuery({PostKind? kind, String q})`): holds `@freezed FeedState { List<PostSummary> items, int total, int page, bool loadingMore, Failure? loadMoreFailure }` and `loadMore()`, ignored while loading or when nothing is left.
- **`PostNotifier`** (family on id): `acknowledge()` goes through the repository and replaces the state with the returned detail. On ACK_NOT_REQUIRED it refetches.
- **`NewsScreen`:**
  - a `SegmentedButton` with All, Announcements and News;
  - a search field "Search posts" debounced by 300 ms (`Timer` in the screen state, disposed);
  - a list with pinned items marked by a pin icon plus the word "Pinned";
  - load more within 400 px of the end;
  - pull-to-refresh;
  - empty state "No posts yet." (or "No posts match your search." with "Clear the search").
- **`PostScreen`:**
  - title; author name and job title; `formatPostDate(publishedAt, now, locale)`;
  - the cover image (`CachedNetworkImage` through `resolveMediaUrl`) when present;
  - the body;
  - for `requiresAck && acknowledgedAt == null`, a pinned bottom bar with "I've read this" (disabled while sending). Once acknowledged: "You acknowledged this on {date}.".
- **`PostBody`:** `MarkdownBody(data: bodyMd, selectable: true, styleSheet: <built from our ThemeData text styles and tokens>, onTapLink: …)`.
  - Links open through `Launcher` only for schemes `http`, `https`, `mailto` and `tel`; others do nothing.
  - `imageBuilder` (or `sizedImageBuilder`) renders the alt text, never a network image.
  - Inline HTML renders as literal text: pass an `extensionSet` without HTML blocks, or escape `<` before parsing; pick whichever the package supports and test it.
- `String formatPostDate(DateTime at, DateTime now, String locale)`:
  - less than 1 min → "Just now";
  - less than 1 h → "{n} min ago";
  - the same local day → "Today at {jm}";
  - the previous local day → "Yesterday at {jm}";
  - otherwise `DateFormat.yMMMd(locale)`.

- [ ] **Step 1: Write the failing tests.**
  - `posts_repository_test.dart` (extend): `acknowledge('p1')` posts `/api/v1/posts/p1/acknowledge` and decodes the answer as `PostDetail`.
  - `news_screen_test.dart`:
    - choosing News refetches with `kind=news`;
    - typing "flu" sends one request after 300 ms, not one per key;
    - scrolling to the end loads page 2 and appends;
    - when `total` is reached no further request is made;
    - the empty search state shows "Clear the search".
  - `post_screen_test.dart`:
    - "I've read this" posts `/api/v1/posts/p1/acknowledge` once on a double tap and then shows "You acknowledged this on Dec 16, 2026.";
    - **large text** at scale 2.0 and 320 dp shows no overflow, and the acknowledge bar stays visible.
  - `post_body_test.dart`:
    - tapping `[site](https://example.org)` calls `Launcher.open` with that URI;
    - `[x](javascript:alert(1))` and `[f](file:///etc/passwd)` don't call it;
    - `<b>bold</b>` shows the literal text `<b>bold</b>`;
    - `![chart](https://example.org/a.png)` shows "chart" and creates no `Image` widget.
  - `dates_test.dart`: the five `formatPostDate` branches with `now = 2026-12-16 15:00` local.
- [ ] **Step 2:** Run `flutter test test/features/posts test/core/formatting`. Expected: FAIL.
- [ ] **Step 3:** Implement. Register `/news/:postId` as a route inside the news branch, so Home and notifications can push it.
- [ ] **Step 4:** Run the same tests. Expected: PASS.
- [ ] **Step 5:** Run the full gate. Commit: `feat(mobile): read news and acknowledge announcements`.

---

### Task 11: Staff directory and profiles

**Files:**
- Create:
  - `mobile/lib/features/directory/models/person.dart`, `mobile/lib/features/directory/models/department.dart`
  - `mobile/lib/features/directory/data/directory_repository.dart`
  - `mobile/lib/features/directory/directory_notifier.dart`, `mobile/lib/features/directory/person_notifier.dart`
  - `mobile/lib/features/directory/ui/directory_screen.dart`, `mobile/lib/features/directory/ui/person_screen.dart`
  - `mobile/lib/core/platform/contact_uris.dart`
- Test: `mobile/test/features/directory/directory_repository_test.dart`, `mobile/test/features/directory/directory_screen_test.dart`, `mobile/test/features/directory/person_screen_test.dart`, `mobile/test/core/platform/contact_uris_test.dart`

**Interfaces:**
- Consumes: `Paged<T>`, `Launcher`, `PersonAvatar`, and the paging pattern from Task 10 (copy its `loadMore` shape; do not abstract it in this plan).
- **Models:**
  - `@freezed DirectoryPerson { id, fullName, String? jobTitle, String? avatarUrl, email, String? departmentId, String? departmentName, String? phone, String? extension, String? location }` (`directory.json`);
  - `PersonProfile` adds `String? hiredOn, PersonRef? manager, List<PersonRef> directReports` (`directory-profile.json`);
  - `Department { id, slug, name }`, with the shape read from `departments.json`.
- **`DirectoryRepository`:**
  - `people({String? q, String? departmentId, int page = 1})`;
  - `person(String id)`;
  - `departments()` → `Result<List<Department>, Failure>`.
- **`DirectoryScreen`:**
  - search "Search people" (300 ms debounce);
  - a department filter (a dropdown labelled "Department", first option "All departments");
  - rows with avatar, name, job title and department;
  - load more and pull-to-refresh;
  - empty states "No one matches your search." with "Clear the search", and "No people yet.".
- **`PersonScreen`:**
  - avatar, name, job title, department;
  - contact rows: Email (→ `mailto:`), Phone (→ `tel:`), Extension (text only), Location. Each row is a `ListTile` with an icon plus a text label, and is hidden when the value is `null`;
  - "Manager" (tap → that profile) and "Direct reports".
- `Uri? telUri(String phone)` keeps `+` and digits only and returns `null` when fewer than 3 digits. `Uri mailtoUri(String email)`.

- [ ] **Step 1: Write the failing tests.**
  - `directory_repository_test.dart`:
    - decodes `directory.json`, `directory-profile.json` and `departments.json`;
    - `people(q: 'sam', departmentId: 'd1', page: 1)` requests `/api/v1/directory?page=1&pageSize=20&q=sam&departmentId=d1`.
  - `directory_screen_test.dart`:
    - the debounced search;
    - choosing a department refetches with `departmentId`;
    - load more appends.
  - `person_screen_test.dart`:
    - tapping Email calls `Launcher.open(Uri.parse('mailto:aiko.sandoval@staffhub.test'))`;
    - tapping Phone calls it with `tel:+15550142`;
    - a profile with `phone: null` shows no Phone row;
    - tapping a direct report opens their profile.
  - `contact_uris_test.dart`: `telUri('+1 555 0142')` → `tel:+15550142`; `telUri('ext')` → `null`.
- [ ] **Step 2:** Run `flutter test test/features/directory test/core/platform`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the same tests. Expected: PASS.
- [ ] **Step 5:** Run the full gate. Commit: `feat(mobile): browse the staff directory`.

---

### Task 12: Notifications and your profile: theme, sign-out, demo views, delete account

**Files:**
- Create:
  - `mobile/lib/features/notifications/models/app_notification.dart`, `mobile/lib/features/notifications/data/notifications_repository.dart`
  - `mobile/lib/features/notifications/notifications_notifier.dart`, `mobile/lib/features/notifications/notification_links.dart`
  - `mobile/lib/features/notifications/ui/notifications_screen.dart`
  - `mobile/lib/core/storage/theme_prefs.dart`
  - `mobile/lib/features/profile/profile_notifier.dart`, `mobile/lib/features/profile/ui/profile_screen.dart`, `mobile/lib/features/profile/ui/delete_account_dialog.dart`
  - `mobile/lib/features/demo/data/persona_repository.dart`
- Modify: `mobile/lib/app/app.dart` (`themeModeProvider` from `ThemePrefs`)
- Test: `mobile/test/features/notifications/notification_links_test.dart`, `mobile/test/features/notifications/notifications_screen_test.dart`, `mobile/test/features/profile/profile_screen_test.dart`, `mobile/test/features/notifications/notifications_repository_test.dart`

**Interfaces:**
- Consumes: `unreadCountProvider` (Task 9), `organizationProvider`, `AuthController.signOut/signOutEverywhere/adopt/sessionEnded`, `SessionRepository.adoptSession`, `Paged<T>`.
- **Notifications:**
  - `@freezed AppNotification { id, type, title, String? body, String? link, DateTime? readAt, DateTime createdAt }`.
  - `NotificationsRepository`: `list({bool unreadOnly = false, int page = 1})`, `markRead(String id)`, `markAllRead()`.
  - `String? appRouteForLink(String? link)`: `/posts/<id>` → `/news/<id>`; `/directory/<id>` → `/directory/<id>`; anything else → `null`.
  - `NotificationsScreen`:
    - a toggle "Unread only";
    - "Mark all as read" (`IconButton` + tooltip);
    - rows show the title, body, `formatPostDate`, and unread marked by a dot plus semantics "Unread";
    - tapping marks the row read (optimistically, rolled back on failure with a snackbar) and pushes the mapped route, or shows the snackbar "Open this on the web portal for now." when there is none;
    - after any read change it invalidates `unreadCountProvider`;
    - load more, and the empty state "You're all caught up.".
- **Theme:** `enum AppThemeChoice { system, light, dark }` and `ThemePrefs` (key `staffhub.theme`). `final themeModeProvider = NotifierProvider<ThemeModeNotifier, ThemeMode>` persists the choice first, then updates its state.
- **`PersonaRepository.switchTo(DemoPersona persona)`** → `Result<({Session session, SessionTokens tokens}), Failure>` (`POST /api/v1/sandbox/persona` with `{persona: 'employee'|'admin'}`, authed Dio, X-Client-Type mobile).
- **`ProfileScreen`:**
  - the person's avatar, name, email, job title and role ("Owner", "Admin" or "Employee");
  - "Appearance": a radio group with System, Light and Dark;
  - in a demo, "Switch to employee view" or "Switch to admin view". It replaces the session and refetches every signed-in provider through `ref.invalidate` on the organisation, dashboard, feed and directory roots;
  - "Sign out";
  - "Sign out on all devices", with a confirm dialog "Sign out on all devices?" / "Sign out everywhere";
  - "Delete my account" (danger style). It opens `DeleteAccountDialog`:
    - body "Your name, email and contact details will be removed and you won't be able to sign in again. Your organisation keeps its records, shown as Deleted user.";
    - a password field;
    - "Delete my account", which sends `DELETE /api/v1/me {password}`.
    - 204 → `sessionEnded(SessionEndReason.deleted)` and the token store cleared;
    - 409 OWNER_MUST_TRANSFER or 400/401 PASSWORD_INCORRECT → the message in the dialog, which stays open.

- [ ] **Step 1: Write the failing tests.**
  - `notification_links_test.dart`: `/posts/abc` → `/news/abc`; `/directory/u1` → `/directory/u1`; `/leave/requests/r1` → `null`; `null` → `null`.
  - `notifications_repository_test.dart`: decodes `notifications.json` and `notifications-unread-count.json`.
  - `notifications_screen_test.dart`:
    - tapping an unread post notification sends `POST /api/v1/notifications/n1/read`, opens `/news/<id>` and refetches the unread count;
    - a leave notification shows "Open this on the web portal for now.";
    - "Mark all as read" sends `POST /api/v1/notifications/read-all`;
    - a failed mark-read restores the unread dot.
  - `profile_screen_test.dart`:
    - choosing Dark stores `dark` in `ThemePrefs` and the app's `ThemeMode` becomes dark;
    - "Sign out on all devices" asks first, then sends `POST /api/v1/auth/logout-all` and ends signed out;
    - delete with the wrong password shows "That password isn't right." and stays open;
    - 409 OWNER_MUST_TRANSFER shows "Transfer ownership to another admin before deleting your account.";
    - 204 leads to sign-in showing "Your account has been deleted.";
    - in a demo, "Switch to employee view" posts `{persona: 'employee'}` and stores the new refresh token.
- [ ] **Step 2:** Run `flutter test test/features/notifications test/features/profile`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the same tests. Expected: PASS.
- [ ] **Step 5:** Run the full gate. Commit: `feat(mobile): add notifications and your profile with account deletion`.

---

### Task 13: Contract decoding, browser walk-through, docs

**Files:**
- Create: `mobile/test/contract/fixtures_decode_test.dart`
- Modify:
  - `mobile/README.md` (replace the template text)
  - `README.md` (Mobile app section)
  - `docs/superpowers/specs/2026-12-05-multi-organisation-design.md` §11 row → "**Old 08 → 11 Mobile foundation** (done)" (keep the Old 09 → 12 part as is)
  - `docs/superpowers/plans/2026-12-02-staffhub-roadmap.md` (status line dated 2026-12-16 or the actual finish date)
  - `.claude/launch.json` (local only; it is git-ignored): add `api-mobile` (the api with env `CORS_ORIGINS=http://localhost:5173,http://localhost:5180` and `SANDBOX_IP_LIMIT_PER_HOUR=1000`) and `mobile-web` (`flutter run -d web-server --web-port 5180` in `mobile/`, port 5180)

**Interfaces:**
- Consumes: every model's `fromJson`.

- [ ] **Step 1: Write the test** `fixtures_decode_test.dart`, "every read fixture decodes into its Dart model". It is table-driven over:
  - `auth-me` → `PublicUser` under `user`;
  - `organization` → `Organization`;
  - `posts-feed` → `Paged<PostSummary>`;
  - `post-detail` → `PostDetail`;
  - `directory` → `Paged<DirectoryPerson>`;
  - `directory-profile` → `PersonProfile`;
  - `departments` → `List<Department>` (or its wrapper);
  - `notifications` → `Paged<AppNotification>`;
  - `notifications-unread-count` → `int` under `count`;
  - `dashboard` → `Dashboard`.

  Each reads `../api/test/fixtures/contracts/<name>.json` and must not throw. This test should pass at once, because each model was already decoded in its own task. It is the single place where a future API change shows up. Break one field name on purpose, watch it fail, then restore it.
- [ ] **Step 2:** Run `flutter test test/contract`. Expected: PASS, and FAIL with the deliberate break.
- [ ] **Step 3: Docs.**
  - `mobile/README.md`:
    - what the app covers;
    - how to run it against the local API, in PowerShell: `flutter run -d chrome --web-port 5180 --dart-define=API_URL=http://localhost:4000 --dart-define=PORTAL_URL=http://localhost:5173`, and an Android device with `API_URL=http://10.0.2.2:4000`;
    - the CORS origin to add;
    - the codegen commands;
    - the test commands.
  - Root `README.md`: a short "Mobile app" section that links to it.
  - Spec row and roadmap status.
- [ ] **Step 4: Walk-through.** Stop any preview servers first. Start `api-mobile`, `web` and `mobile-web` through `preview_start`, then at 390×844:
  - open the welcome screen;
  - Try a demo → land on Home with the demo banner;
  - open a pinned post;
  - search the directory and open a profile;
  - open notifications and tap one;
  - switch to the employee view;
  - choose Dark;
  - sign out → the login or welcome screen;
  - reload the tab while signed in → the session is restored.
  - Check the console for errors besides expected 401s, and confirm no request lacks `X-Client-Type: mobile`.
  - Repeat Home and News at 800 px wide to see the `NavigationRail`.
  - Screenshot Home light and dark.
  - Stop the servers and reset the viewport.
  - Record each defect found as a ruling plus a fix with its own RED→GREEN test.
- [ ] **Step 5:** Run the full gates:
  - mobile (codegen, format, analyze, test);
  - `npm test -w api`, `npm test -w web`, `(cd web && npx tsc --noEmit && npx eslint .)`, `npm run format:check`.

  Commit: `docs: document the mobile app and mark Plan 11 done`.

---

## Notes for the executor

- **Windows desktop and Android:** this machine has no Visual Studio (`flutter doctor`), so the Windows desktop target can't be built, and no Android device or emulator is attached. The roadmap's exit ("runs on Windows desktop and Chrome") is met on Chrome, through `flutter run -d chrome`/`web-server` and the walk-through. Ledger this as a ruling. The Android WebView bot check is covered by its unit tests and checked on a device in Plan 12.
- **The web build's refresh token:** in the browser build, `flutter_secure_storage` keeps the token in browser storage (encrypted with a key held in the same storage). That is the spec's "Bearer tokens as before" for the `/m/` build, and it is weaker than the portal's httpOnly cookie. Ledger this and carry it to Plan 13.
- **Out of scope here** (Plan 12, per the roadmap):
  - leave, helpdesk and approvals screens, and their tabs;
  - goldens;
  - the integration test;
  - the change-password screen;
  - bundling the Atkinson font.
- **Creating a workspace** opens the portal's sign-up page in the browser instead of a native form. Sign-up needs the bot check and email verification, and the verify link opens the portal anyway. Ledger this as a ruling (cost if wrong: a native sign-up form in Plan 12).
- **Serving the web build at `app.<domain>/m/`** (multi-organisation spec §10.2) is deployment work for Plan 13.
- **No placeholder tabs:** the shell has three tabs until Plan 12 adds Leave and Helpdesk.
