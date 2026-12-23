import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/formatting/calendar_date.dart';

void main() {
  test('calendarDate keeps the picked day late in the evening', () {
    expect(calendarDate(DateTime(2027, 3, 3, 23, 30)), '2027-03-03');
  });

  test('a UTC instant just after midnight is read in local time', () {
    final local = DateTime.utc(2027, 3, 3, 0, 30).toLocal();
    final expected =
        '${local.year}-${local.month.toString().padLeft(2, '0')}-'
        '${local.day.toString().padLeft(2, '0')}';
    expect(calendarDate(local), expected);
  });

  test('parseCalendarDate gives a local midnight', () {
    expect(parseCalendarDate('2027-03-03'), DateTime(2027, 3, 3));
  });

  test('a malformed date is refused', () {
    expect(() => parseCalendarDate('3 March'), throwsFormatException);
  });
}
