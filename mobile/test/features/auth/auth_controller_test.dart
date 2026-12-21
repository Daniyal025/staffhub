import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/session_end_reason.dart';
import 'package:staffhub_mobile/core/storage/token_store.dart';
import 'package:staffhub_mobile/core/storage/workspace_prefs.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import '../../support/fake_adapter.dart';
import '../../support/fakes.dart';

void main() {
  const acme = RememberedWorkspace(slug: 'acme', name: 'Acme Health');
  late FakeAdapter adapter;
  late MemoryTokenStore tokens;
  late MemoryWorkspacePrefs workspaces;
  late ProviderContainer container;

  setUp(() {
    adapter = FakeAdapter();
    tokens = MemoryTokenStore();
    workspaces = MemoryWorkspacePrefs(acme);
    container = ProviderContainer.test(
      overrides: [
        bareDioProvider.overrideWithValue(fakeDio(adapter)),
        apiDioProvider.overrideWithValue(fakeDio(adapter)),
        tokenStoreProvider.overrideWithValue(tokens),
        workspacePrefsProvider.overrideWithValue(workspaces),
        demoSessionStoreProvider.overrideWithValue(MemoryDemoSessionStore()),
      ],
    );
  });

  AuthController controller() =>
      container.read(authControllerProvider.notifier);

  test('restore with a session signs in', () async {
    tokens.token = 'refresh-1';
    adapter.reply('POST /api/v1/auth/refresh', 200, sessionBody());
    await controller().restore();
    final state = container.read(authControllerProvider);
    expect(state, isA<AuthSignedIn>());
    expect((state as AuthSignedIn).session.user.fullName, 'Sam Rivera');
  });

  test('restore with no stored token signs out without a reason', () async {
    await controller().restore();
    expect(container.read(authControllerProvider), const AuthSignedOut());
  });

  test('restore offline is unreachable', () async {
    tokens.token = 'refresh-1';
    adapter.on(
      'POST /api/v1/auth/refresh',
      (o) => throw DioException(
        requestOptions: o,
        type: DioExceptionType.connectionError,
      ),
    );
    await controller().restore();
    expect(container.read(authControllerProvider), const AuthUnreachable());
  });

  test('a closed demo found at restore says so', () async {
    tokens.token = 'refresh-1';
    adapter.reply(
      'POST /api/v1/auth/refresh',
      403,
      problem(403, 'WORKSPACE_EXPIRED'),
    );
    await controller().restore();
    expect(
      container.read(authControllerProvider),
      const AuthSignedOut(reason: SessionEndReason.demoClosed),
    );
  });

  test('a server error at restore is unreachable, not signed out', () async {
    tokens.token = 'refresh-1';
    adapter.reply('POST /api/v1/auth/refresh', 500, problem(500, 'INTERNAL'));
    await controller().restore();
    expect(container.read(authControllerProvider), const AuthUnreachable());
    expect(tokens.token, 'refresh-1');
  });

  test('a workspace scheduled for deletion found at restore says so', () async {
    tokens.token = 'refresh-1';
    adapter.reply(
      'POST /api/v1/auth/refresh',
      403,
      problem(403, 'WORKSPACE_PENDING_DELETION'),
    );
    await controller().restore();
    expect(
      container.read(authControllerProvider),
      const AuthSignedOut(reason: SessionEndReason.pendingDeletion),
    );
  });

  test(
    'broken token storage at restore signs out instead of hanging',
    () async {
      final broken = ProviderContainer.test(
        overrides: [
          bareDioProvider.overrideWithValue(fakeDio(adapter)),
          apiDioProvider.overrideWithValue(fakeDio(adapter)),
          tokenStoreProvider.overrideWithValue(BrokenTokenStore()),
          workspacePrefsProvider.overrideWithValue(workspaces),
          demoSessionStoreProvider.overrideWithValue(MemoryDemoSessionStore()),
        ],
      );
      await broken.read(authControllerProvider.notifier).restore();
      expect(broken.read(authControllerProvider), const AuthSignedOut());
    },
  );

  test('restore after deactivation signs out as disabled', () async {
    tokens.token = 'refresh-1';
    adapter.reply(
      'POST /api/v1/auth/refresh',
      401,
      problem(401, 'ACCOUNT_DISABLED'),
    );
    await controller().restore();
    expect(
      container.read(authControllerProvider),
      const AuthSignedOut(reason: SessionEndReason.disabled),
    );
  });

  test('sign out is immediate even when the API is slow', () async {
    tokens.token = 'refresh-1';
    adapter
      ..reply('POST /api/v1/auth/refresh', 200, sessionBody())
      ..on(
        'POST /api/v1/auth/logout',
        (_) => const FakeReply(204, delay: Duration(seconds: 30)),
      );
    await controller().restore();
    await controller().signOut().timeout(const Duration(seconds: 2));
    expect(container.read(authControllerProvider), const AuthSignedOut());
    expect(tokens.token, isNull);
  });

  test('sessionEnded(demoClosed) signs out and keeps the remembered '
      'workspace', () async {
    tokens.token = 'refresh-1';
    adapter.reply('POST /api/v1/auth/refresh', 200, sessionBody());
    await controller().restore();
    controller().sessionEnded(SessionEndReason.demoClosed);
    expect(
      container.read(authControllerProvider),
      const AuthSignedOut(reason: SessionEndReason.demoClosed),
    );
    await Future<void>.delayed(Duration.zero);
    expect(tokens.token, isNull);
    expect(workspaces.workspace, acme);
  });

  test('sign out on all devices revokes everything, then signs out', () async {
    tokens.token = 'refresh-1';
    adapter
      ..reply('POST /api/v1/auth/refresh', 200, sessionBody())
      ..reply('POST /api/v1/auth/logout-all', 204);
    await controller().restore();
    await controller().signOutEverywhere();
    expect(adapter.count('POST /api/v1/auth/logout-all'), 1);
    expect(container.read(authControllerProvider), const AuthSignedOut());
    expect(tokens.token, isNull);
  });
}
