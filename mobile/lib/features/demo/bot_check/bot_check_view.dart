import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/features/demo/bot_check/bot_check_view_io.dart'
    if (dart.library.js_interop) 'package:staffhub_mobile/features/demo/bot_check/bot_check_view_web.dart'
    as platform;

/// Builds the view that shows the portal's bot-check page and reports the
/// token it hands back, or that the page could not load.
typedef BotCheckViewBuilder = Widget Function({
  required Uri pageUrl,
  required ValueChanged<String> onToken,
  required VoidCallback onFailed,
});

/// A WebView on Android and iOS, an iframe on the web.
final botCheckViewBuilderProvider = Provider<BotCheckViewBuilder>(
  (ref) => platform.buildBotCheckView,
);

/// The app's own origin when it runs in a browser, else null.
String? get appOrigin => platform.appOrigin;
