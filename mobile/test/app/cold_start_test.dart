import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/app/app.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/session_hooks.dart';
import 'package:staffhub_mobile/core/config/app_config.dart';
import 'package:staffhub_mobile/core/state/no_retry.dart';
import 'package:staffhub_mobile/core/storage/theme_prefs.dart';
import 'package:staffhub_mobile/core/storage/token_store.dart';
import 'package:staffhub_mobile/core/storage/workspace_prefs.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import '../support/fake_adapter.dart';
import '../support/fakes.dart';
import '../support/signed_in_api.dart';
import '../support/test_app.dart';

/// The app as it starts for real: the real auth controller restores the
/// session from the token store.
Future<void> coldStart(
  WidgetTester tester, {
  required MemoryTokenStore tokens,
  required FakeAdapter adapter,
}) async {
  await tester.pumpWidget(
    ProviderScope(
      retry: noRetry,
      overrides: [
        appConfigProvider.overrideWithValue(testConfig),
        workspacePrefsProvider.overrideWithValue(MemoryWorkspacePrefs(acme)),
        demoSessionStoreProvider.overrideWithValue(MemoryDemoSessionStore()),
        tokenStoreProvider.overrideWithValue(tokens),
        themePrefsProvider.overrideWithValue(MemoryThemePrefs()),
        bareDioProvider.overrideWithValue(fakeDio(adapter)),
        apiDioProvider.overrideWithValue(fakeDio(adapter)),
        sessionHooksProvider.overrideWith(AuthSessionHooks.new),
      ],
      child: const StaffHubApp(),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('with no stored session the app opens on sign-in', (
    tester,
  ) async {
    await coldStart(tester, tokens: MemoryTokenStore(), adapter: FakeAdapter());
    expect(tester.takeException(), isNull);
    expect(locationOf(tester), Routes.login);
  });

  testWidgets('a stored session is restored to Home', (tester) async {
    final adapter = FakeAdapter();
    replySignedInBasics(adapter);
    adapter.reply('POST /api/v1/auth/refresh', 200, sessionBody());
    await coldStart(
      tester,
      tokens: MemoryTokenStore('refresh-1'),
      adapter: adapter,
    );
    expect(tester.takeException(), isNull);
    expect(locationOf(tester), Routes.home);
  });
}
