import 'package:intl/intl.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

const int _kilobyte = 1024;
const int _megabyte = _kilobyte * 1024;

/// A file's size such as "2.4 MB", "830 KB" or "512 B".
String formatFileSize(int bytes, AppLocalizations l10n) {
  final locale = l10n.localeName;
  if (bytes >= _megabyte) {
    return l10n.fileSizeMb(
      NumberFormat('#,##0.#', locale).format(bytes / _megabyte),
    );
  }
  if (bytes >= _kilobyte) {
    return l10n.fileSizeKb(
      NumberFormat('#,##0', locale).format(bytes / _kilobyte),
    );
  }
  return l10n.fileSizeBytes('$bytes');
}
