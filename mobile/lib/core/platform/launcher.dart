import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

/// Opens a link outside the app: the browser, the mail or phone app.
abstract interface class Launcher {
  /// Whether something opened [uri].
  Future<bool> open(Uri uri);
}

class UrlLauncher implements Launcher {
  const new();

  @override
  Future<bool> open(Uri uri) =>
      launchUrl(uri, mode: LaunchMode.externalApplication);
}

final launcherProvider = Provider<Launcher>((ref) => const UrlLauncher());
