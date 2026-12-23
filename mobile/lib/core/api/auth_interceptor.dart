import 'package:dio/dio.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/api/session_end_reason.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';

/// Adds the access token, refreshes it once on a 401 and retries, and ends
/// the session when the workspace or account closes.
class AuthInterceptor extends Interceptor {
  new({
    required this.accessToken,
    required this.refresh,
    required this.onSessionEnded,
    required this.retry,
  });

  static const _sentToken = 'staffhub.sentToken';
  static const _retried = 'staffhub.retried';

  final String? Function() accessToken;
  final Future<Result<String, Failure>> Function() refresh;
  final void Function(SessionEndReason reason) onSessionEnded;

  /// The dio that re-sends a request after a refresh.
  final Dio retry;

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    final token = accessToken();
    if (token != null) {
      options.headers['Authorization'] = 'Bearer $token';
      options.extra[_sentToken] = token;
    }
    handler.next(options);
  }

  @override
  Future<void> onError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    final options = err.requestOptions;
    final status = err.response?.statusCode;
    final failure = failureFromError(err);
    if (failure is ApiFailure) {
      // A closed workspace answers 403; a deactivated account 401. Both end
      // the session at once. A 403 ACCOUNT_DISABLED is about someone else
      // (a demo persona that cannot be used), so it does not.
      final reason = SessionEndReason.fromCode(failure.code);
      final ends =
          (status == 403 && failure.code.startsWith('WORKSPACE_')) ||
          (status == 401 && failure.code == 'ACCOUNT_DISABLED');
      if (reason != null && ends) {
        onSessionEnded(reason);
        return handler.next(err);
      }
    }
    final sent = options.extra[_sentToken];
    if (status != 401 || sent is! String || _isSessionRoute(options.uri.path)) {
      return handler.next(err);
    }
    if (options.extra[_retried] == true) {
      onSessionEnded(SessionEndReason.expired);
      return handler.next(err);
    }
    // Someone refreshed while this request was on the wire: use their token.
    final current = accessToken();
    if (current != null && current != sent) {
      options.extra[_retried] = true;
      await _retry(options, handler);
      return;
    }
    final Result<String, Failure> refreshed;
    try {
      refreshed = await refresh();
    } on Exception {
      return handler.next(err);
    }
    switch (refreshed) {
      case Ok():
        options.extra[_retried] = true;
        await _retry(options, handler);
      case Err(failure: NetworkFailure()):
        handler.next(
          DioException(
            requestOptions: options,
            type: DioExceptionType.connectionError,
          ),
        );
      case Err(failure: ApiFailure(:final code)):
        // Only a refusal ends the session; a server error keeps it.
        if (SessionEndReason.fromCode(code) case final reason?) {
          onSessionEnded(reason);
        }
        handler.next(err);
      case Err(failure: UnexpectedFailure()):
        handler.next(err);
    }
  }

  Future<void> _retry(
    RequestOptions options,
    ErrorInterceptorHandler handler,
  ) async {
    // A FormData can be sent only once; the retry sends a fresh copy.
    final data = options.data;
    final again = data is FormData
        ? options.copyWith(data: data.clone())
        : options;
    try {
      handler.resolve(await retry.fetch<Object?>(again));
    } on DioException catch (retryError) {
      handler.next(retryError);
    }
  }

  /// Routes whose 401 means wrong credentials, not an expired token.
  static const _sessionRoutes = {
    '/api/v1/auth/login',
    '/api/v1/auth/refresh',
    '/api/v1/auth/logout',
  };

  static bool _isSessionRoute(String path) => _sessionRoutes.contains(path);
}
