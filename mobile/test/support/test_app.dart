import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart' show Navigator;
import 'package:staffhub_mobile/app/app.dart';
import 'package:staffhub_mobile/app/router.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/session_hooks.dart';
import 'package:staffhub_mobile/core/config/app_config.dart';
import 'package:staffhub_mobile/core/state/no_retry.dart';
import 'package:staffhub_mobile/core/storage/theme_prefs.dart';
import 'package:staffhub_mobile/core/storage/token_store.dart';
import 'package:staffhub_mobile/core/storage/workspace_prefs.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import 'fake_adapter.dart';
import 'fake_auth.dart';
import 'fakes.dart';

final testConfig = AppConfig(
  apiUrl: Uri.parse('http://localhost:4000'),
  portalUrl: Uri.parse('http://localhost:5173'),
);

const acme = RememberedWorkspace(slug: 'acme', name: 'Acme Health');

/// Pumps the whole app with a fake session state. HTTP goes to [adapter].
Future<FakeAuthController> pumpStaffHub(
  WidgetTester tester, {
  required AuthState auth,
  RememberedWorkspace? remembered,
  MemoryWorkspacePrefs? workspaces,
  FakeAdapter? adapter,
  MemoryTokenStore? tokens,
  MemoryThemePrefs? theme,
  AppConfig? config,
  List<Override> overrides = const [],
}) async {
  final controller = FakeAuthController(auth);
  final http = adapter ?? FakeAdapter();
  await tester.pumpWidget(
    ProviderScope(
      retry: noRetry,
      overrides: [
        appConfigProvider.overrideWithValue(config ?? testConfig),
        authControllerProvider.overrideWith(() => controller),
        workspacePrefsProvider.overrideWithValue(
          workspaces ?? MemoryWorkspacePrefs(remembered),
        ),
        demoSessionStoreProvider.overrideWithValue(MemoryDemoSessionStore()),
        tokenStoreProvider.overrideWithValue(tokens ?? MemoryTokenStore()),
        themePrefsProvider.overrideWithValue(theme ?? MemoryThemePrefs()),
        bareDioProvider.overrideWithValue(fakeDio(http)),
        apiDioProvider.overrideWithValue(fakeDio(http)),
        sessionHooksProvider.overrideWith(AuthSessionHooks.new),
        ...overrides,
      ],
      child: const StaffHubApp(),
    ),
  );
  // The start screen spins forever, so only settle once it is gone.
  await tester.pump();
  await tester.pump();
  if (auth is! AuthRestoring && auth is! AuthUnreachable) {
    await tester.pumpAndSettle();
  }
  return controller;
}

/// The app's router, for navigating and reading the location.
GoRouter routerOf(WidgetTester tester) =>
    ProviderScope.containerOf(tester.element(find.byType(Navigator).first))
        .read(routerProvider);

/// The path the router is on.
String locationOf(WidgetTester tester) => routerOf(tester).state.uri.path;
