import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/storage/workspace_prefs.dart';
import 'package:staffhub_mobile/features/auth/data/auth_api.dart';
import 'package:staffhub_mobile/features/auth/data/session_repository.dart';
import 'package:staffhub_mobile/features/auth/models/session.dart';

import '../../support/fake_adapter.dart';
import '../../support/fakes.dart';

void main() {
  const acme = RememberedWorkspace(slug: 'acme', name: 'Acme Health');
  late FakeAdapter adapter;
  late MemoryTokenStore tokens;
  late MemoryWorkspacePrefs workspaces;
  late MemoryDemoSessionStore demo;
  late SessionRepository repo;

  setUp(() {
    adapter = FakeAdapter();
    tokens = MemoryTokenStore();
    workspaces = MemoryWorkspacePrefs(acme);
    demo = MemoryDemoSessionStore();
    repo = SessionRepository(
      api: AuthApi(fakeDio(adapter)),
      tokens: tokens,
      workspaces: workspaces,
      demo: demo,
    );
  });

  test(
    'restore with no stored token makes no request and returns null',
    () async {
      expect(await repo.restore(), const Ok<Session?, Failure>(null));
      expect(adapter.requests, isEmpty);
    },
  );

  test('restore offline keeps the token and returns NetworkFailure', () async {
    tokens.token = 'refresh-1';
    adapter.on(
      'POST /api/v1/auth/refresh',
      (o) => throw DioException(
        requestOptions: o,
        type: DioExceptionType.connectionTimeout,
      ),
    );
    expect(
      await repo.restore(),
      const Err<Session?, Failure>(NetworkFailure()),
    );
    expect(tokens.token, 'refresh-1');
  });

  test('a server error on refresh keeps the token', () async {
    tokens.token = 'refresh-1';
    adapter.reply('POST /api/v1/auth/refresh', 500, problem(500, 'INTERNAL'));
    expect(
      await repo.restore(),
      const Err<Session?, Failure>(ApiFailure(status: 500, code: 'INTERNAL')),
    );
    expect(tokens.token, 'refresh-1');
  });

  test('a demo whose refresh is refused reports the demo closed', () async {
    // After the hourly purge the API no longer knows the token.
    tokens.token = 'refresh-1';
    demo.slug = 'demo-ab12cd34';
    adapter.reply(
      'POST /api/v1/auth/refresh',
      401,
      problem(401, 'REFRESH_INVALID'),
    );
    expect(
      await repo.restore(),
      const Err<Session?, Failure>(
        ApiFailure(status: 401, code: 'WORKSPACE_EXPIRED'),
      ),
    );
    expect(tokens.token, isNull);
  });

  test('a REFRESH_RACE retry waits before re-reading the token', () async {
    tokens.token = 'refresh-1';
    adapter.on('POST /api/v1/auth/refresh', (o) {
      final sent = (o.data! as Map<String, Object?>)['refreshToken'];
      if (sent == 'refresh-2') return FakeReply(200, body: sessionBody());
      // The competing refresh writes its token a moment later.
      Timer(
        const Duration(milliseconds: 200),
        () => tokens.token = 'refresh-2',
      );
      return FakeReply(401, body: problem(401, 'REFRESH_RACE'));
    });
    expect(await repo.restore(), isA<Ok<Session?, Failure>>());
  });

  test('restore and an interceptor refresh at the same moment make one '
      'refresh call', () async {
    tokens.token = 'refresh-1';
    adapter.on(
      'POST /api/v1/auth/refresh',
      (_) => FakeReply(
        200,
        body: sessionBody(),
        delay: const Duration(milliseconds: 50),
      ),
    );
    await Future.wait([repo.restore(), repo.refreshAccessToken()]);
    expect(adapter.count('POST /api/v1/auth/refresh'), 1);
  });

  test('restore signs back in to the remembered workspace', () async {
    tokens.token = 'refresh-1';
    adapter.reply(
      'POST /api/v1/auth/refresh',
      200,
      sessionBody(access: 'a2', refresh: 'refresh-2'),
    );
    final result = await repo.restore();
    expect((result as Ok<Session?, Failure>).value?.workspaceSlug, 'acme');
    expect(tokens.token, 'refresh-2');
    expect(repo.accessToken, 'a2');
  });

  test('restore with REFRESH_REUSED clears the token', () async {
    tokens.token = 'refresh-1';
    demo.slug = 'demo-ab12cd34';
    adapter.reply(
      'POST /api/v1/auth/refresh',
      401,
      problem(401, 'REFRESH_REUSED'),
    );
    expect(await repo.restore(), isA<Err<Session?, Failure>>());
    expect(tokens.token, isNull);
    expect(demo.slug, isNull);
    expect(workspaces.workspace, acme);
  });

  test(
    'REFRESH_RACE retries once with the token re-read from storage',
    () async {
      tokens.token = 'refresh-1';
      var calls = 0;
      adapter.on('POST /api/v1/auth/refresh', (_) {
        calls++;
        return calls == 1
            ? FakeReply(401, body: problem(401, 'REFRESH_RACE'))
            : FakeReply(200, body: sessionBody(access: 'a3'));
      });
      final result = await repo.refreshAccessToken();
      expect(result, const Ok<String, Failure>('a3'));
      expect(adapter.count('POST /api/v1/auth/refresh'), 2);
      expect(tokens.reads, 2);
    },
  );

  test('signIn stores the refresh token from the body and remembers the '
      'workspace', () async {
    workspaces.workspace = null;
    demo.slug = 'demo-old';
    adapter.reply('POST /api/v1/auth/login', 200, sessionBody());
    final result = await repo.signIn(
      workspace: acme,
      email: 'employee@staffhub.test',
      password: 'secret',
    );
    expect(result, isA<Ok<Session, Failure>>());
    expect(adapter.requests.single.data, {
      'workspace': 'acme',
      'email': 'employee@staffhub.test',
      'password': 'secret',
    });
    expect(tokens.token, 'refresh-1');
    expect(repo.accessToken, 'access-1');
    expect(workspaces.workspace, acme);
    expect(demo.slug, isNull);
  });

  test(
    'a demo session keeps its slug apart from the remembered workspace',
    () async {
      tokens.token = 'refresh-1';
      demo.slug = 'demo-ab12cd34';
      adapter.reply('POST /api/v1/auth/refresh', 200, sessionBody());
      final result = await repo.restore();
      final session = (result as Ok<Session?, Failure>).value!;
      expect(session.workspaceSlug, 'demo-ab12cd34');
      expect(session.isDemo, isTrue);
    },
  );
}
