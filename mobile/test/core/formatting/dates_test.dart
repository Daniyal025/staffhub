import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:staffhub_mobile/core/formatting/dates.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

import '../../support/pump_app.dart';

void main() {
  late AppLocalizations l10n;
  final now = DateTime(2026, 12, 16, 15);

  setUpAll(() async {
    await initializeDateFormatting('en');
    l10n = await english();
  });

  String format(DateTime at) => formatPostDate(at, now, l10n);

  test('under a minute ago is just now', () {
    expect(format(now.subtract(const Duration(seconds: 30))), 'Just now');
  });

  test('under an hour ago counts minutes', () {
    expect(format(now.subtract(const Duration(minutes: 12))), '12 min ago');
  });

  test('earlier today gives the time', () {
    expect(format(DateTime(2026, 12, 16, 9, 5)), 'Today at 9:05\u202FAM');
  });

  test('yesterday gives the time', () {
    expect(format(DateTime(2026, 12, 15, 18, 30)), 'Yesterday at 6:30\u202FPM');
  });

  test('anything older gives the date', () {
    expect(format(DateTime(2026, 12, 2, 10)), 'Dec 2, 2026');
  });
}
