import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/config/product.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

import '../../support/test_app.dart';

/// Run once more with `--dart-define=PRODUCT_NAME=Rosterly` to see the build
/// setting reach every one of these places.
void main() {
  testWidgets('the welcome title, the app title and the network error use the '
      'product name', (tester) async {
    await pumpStaffHub(tester, auth: const AuthSignedOut());

    expect(find.text(productName), findsOneWidget);
    expect(
      tester.widget<MaterialApp>(find.byType(MaterialApp)).title,
      productName,
    );
    final l10n = AppLocalizations.of(tester.element(find.text(productName)));
    expect(
      l10n.errorNetwork('Rosterly'),
      "Can't reach Rosterly. Check your connection and try again.",
    );
    expect(
      failureMessage(const NetworkFailure(), l10n),
      l10n.errorNetwork(productName),
    );
  });

  test('no string or source file hard-codes the product name', () {
    final arb = File('lib/l10n/app_en.arb').readAsStringSync();
    expect(arb, isNot(contains('StaffHub')));

    final offenders = Directory('lib')
        .listSync(recursive: true)
        .whereType<File>()
        .where((file) => file.path.endsWith('.dart'))
        .where((file) => !file.path.endsWith('product.dart'))
        .where(
          (file) => file.readAsLinesSync().any(
            (line) =>
                !line.trimLeft().startsWith('///') &&
                RegExp("['\"][^'\"]*StaffHub(?!BotCheck)").hasMatch(line),
          ),
        )
        .map((file) => file.path);
    expect(offenders, isEmpty);
  });
}
