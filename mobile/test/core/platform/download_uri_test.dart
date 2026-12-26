import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/platform/download_uri.dart';

void main() {
  test('a /files/ link takes the API host the app talks to', () {
    expect(
      attachmentUri(
        Uri.parse('http://localhost:4000/files/a?sig=x'),
        Uri.parse('http://10.0.2.2:4000'),
      ),
      Uri.parse('http://10.0.2.2:4000/files/a?sig=x'),
    );
  });

  test('a storage provider link is kept as it is', () {
    final signed = Uri.parse('https://bucket.example/obj?X-Amz=abc');
    expect(attachmentUri(signed, Uri.parse('http://10.0.2.2:4000')), signed);
  });
}
