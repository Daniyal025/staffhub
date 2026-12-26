# StaffHub mobile app

The Flutter app for StaffHub's employees. It talks to the same API as the web portal, with bearer tokens (`X-Client-Type: mobile`), and is built for Android, iOS and the browser.

What it covers:

- **Getting in:** enter your workspace by name (or find it by email), sign in, reset a forgotten password, or try a private 24-hour demo behind the Cloudflare bot check. The app remembers your workspace and keeps you signed in; it tells you why when a session ends (signed out elsewhere, workspace closed, account disabled or deleted).
- **Home:** a greeting, "Needs you" when leave requests wait for your decision, announcements waiting for you, pinned posts, your leave balances and open tickets (each opens its tab), and upcoming holidays.
- **News:** the feed with an All / Announcements / News filter, search, pull to refresh and endless scrolling; a post with its formatted body, and **Acknowledge** on announcements that ask for it. Admins post a quick announcement (title, summary, Markdown message, who sees it, pin, ask to acknowledge); anything more is the web editor's.
- **Leave:** your balances and requests with a status filter; request leave with a live working-day count and an optional half day; open a request and cancel it while it is pending or approved and still to come. Approvers (line managers, admins and the owner) approve or reject from **Approvals** or from the request, with an optional note.
- **Directory:** search people, filter by department, open a profile with tap-to-email and tap-to-call, their manager and their direct reports.
- **Helpdesk:** your tickets with a status filter; raise one with a category, priority and an optional file (PDF, Word, Excel, PowerPoint, PNG, JPEG or WebP, up to 20 MB); a ticket's comments, attachments and timeline, adding a comment or a file, reopening, closing, and rating it once it is resolved. Admins and the owner also work the **Queue** (search, status, priority, unassigned and overdue filters), change a ticket's status, priority and assignee, and write internal notes.
- **Notifications:** all or unread only, mark one or all as read, and open the post, person, leave request, approvals or ticket a notification points to.
- **Your profile:** light, dark or system appearance, sign out here or on every device, delete your account, and in a demo switch between the owner's and an employee's view.

Changing your password, the team calendar, documents and the rest of the admin panel stay on the web portal; a notification about them asks you to open it there.

Below 600 px wide the app uses a bottom navigation bar; from 600 px it uses a navigation rail.

## Run it against the local API

Start the API and the web portal first (see the [root README](../README.md)). The API must accept the app's origin when it runs in a browser: `CORS_ORIGINS` in `api/.env` needs `http://localhost:5180` as well as the portal's `http://localhost:5173` (`api/.env.example` has both). The demo button opens the portal's bot-check page, so the portal must be running too.

In the browser, from `mobile/`:

```powershell
flutter run -d chrome --web-port 5180 --dart-define=API_URL=http://localhost:4000 --dart-define=PORTAL_URL=http://localhost:5173
```

On an Android emulator, the host machine is `10.0.2.2`. Start the portal so the emulator can reach it (from the repository root), then run the app (from `mobile/`):

```powershell
npm run dev -w web -- --host
```

```powershell
flutter run --dart-define=API_URL=http://10.0.2.2:4000 --dart-define=PORTAL_URL=http://10.0.2.2:5173
```

Debug builds may use plain HTTP to `10.0.2.2` and `localhost` only (`android/app/src/debug/res/xml/network_security_config.xml`); release builds are unchanged.

Without the defines the app uses `http://localhost:4000` and `http://localhost:5173`.

In the browser build the refresh token is kept in browser storage, which is weaker than the portal's httpOnly cookie. The phone builds keep it in the platform's secure storage.

## Release builds

`config/release.json` holds the public name, the application id and the addresses. `pubspec.yaml` holds the version and the build number.

```powershell
flutter build appbundle --release --dart-define-from-file=config/release.json --obfuscate --split-debug-info=build/symbols/1.0.0+1
```

- Release builds need **Java 21**: Android's lint fails on 17. Point Flutter at one with `flutter config --jdk-dir <folder>`.
- Without `android/key.properties` a release build is **unsigned**, so `flutter run --release` can't install it. Use `--profile` to try speed on a phone.
- The **Android release** workflow builds signed releases from version tags (`v1.0.0`) and publishes them on GitHub. The steps are in the [runbook](../docs/deploy/runbook.md), and the store's forms in `docs/play/`.
- The app on Google Play and the APK on GitHub are signed with different keys, so neither can update the other. Remove one before installing the other.
- `dart run tool/check_release.dart --dry-run` lists what still stops a release. `tool/check_permissions.dart` compares the build's permissions with `android/expected-permissions.txt`.
- The icon is drawn from `tool/icon/icon.svg` by `node mobile/tool/icon/render.mjs` (from the repository root).

## Generated code

There is no `build_runner` step: models are plain Dart classes with hand-written `fromJson`. The only generated code is the localisation, from `lib/l10n/app_en.arb`:

```powershell
flutter gen-l10n
```

## Checks

```powershell
flutter gen-l10n
dart format --output=none --set-exit-if-changed lib test integration_test tool
flutter analyze --fatal-infos
flutter test
```

`test/acceptance/request_leave_test.dart` walks the whole app: enter the workspace, sign in, request leave and see it pending. The same story runs on a device or emulator:

```powershell
flutter test integration_test/request_leave_test.dart -d emulator-5554
```

`test/goldens/` pins the key screens (Leave, Request leave, Approvals, a ticket and the admin queue) in light and dark at 390 × 844. A golden may differ by 0.5 % of its pixels, which absorbs anti-aliasing differences between Windows and CI's Linux. After a deliberate change to one of those screens, look at the new images, then rewrite them:

```powershell
flutter test --update-goldens test/goldens
```

The widget tests run against a fake HTTP adapter, and `test/contract/fixtures_decode_test.dart` decodes every API answer the app reads from the API's contract fixtures in `api/test/fixtures/contracts/`. When an API change breaks the app's models, that test fails. Regenerate the fixtures with `npm run contracts:export -w api` from the repository root.
