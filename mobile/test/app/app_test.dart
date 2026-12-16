import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import '../support/test_app.dart';

void main() {
  Future<StaffHubTokens?> tokensUnder(
    WidgetTester tester,
    Brightness brightness,
  ) async {
    tester.platformDispatcher.platformBrightnessTestValue = brightness;
    addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
    await pumpStaffHub(tester, auth: const AuthSignedOut());
    final context = tester.element(find.byType(Scaffold).first);
    return Theme.of(context).extension<StaffHubTokens>();
  }

  testWidgets(
    'the app uses the light tokens by default and the dark tokens in dark '
    'mode',
    (tester) async {
      expect(await tokensUnder(tester, Brightness.light), StaffHubTokens.light);
      expect(await tokensUnder(tester, Brightness.dark), StaffHubTokens.dark);
    },
  );
}
