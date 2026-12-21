import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/config/app_config.dart';
import 'package:staffhub_mobile/features/demo/bot_check/bridge_message.dart';

void main() {
  const portal = 'http://localhost:5173';

  String? read(Object? data, {String origin = portal}) =>
      tokenFromBridgeMessage(data, messageOrigin: origin, portalOrigin: portal);

  test('a good message from the portal gives the token', () {
    expect(read({'type': 'staffhub-bot-check', 'token': 'tok'}), 'tok');
  });

  test('a message from another origin gives nothing', () {
    expect(
      read({
        'type': 'staffhub-bot-check',
        'token': 'tok',
      }, origin: 'https://evil.test'),
      isNull,
    );
  });

  test('a wrong type, an empty token or a non-map gives nothing', () {
    expect(read({'type': 'other', 'token': 'tok'}), isNull);
    expect(read({'type': 'staffhub-bot-check', 'token': ''}), isNull);
    expect(read({'type': 'staffhub-bot-check', 'token': 7}), isNull);
    expect(read('tok'), isNull);
    expect(read(null), isNull);
  });

  test('the page lives on the portal, with the app origin on the web', () {
    final config = AppConfig(
      apiUrl: Uri.parse('http://localhost:4000'),
      portalUrl: Uri.parse(portal),
    );
    expect(
      botCheckPageUrl(config).toString(),
      'http://localhost:5173/mobile/bot-check',
    );
    expect(
      botCheckPageUrl(config, appOrigin: 'http://localhost:5180').toString(),
      'http://localhost:5173/mobile/bot-check?origin=http%3A%2F%2Flocalhost%3A5180',
    );
  });

  test('the bot-check view may only visit the portal and Cloudflare', () {
    final portalUrl = Uri.parse(portal);
    bool allowed(String url) =>
        botCheckNavigationAllowed(Uri.parse(url), portalUrl);
    expect(allowed('http://localhost:5173/mobile/bot-check'), isTrue);
    expect(
      allowed('https://challenges.cloudflare.com/cdn-cgi/challenge'),
      isTrue,
    );
    expect(allowed('about:blank'), isTrue);
    expect(allowed('http://challenges.cloudflare.com/x'), isFalse);
    expect(allowed('https://evil.test/'), isFalse);
    expect(allowed('http://localhost:4000/'), isFalse);
  });

  test('a blob: or data: link is not allowed and does not throw', () {
    final portalUrl = Uri.parse(portal);
    for (final url in [
      'blob:http://localhost:5173/x',
      'data:text/html,hi',
      'intent://x#Intent;end',
    ]) {
      expect(botCheckNavigationAllowed(Uri.parse(url), portalUrl), isFalse);
    }
  });
}
