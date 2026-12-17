import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/platform/contact_uris.dart';

void main() {
  test('telUri keeps the plus and the digits', () {
    expect(telUri('+1 555 0142'), Uri.parse('tel:+15550142'));
    expect(telUri('(020) 7946-0958'), Uri.parse('tel:02079460958'));
  });

  test('telUri refuses something that is not a number', () {
    expect(telUri('ext'), isNull);
    expect(telUri('12'), isNull);
  });

  test('mailtoUri addresses the email', () {
    expect(
      mailtoUri('aiko.sandoval@staffhub.test'),
      Uri.parse('mailto:aiko.sandoval@staffhub.test'),
    );
  });
}
