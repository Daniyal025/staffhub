import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/session_end_reason.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';

/// What the signed-in dio needs from the session, without core depending on
/// the auth feature. The auth feature implements it; `main()` wires it.
abstract interface class SessionHooks {
  String? get accessToken;

  /// A fresh access token. Concurrent callers share one refresh.
  Future<Result<String, Failure>> refreshAccessToken();

  void sessionEnded(SessionEndReason reason);
}

final sessionHooksProvider = Provider<SessionHooks>(
  (ref) => throw UnimplementedError('sessionHooksProvider is set in main()'),
);
