# StaffHub mobile app

The Flutter app for StaffHub's employees. It talks to the same API as the web portal, with bearer tokens (`X-Client-Type: mobile`), and is built for Android, iOS and the browser.

What it covers so far:

- **Getting in:** enter your workspace by name (or find it by email), sign in, reset a forgotten password, or try a private 24-hour demo behind the Cloudflare bot check. The app remembers your workspace and keeps you signed in; it tells you why when a session ends (signed out elsewhere, workspace closed, account disabled or deleted).
- **Home:** a greeting, your leave balances and open tickets, announcements waiting for you, pinned posts and upcoming holidays.
- **News:** the feed with an All / Announcements / News filter, search, pull to refresh and endless scrolling; a post with its formatted body, and **Acknowledge** on announcements that ask for it.
- **Directory:** search people, filter by department, open a profile with tap-to-email and tap-to-call, their manager and their direct reports.
- **Notifications:** all or unread only, mark one or all as read, and open the post or person a notification points to.
- **Your profile:** light, dark or system appearance, sign out here or on every device, delete your account, and in a demo switch between the owner's and an employee's view.

Leave, the helpdesk, approvals and changing your password come next (Plan 12). Until then a notification about them asks you to open the web portal.

Below 600 px wide the app uses a bottom navigation bar; from 600 px it uses a navigation rail.

## Run it against the local API

Start the API and the web portal first (see the [root README](../README.md)). The API must accept the app's origin when it runs in a browser: `CORS_ORIGINS` in `api/.env` needs `http://localhost:5180` as well as the portal's `http://localhost:5173` (`api/.env.example` has both). The demo button opens the portal's bot-check page, so the portal must be running too.

In the browser, from `mobile/`:

```powershell
flutter run -d chrome --web-port 5180 --dart-define=API_URL=http://localhost:4000 --dart-define=PORTAL_URL=http://localhost:5173
```

On an Android emulator, the host machine is `10.0.2.2`:

```powershell
flutter run --dart-define=API_URL=http://10.0.2.2:4000 --dart-define=PORTAL_URL=http://10.0.2.2:5173
```

Without the defines the app uses `http://localhost:4000` and `http://localhost:5173`.

In the browser build the refresh token is kept in browser storage, which is weaker than the portal's httpOnly cookie. The phone builds keep it in the platform's secure storage.

## Generated code

There is no `build_runner` step: models are plain Dart classes with hand-written `fromJson`. The only generated code is the localisation, from `lib/l10n/app_en.arb`:

```powershell
flutter gen-l10n
```

## Checks

```powershell
flutter gen-l10n
dart format --output=none --set-exit-if-changed lib test
flutter analyze --fatal-infos
flutter test
```

The widget tests run against a fake HTTP adapter, and `test/contract/fixtures_decode_test.dart` decodes every API answer the app reads from the API's contract fixtures in `api/test/fixtures/contracts/`. When an API change breaks the app's models, that test fails. Regenerate the fixtures with `npm run contracts:export -w api` from the repository root.
