import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/api/session_end_reason.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/storage/token_store.dart';
import 'package:staffhub_mobile/core/storage/workspace_prefs.dart';
import 'package:staffhub_mobile/features/auth/data/auth_api.dart';
import 'package:staffhub_mobile/features/auth/models/public_user.dart';
import 'package:staffhub_mobile/features/auth/models/session.dart';

/// How long to wait after a REFRESH_RACE before reading the token again.
const refreshRaceWait = Duration(milliseconds: 400);

/// Owns the tokens: the only place they are stored, refreshed or cleared.
class SessionRepository {
  new({
    required this._api,
    required this._tokens,
    required this._workspaces,
    required this._demo,
  });

  final AuthApi _api;
  final TokenStore _tokens;
  final WorkspacePrefs _workspaces;
  final DemoSessionStore _demo;
  Future<Result<AuthBody, Failure>>? _refreshing;

  /// The current access token, held in memory only.
  String? accessToken;

  /// Signs in to [workspace] and remembers it for the next launch.
  Future<Result<Session, Failure>> signIn({
    required RememberedWorkspace workspace,
    required String email,
    required String password,
  }) async {
    final result = await guard(
      () => _api.login(
        workspace: workspace.slug,
        email: email,
        password: password,
      ),
    );
    switch (result) {
      case Ok(:final value):
        await _keep(value.tokens);
        await _workspaces.write(workspace);
        await _demo.clear();
        return Ok(Session(user: value.user, workspaceSlug: workspace.slug));
      case Err(:final failure):
        return Err(failure);
    }
  }

  /// The stored session, if any. Offline keeps the token; a refused token is
  /// cleared.
  Future<Result<Session?, Failure>> restore() async {
    if (await _tokens.readRefreshToken() == null) return const Ok(null);
    final demoSlug = await _demo.readSlug();
    final slug = demoSlug ?? (await _workspaces.read())?.slug;
    if (slug == null) {
      await clearLocal();
      return const Ok(null);
    }
    final result = await _sharedRefresh();
    switch (result) {
      case Ok(:final value):
        return Ok(
          Session(
            user: value.user,
            workspaceSlug: slug,
            isDemo: demoSlug != null,
          ),
        );
      case Err(:final failure):
        return Err(failure);
    }
  }

  /// A fresh access token. Concurrent callers share one refresh.
  Future<Result<String, Failure>> refreshAccessToken() async =>
      switch (await _sharedRefresh()) {
        Ok(:final value) => Ok(value.tokens.accessToken),
        Err(:final failure) => Err(failure),
      };

  /// One refresh at a time: restore and the interceptor share it.
  Future<Result<AuthBody, Failure>> _sharedRefresh() =>
      _refreshing ??= _refresh().whenComplete(() => _refreshing = null);

  /// Keeps a session the API started some other way (a demo, a persona).
  Future<Session> adoptSession({
    required PublicUser user,
    required SessionTokens tokens,
    required String workspaceSlug,
    required bool isDemo,
  }) async {
    await _keep(tokens);
    if (isDemo) await _demo.writeSlug(workspaceSlug);
    return Session(user: user, workspaceSlug: workspaceSlug, isDemo: isDemo);
  }

  /// Ends this device's session: forgets it at once, then tells the API in
  /// the background if it can.
  Future<void> signOut() async {
    final token = await _tokens.readRefreshToken();
    await clearLocal();
    if (token != null) unawaited(guard(() => _api.logout(token)));
  }

  /// Forgets the tokens and the demo slug, keeping the remembered workspace.
  Future<void> clearLocal() async {
    accessToken = null;
    await _tokens.clear();
    await _demo.clear();
  }

  Future<Result<AuthBody, Failure>> _refresh({bool isRetry = false}) async {
    final token = await _tokens.readRefreshToken();
    if (token == null) {
      return const Err(ApiFailure(status: 401, code: 'REFRESH_INVALID'));
    }
    final result = await guard(() => _api.refresh(token));
    switch (result) {
      case Ok(:final value):
        await _keep(value.tokens);
        return result;
      case Err(failure: ApiFailure(code: 'REFRESH_RACE')) when !isRetry:
        // The competing refresh has not stored its token yet; give it a moment.
        await Future<void>.delayed(refreshRaceWait);
        return await _refresh(isRetry: true);
      case Err(failure: ApiFailure(:final status, :final code))
          when SessionEndReason.fromCode(code) != null:
        // A refused demo has closed: once the hourly purge has run the API
        // no longer knows the token, and says only REFRESH_INVALID.
        final wasDemo = await _demo.readSlug() != null;
        await clearLocal();
        final closedDemo =
            wasDemo &&
            (code.startsWith('REFRESH_') || code.startsWith('WORKSPACE_'));
        return closedDemo
            ? Err(ApiFailure(status: status, code: 'WORKSPACE_EXPIRED'))
            : result;
      case Err():
        return result;
    }
  }

  Future<void> _keep(SessionTokens tokens) async {
    accessToken = tokens.accessToken;
    await _tokens.writeRefreshToken(tokens.refreshToken);
  }
}

final sessionRepositoryProvider = Provider<SessionRepository>(
  (ref) => SessionRepository(
    api: AuthApi(ref.watch(bareDioProvider)),
    tokens: ref.watch(tokenStoreProvider),
    workspaces: ref.watch(workspacePrefsProvider),
    demo: ref.watch(demoSessionStoreProvider),
  ),
);
