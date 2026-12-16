import 'package:intl/intl.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

bool _sameDay(DateTime a, DateTime b) =>
    a.year == b.year && a.month == b.month && a.day == b.day;

/// When a post was published, relative to [now] while recent.
String formatPostDate(DateTime at, DateTime now, AppLocalizations l10n) {
  final local = at.toLocal();
  final today = now.toLocal();
  final ago = today.difference(local);
  final locale = l10n.localeName;
  if (ago < const Duration(minutes: 1)) return l10n.dateJustNow;
  if (ago < const Duration(hours: 1)) return l10n.dateMinutesAgo(ago.inMinutes);
  final time = DateFormat.jm(locale).format(local);
  if (_sameDay(local, today)) return l10n.dateTodayAt(time);
  final yesterday = DateTime(today.year, today.month, today.day - 1);
  if (_sameDay(local, yesterday)) return l10n.dateYesterdayAt(time);
  return formatDate(local, locale);
}

/// A calendar date such as "Dec 16, 2026".
String formatDate(DateTime at, String locale) =>
    DateFormat.yMMMd(locale).format(at.toLocal());
