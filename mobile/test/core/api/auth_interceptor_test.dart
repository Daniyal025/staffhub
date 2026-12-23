import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/api/auth_interceptor.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/api/session_end_reason.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/auth/data/auth_api.dart';
import 'package:staffhub_mobile/features/auth/data/session_repository.dart';

import '../../support/fake_adapter.dart';
import '../../support/fakes.dart';

void main() {
  late FakeAdapter adapter;
  late MemoryTokenStore tokens;
  late SessionRepository sessions;
  late Dio api;
  late List<SessionEndReason> ended;

  setUp(() {
    adapter = FakeAdapter();
    tokens = MemoryTokenStore('refresh-old');
    sessions = SessionRepository(
      api: AuthApi(fakeDio(adapter)),
      tokens: tokens,
      workspaces: MemoryWorkspacePrefs(),
      demo: MemoryDemoSessionStore(),
    )..accessToken = 'old';
    ended = [];
    api = fakeDio(adapter);
    api.interceptors.add(
      AuthInterceptor(
        accessToken: () => sessions.accessToken,
        refresh: sessions.refreshAccessToken,
        onSessionEnded: ended.add,
        retry: api,
      ),
    );
  });

  FakeReply byToken(RequestOptions options) =>
      options.headers['Authorization'] == 'Bearer new'
      ? const FakeReply(200, body: {'ok': true})
      : FakeReply(401, body: problem(401, 'TOKEN_EXPIRED'));

  test('three requests that get 401 together cause exactly one refresh and are '
      'all retried with the new token', () async {
    for (final path in [
      '/api/v1/dashboard',
      '/api/v1/organization',
      '/api/v1/notifications/unread-count',
    ]) {
      adapter.on('GET $path', byToken);
    }
    adapter.on(
      'POST /api/v1/auth/refresh',
      (_) => FakeReply(
        200,
        body: sessionBody(access: 'new', refresh: 'refresh-new'),
        delay: const Duration(milliseconds: 50),
      ),
    );
    final results = await Future.wait([
      guard(() => api.get<Object?>('/api/v1/dashboard')),
      guard(() => api.get<Object?>('/api/v1/organization')),
      guard(() => api.get<Object?>('/api/v1/notifications/unread-count')),
    ]);
    expect(results.every((r) => r is Ok), isTrue, reason: '$results');
    expect(adapter.count('POST /api/v1/auth/refresh'), 1);
    expect(adapter.seen('POST /api/v1/auth/refresh').single.data, {
      'refreshToken': 'refresh-old',
    });
    expect(tokens.token, 'refresh-new');
    expect(ended, isEmpty);
  });

  test('a failed refresh ends the session as expired', () async {
    adapter
      ..on('GET /api/v1/dashboard', byToken)
      ..reply(
        'POST /api/v1/auth/refresh',
        401,
        problem(401, 'REFRESH_EXPIRED'),
      );
    final result = await guard(() => api.get<Object?>('/api/v1/dashboard'));
    expect(
      result,
      const Err<Object?, Failure>(
        ApiFailure(status: 401, code: 'TOKEN_EXPIRED'),
      ),
    );
    expect(ended, [SessionEndReason.expired]);
    expect(tokens.token, isNull);
  });

  test(
    'an offline refresh keeps the session and reports the network',
    () async {
      adapter
        ..on('GET /api/v1/dashboard', byToken)
        ..on(
          'POST /api/v1/auth/refresh',
          (o) => throw DioException(
            requestOptions: o,
            type: DioExceptionType.connectionError,
          ),
        );
      final result = await guard(() => api.get<Object?>('/api/v1/dashboard'));
      expect(result, const Err<Object?, Failure>(NetworkFailure()));
      expect(ended, isEmpty);
      expect(tokens.token, 'refresh-old');
    },
  );

  test('a 403 WORKSPACE_EXPIRED ends the session as demoClosed without '
      'refreshing', () async {
    adapter.reply(
      'GET /api/v1/dashboard',
      403,
      problem(403, 'WORKSPACE_EXPIRED'),
    );
    await guard(() => api.get<Object?>('/api/v1/dashboard'));
    expect(ended, [SessionEndReason.demoClosed]);
    expect(adapter.count('POST /api/v1/auth/refresh'), 0);
  });

  test('a server error on refresh keeps the session', () async {
    adapter
      ..on('GET /api/v1/dashboard', byToken)
      ..reply('POST /api/v1/auth/refresh', 500, problem(500, 'INTERNAL'));
    await guard(() => api.get<Object?>('/api/v1/dashboard'));
    expect(ended, isEmpty);
    expect(tokens.token, 'refresh-old');
  });

  test('a refresh refused for a closed demo ends it as demoClosed', () async {
    adapter
      ..on('GET /api/v1/dashboard', byToken)
      ..reply(
        'POST /api/v1/auth/refresh',
        403,
        problem(403, 'WORKSPACE_EXPIRED'),
      );
    await guard(() => api.get<Object?>('/api/v1/dashboard'));
    expect(ended, [SessionEndReason.demoClosed]);
  });

  test('a 401 ACCOUNT_DISABLED ends the session without refreshing', () async {
    adapter.reply(
      'GET /api/v1/dashboard',
      401,
      problem(401, 'ACCOUNT_DISABLED'),
    );
    await guard(() => api.get<Object?>('/api/v1/dashboard'));
    expect(ended, [SessionEndReason.disabled]);
    expect(adapter.count('POST /api/v1/auth/refresh'), 0);
  });

  test('a 403 ACCOUNT_DISABLED (a persona that cannot be used) keeps the '
      'session', () async {
    adapter.reply(
      'POST /api/v1/sandbox/persona',
      403,
      problem(403, 'ACCOUNT_DISABLED'),
    );
    await guard(() => api.post<Object?>('/api/v1/sandbox/persona'));
    expect(ended, isEmpty);
  });

  test('a 403 WORKSPACE_PENDING_DELETION ends the session', () async {
    adapter.reply(
      'GET /api/v1/dashboard',
      403,
      problem(403, 'WORKSPACE_PENDING_DELETION'),
    );
    await guard(() => api.get<Object?>('/api/v1/dashboard'));
    expect(ended, [SessionEndReason.pendingDeletion]);
  });

  test('sign out on all devices refreshes an expired token first', () async {
    adapter
      ..on(
        'POST /api/v1/auth/logout-all',
        (o) => o.headers['Authorization'] == 'Bearer new'
            ? const FakeReply(204)
            : FakeReply(401, body: problem(401, 'TOKEN_EXPIRED')),
      )
      ..reply('POST /api/v1/auth/refresh', 200, sessionBody(access: 'new'));
    final result = await guard(() => api.post<void>('/api/v1/auth/logout-all'));
    expect(result, isA<Ok<Object?, Failure>>());
    expect(adapter.count('POST /api/v1/auth/refresh'), 1);
  });

  test('a refresh that throws fails the request instead of hanging', () async {
    final failing = fakeDio(adapter);
    failing.interceptors.add(
      AuthInterceptor(
        accessToken: () => 'old',
        refresh: () async => throw Exception('storage cannot be read'),
        onSessionEnded: ended.add,
        retry: failing,
      ),
    );
    adapter.reply('GET /api/v1/dashboard', 401, problem(401, 'TOKEN_EXPIRED'));
    final result = await guard(() => failing.get<Object?>('/api/v1/dashboard'))
        .timeout(const Duration(seconds: 2));
    expect(
      result,
      const Err<Object?, Failure>(
        ApiFailure(status: 401, code: 'TOKEN_EXPIRED'),
      ),
    );
  });

  test('a 401 for a request sent before a finished refresh retries with the '
      'new token without refreshing again', () async {
    adapter.on('GET /api/v1/dashboard', (o) {
      if (o.headers['Authorization'] == 'Bearer new') {
        return const FakeReply(200, body: {'ok': true});
      }
      // Another request refreshed while this one was on the wire.
      sessions.accessToken = 'new';
      return FakeReply(401, body: problem(401, 'TOKEN_EXPIRED'));
    });
    final result = await guard(() => api.get<Object?>('/api/v1/dashboard'));
    expect(result, isA<Ok<Object?, Failure>>());
    expect(adapter.count('POST /api/v1/auth/refresh'), 0);
    expect(
      adapter.seen('GET /api/v1/dashboard').last.headers['Authorization'],
      'Bearer new',
    );
  });

  test('a request already retried is not refreshed again', () async {
    adapter
      ..reply('GET /api/v1/dashboard', 401, problem(401, 'TOKEN_EXPIRED'))
      ..on(
        'POST /api/v1/auth/refresh',
        (_) => FakeReply(200, body: sessionBody(access: 'new')),
      );
    await guard(() => api.get<Object?>('/api/v1/dashboard'));
    expect(adapter.count('POST /api/v1/auth/refresh'), 1);
    expect(adapter.count('GET /api/v1/dashboard'), 2);
    expect(ended, [SessionEndReason.expired]);
  });

  test('every request sends X-Client-Type: mobile', () async {
    adapter.reply('GET /api/v1/organization', 200, {'ok': true});
    await api.get<Object?>('/api/v1/organization');
    expect(adapter.requests.single.headers['X-Client-Type'], 'mobile');
    expect(adapter.requests.single.headers['Authorization'], 'Bearer old');
  });

  test('a file upload that meets an expired token is sent again after the '
      'refresh', () async {
    adapter
      ..on('POST /api/v1/helpdesk/tickets/t1/attachments', byToken)
      ..reply(
        'POST /api/v1/auth/refresh',
        200,
        sessionBody(access: 'new', refresh: 'refresh-new'),
      );
    final result = await guard(
      () => api.post<Object?>(
        '/api/v1/helpdesk/tickets/t1/attachments',
        data: FormData.fromMap({
          'file': MultipartFile.fromBytes([1, 2, 3], filename: 'a.png'),
        }),
      ),
    );
    expect(result, isA<Ok<Object?, Failure>>(), reason: '$result');
    expect(adapter.count('POST /api/v1/helpdesk/tickets/t1/attachments'), 2);
  });
}
