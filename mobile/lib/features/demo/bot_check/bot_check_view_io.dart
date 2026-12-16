import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/features/demo/bot_check/bridge_message.dart';
import 'package:webview_flutter/webview_flutter.dart';

/// Not running in a browser.
String? get appOrigin => null;

Widget buildBotCheckView({
  required Uri pageUrl,
  required ValueChanged<String> onToken,
  required VoidCallback onFailed,
}) => _BotCheckWebView(pageUrl: pageUrl, onToken: onToken, onFailed: onFailed);

class _BotCheckWebView extends StatefulWidget {
  const new({
    required this.pageUrl,
    required this.onToken,
    required this.onFailed,
  });

  final Uri pageUrl;
  final ValueChanged<String> onToken;
  final VoidCallback onFailed;

  @override
  State<_BotCheckWebView> createState() => _BotCheckWebViewState();
}

class _BotCheckWebViewState extends State<_BotCheckWebView> {
  late final WebViewController _controller = WebViewController()
    ..setJavaScriptMode(JavaScriptMode.unrestricted)
    ..addJavaScriptChannel(
      'StaffHubBotCheck',
      onMessageReceived: (message) {
        if (message.message.isNotEmpty) widget.onToken(message.message);
      },
    )
    ..setNavigationDelegate(
      NavigationDelegate(
        onNavigationRequest: (request) =>
            botCheckNavigationAllowed(Uri.parse(request.url), widget.pageUrl)
            ? NavigationDecision.navigate
            : NavigationDecision.prevent,
        onWebResourceError: (error) {
          if (error.isForMainFrame ?? true) widget.onFailed();
        },
      ),
    )
    ..loadRequest(widget.pageUrl);

  @override
  Widget build(BuildContext context) => WebViewWidget(controller: _controller);
}
