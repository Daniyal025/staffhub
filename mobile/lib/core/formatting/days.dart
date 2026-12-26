import 'package:intl/intl.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// A number of days, with at most one decimal (half days).
String formatDays(num days, String locale) =>
    NumberFormat('#,##0.#', locale).format(days);

/// A run of calendar days: "Jan 7, 2027", "Oct 14 – 16, 2026" or
/// "Dec 30, 2026 – Jan 2, 2027".
String formatDayRange(DateTime start, DateTime end, AppLocalizations l10n) {
  final locale = l10n.localeName;
  final full = DateFormat.yMMMd(locale);
  if (start.year == end.year && start.month == end.month) {
    if (start.day == end.day) return full.format(start);
    return '${DateFormat.MMMd(locale).format(start)} – '
        '${DateFormat.d(locale).format(end)}, ${end.year}';
  }
  if (start.year == end.year) {
    return '${DateFormat.MMMd(locale).format(start)} – ${full.format(end)}';
  }
  return '${full.format(start)} – ${full.format(end)}';
}
