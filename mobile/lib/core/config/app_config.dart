import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Where the app finds the API and the web portal, set at build time with
/// `--dart-define=API_URL=…` and `--dart-define=PORTAL_URL=…`.
class AppConfig {
  const new({
    required this.apiUrl,
    required this.portalUrl,
    this.demoOnly = false,
  });

  factory fromEnvironment() => AppConfig(
    apiUrl: Uri.parse(
      const String.fromEnvironment(
        'API_URL',
        defaultValue: 'http://localhost:4000',
      ),
    ),
    portalUrl: Uri.parse(
      const String.fromEnvironment(
        'PORTAL_URL',
        defaultValue: 'http://localhost:5173',
      ),
    ),
    // Redundant only in a build that does not set it.
    // ignore: avoid_redundant_argument_values
    demoOnly: const bool.fromEnvironment('DEMO_ONLY'),
  );

  final Uri apiUrl;
  final Uri portalUrl;

  /// Whether this build opens demo workspaces only, as the one shown on the
  /// portal does (`--dart-define=DEMO_ONLY=true`). It takes no passwords.
  final bool demoOnly;
}

/// Overridden once in `main()`.
final appConfigProvider = Provider<AppConfig>(
  (ref) => throw UnimplementedError('appConfigProvider is set in main()'),
);
