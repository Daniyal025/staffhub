/// A calendar day as the API writes it, `yyyy-MM-dd`, from [day]'s own
/// year, month and day: never through UTC, so the picked day is the day
/// sent.
String calendarDate(DateTime day) =>
    '${day.year.toString().padLeft(4, '0')}-'
    '${day.month.toString().padLeft(2, '0')}-'
    '${day.day.toString().padLeft(2, '0')}';

final _calendarDate = RegExp(r'^(\d{4})-(\d{2})-(\d{2})$');

/// The local midnight of a `yyyy-MM-dd` calendar day.
DateTime parseCalendarDate(String value) {
  final match = _calendarDate.firstMatch(value);
  if (match == null) throw FormatException('Not a calendar date', value);
  return DateTime(
    int.parse(match[1]!),
    int.parse(match[2]!),
    int.parse(match[3]!),
  );
}
