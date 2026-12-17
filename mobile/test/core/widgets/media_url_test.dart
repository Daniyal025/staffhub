import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/widgets/media_url.dart';

void main() {
  final api = Uri.parse('http://localhost:4000');

  test('paths resolve against the API, absolute URLs stay, others go', () {
    expect(
      resolveMediaUrl('/files/a.png', api),
      Uri.parse('http://localhost:4000/files/a.png'),
    );
    expect(
      resolveMediaUrl('https://cdn.x/a.png', api),
      Uri.parse('https://cdn.x/a.png'),
    );
    expect(resolveMediaUrl('javascript:alert(1)', api), isNull);
    expect(resolveMediaUrl(null, api), isNull);
  });
}
