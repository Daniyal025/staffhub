import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/app.dart';
import 'package:staffhub_mobile/core/config/app_config.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';

void main() {
  Future<StaffHubTokens?> tokensUnder(
    WidgetTester tester,
    Brightness brightness,
  ) async {
    tester.platformDispatcher.platformBrightnessTestValue = brightness;
    addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          appConfigProvider.overrideWithValue(
            AppConfig(
              apiUrl: Uri.parse('http://localhost:4000'),
              portalUrl: Uri.parse('http://localhost:5173'),
            ),
          ),
        ],
        child: const StaffHubApp(),
      ),
    );
    await tester.pumpAndSettle();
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
