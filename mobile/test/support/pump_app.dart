import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/state/no_retry.dart';
import 'package:staffhub_mobile/core/theme/app_theme.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// Pumps [child] inside a ProviderScope and a themed, localised MaterialApp.
Future<void> pumpApp(
  WidgetTester tester,
  Widget child, {
  List<Override> overrides = const [],
}) async {
  await tester.pumpWidget(
    ProviderScope(
      retry: noRetry,
      overrides: overrides,
      child: MaterialApp(
        theme: buildTheme(StaffHubTokens.light, Brightness.light),
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        supportedLocales: AppLocalizations.supportedLocales,
        home: child,
      ),
    ),
  );
}

/// The English strings, for assertions.
Future<AppLocalizations> english() =>
    AppLocalizations.delegate.load(const Locale('en'));
