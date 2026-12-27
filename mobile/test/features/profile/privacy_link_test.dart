import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/config/app_config.dart';
import 'package:staffhub_mobile/core/platform/launcher.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import '../../support/fake_adapter.dart';
import '../../support/fake_auth.dart';
import '../../support/fake_launcher.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';

void main() {
  final config = AppConfig(
    apiUrl: testConfig.apiUrl,
    portalUrl: Uri.parse('https://portal.example'),
  );
  final privacy = Uri.parse('https://portal.example/privacy');

  testWidgets('Welcome opens the privacy page on the portal', (tester) async {
    final launcher = FakeLauncher();
    await pumpStaffHub(
      tester,
      auth: const AuthSignedOut(),
      config: config,
      overrides: [launcherProvider.overrideWithValue(launcher)],
    );
    await tester.tap(find.text('Privacy'));
    expect(launcher.opened, [privacy]);
  });

  testWidgets('Profile opens the privacy page on the portal', (tester) async {
    final launcher = FakeLauncher();
    final adapter = FakeAdapter();
    replySignedInBasics(adapter);
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(samSession),
      adapter: adapter,
      config: config,
      overrides: [launcherProvider.overrideWithValue(launcher)],
    );
    routerOf(tester).go(Routes.profile);
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.text('Privacy'), 200);
    await tester.ensureVisible(find.text('Privacy'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Privacy'));
    expect(launcher.opened, [privacy]);
  });
}
