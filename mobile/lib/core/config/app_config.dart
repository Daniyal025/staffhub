import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Where the app finds the API and the web portal, set at build time with
/// `--dart-define=API_URL=…` and `--dart-define=PORTAL_URL=…`.
class AppConfig {
  const new({required this.apiUrl, required this.portalUrl});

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
  );

  final Uri apiUrl;
  final Uri portalUrl;
}

/// Overridden once in `main()`.
final appConfigProvider = Provider<AppConfig>(
  (ref) => throw UnimplementedError('appConfigProvider is set in main()'),
);
