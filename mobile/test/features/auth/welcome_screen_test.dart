import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/config/app_config.dart';
import 'package:staffhub_mobile/core/platform/launcher.dart';
import 'package:staffhub_mobile/features/auth/ui/welcome_screen.dart';

import '../../support/fake_launcher.dart';
import '../../support/pump_app.dart';
import '../../support/test_app.dart';

void main() {
  testWidgets('offers the three ways in, in order, then the privacy page', (
    tester,
  ) async {
    await pumpApp(
      tester,
      const WelcomeScreen(),
      overrides: [appConfigProvider.overrideWithValue(testConfig)],
    );
    final labels = tester
        .widgetList<ButtonStyleButton>(find.bySubtype<ButtonStyleButton>())
        .map((b) => (b.child! as Text).data)
        .toList();
    expect(labels, [
      'Enter your workspace',
      'Create a workspace',
      'Try a demo',
      'Privacy',
    ]);
    expect(
      find.text("Your organisation's news, people and requests in one place."),
      findsOneWidget,
    );
  });

  testWidgets('Create a workspace opens the web sign-up page', (tester) async {
    final launcher = FakeLauncher();
    await pumpApp(
      tester,
      const WelcomeScreen(),
      overrides: [
        appConfigProvider.overrideWithValue(testConfig),
        launcherProvider.overrideWithValue(launcher),
      ],
    );
    await tester.tap(find.text('Create a workspace'));
    await tester.pump();
    expect(launcher.opened, [Uri.parse('http://localhost:5173/signup')]);
  });
}
