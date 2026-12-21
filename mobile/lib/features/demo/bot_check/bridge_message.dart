import 'package:staffhub_mobile/core/config/app_config.dart';

/// The `type` the portal's bot-check page puts on its message.
const bridgeMessageType = 'staffhub-bot-check';

/// The portal page that runs the bot check and hands the token back. On the
/// web the page needs the app's origin to post its message to.
Uri botCheckPageUrl(AppConfig config, {String? appOrigin}) =>
    config.portalUrl.replace(
      path: '/mobile/bot-check',
      queryParameters: appOrigin == null ? null : {'origin': appOrigin},
    );

/// The token in a message from the portal's bot-check page, or null for any
/// message that did not come from the portal or does not carry one.
String? tokenFromBridgeMessage(
  Object? data, {
  required String messageOrigin,
  required String portalOrigin,
}) {
  if (messageOrigin != portalOrigin || data is! Map) return null;
  final token = data['token'];
  if (data['type'] != bridgeMessageType || token is! String) return null;
  return token.isEmpty ? null : token;
}

/// Whether the bot-check view may load [url]: the portal, Cloudflare's
/// challenge frames and blank frames only.
bool botCheckNavigationAllowed(Uri url, Uri portalUrl) {
  if (url.toString() == 'about:blank' || url.isScheme('about')) return true;
  if (url.isScheme('https') && url.host == 'challenges.cloudflare.com') {
    return true;
  }
  return (url.isScheme('http') || url.isScheme('https')) &&
      url.origin == portalUrl.origin;
}
