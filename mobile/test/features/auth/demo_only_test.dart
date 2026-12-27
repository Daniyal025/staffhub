import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/config/app_config.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import '../../support/test_app.dart';

final _demoOnly = AppConfig(
  apiUrl: testConfig.apiUrl,
  portalUrl: testConfig.portalUrl,
  demoOnly: true,
);

void main() {
  testWidgets('demo-only welcome offers the demo and nothing else', (
    tester,
  ) async {
    // Even after a demo workspace was remembered on this device.
    await pumpStaffHub(
      tester,
      auth: const AuthSignedOut(),
      remembered: acme,
      config: _demoOnly,
    );
    expect(locationOf(tester), Routes.welcome);
    expect(find.text('Try a demo'), findsOneWidget);
    expect(find.text('Enter your workspace'), findsNothing);
    expect(find.text('Create a workspace'), findsNothing);
  });

  testWidgets('demo-only sends /workspace and /login back to welcome', (
    tester,
  ) async {
    await pumpStaffHub(
      tester,
      auth: const AuthSignedOut(),
      remembered: acme,
      config: _demoOnly,
    );
    for (final path in [Routes.workspace, Routes.login]) {
      routerOf(tester).go(Routes.demo);
      await tester.pump();
      routerOf(tester).go(path);
      await tester.pumpAndSettle();
      expect(locationOf(tester), Routes.welcome, reason: path);
    }
  });

  testWidgets('the normal build still offers all three', (tester) async {
    await pumpStaffHub(tester, auth: const AuthSignedOut());
    expect(find.text('Try a demo'), findsOneWidget);
    expect(find.text('Enter your workspace'), findsOneWidget);
    expect(find.text('Create a workspace'), findsOneWidget);
  });
}
