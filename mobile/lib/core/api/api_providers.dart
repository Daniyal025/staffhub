import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/auth_interceptor.dart';
import 'package:staffhub_mobile/core/api/session_hooks.dart';
import 'package:staffhub_mobile/core/config/app_config.dart';

/// The header that makes the API answer like it does for the app.
const clientTypeHeader = {'X-Client-Type': 'mobile'};

BaseOptions _options(AppConfig config) => BaseOptions(
  baseUrl: config.apiUrl.toString(),
  // A sleeping free server can take most of a minute to answer.
  connectTimeout: const Duration(seconds: 60),
  receiveTimeout: const Duration(seconds: 60),
  headers: {...clientTypeHeader},
);

/// A dio with no session: sign-in, refresh, public routes.
final bareDioProvider = Provider<Dio>((ref) {
  final dio = Dio(_options(ref.watch(appConfigProvider)));
  ref.onDispose(dio.close);
  return dio;
});

/// The dio for signed-in calls: adds the token and refreshes it on a 401.
final apiDioProvider = Provider<Dio>((ref) {
  final dio = Dio(_options(ref.watch(appConfigProvider)));
  dio.interceptors.add(
    AuthInterceptor(
      accessToken: () => ref.read(sessionHooksProvider).accessToken,
      refresh: () => ref.read(sessionHooksProvider).refreshAccessToken(),
      onSessionEnded: (reason) =>
          ref.read(sessionHooksProvider).sessionEnded(reason),
      retry: dio,
    ),
  );
  ref.onDispose(dio.close);
  return dio;
});
