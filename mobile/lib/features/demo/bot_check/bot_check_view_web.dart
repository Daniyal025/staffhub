import 'dart:js_interop';

import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/features/demo/bot_check/bridge_message.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';
import 'package:web/web.dart' as web;

/// The origin the app is served from.
String? get appOrigin => web.window.location.origin;

Widget buildBotCheckView({
  required Uri pageUrl,
  required ValueChanged<String> onToken,
  required VoidCallback onFailed,
}) => _BotCheckFrame(pageUrl: pageUrl, onToken: onToken);

class _BotCheckFrame extends StatefulWidget {
  const new({required this.pageUrl, required this.onToken});

  final Uri pageUrl;
  final ValueChanged<String> onToken;

  @override
  State<_BotCheckFrame> createState() => _BotCheckFrameState();
}

class _BotCheckFrameState extends State<_BotCheckFrame> {
  late final JSFunction _listener = _onMessage.toJS;

  @override
  void initState() {
    super.initState();
    web.window.addEventListener('message', _listener);
  }

  @override
  void dispose() {
    web.window.removeEventListener('message', _listener);
    super.dispose();
  }

  void _onMessage(web.MessageEvent event) {
    final token = tokenFromBridgeMessage(
      event.data.dartify(),
      messageOrigin: event.origin,
      portalOrigin: widget.pageUrl.origin,
    );
    if (token != null) widget.onToken(token);
  }

  @override
  Widget build(BuildContext context) {
    final title = AppLocalizations.of(context).botCheckFrameTitle;
    return HtmlElementView.fromTagName(
      tagName: 'iframe',
      onElementCreated: (element) {
        (element as web.HTMLIFrameElement)
          ..src = widget.pageUrl.toString()
          ..title = title
          ..style.border = 'none'
          ..style.width = '100%'
          ..style.height = '100%';
      },
    );
  }
}
