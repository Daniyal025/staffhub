import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/app/app.dart';
import 'package:staffhub_mobile/core/config/app_config.dart';
import 'package:staffhub_mobile/core/storage/workspace_prefs.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import 'fake_auth.dart';
import 'fakes.dart';

final testConfig = AppConfig(
  apiUrl: Uri.parse('http://localhost:4000'),
  portalUrl: Uri.parse('http://localhost:5173'),
);

/// Pumps the whole app with a fake session state.
Future<FakeAuthController> pumpStaffHub(
  WidgetTester tester, {
  required AuthState auth,
  RememberedWorkspace? remembered,
  List<Override> overrides = const [],
}) async {
  final controller = FakeAuthController(auth);
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        appConfigProvider.overrideWithValue(testConfig),
        authControllerProvider.overrideWith(() => controller),
        workspacePrefsProvider.overrideWithValue(
          MemoryWorkspacePrefs(remembered),
        ),
        demoSessionStoreProvider.overrideWithValue(MemoryDemoSessionStore()),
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
