import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/session_end_reason.dart';
import 'package:staffhub_mobile/core/api/session_hooks.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/storage/workspace_prefs.dart';
import 'package:staffhub_mobile/features/auth/data/account_repository.dart';
import 'package:staffhub_mobile/features/auth/data/session_repository.dart';
import 'package:staffhub_mobile/features/auth/models/session.dart';

/// Where the app stands with its session.
@immutable
sealed class AuthState {
  const new();
}

/// Looking for a stored session.
final class AuthRestoring extends AuthState {
  const new();

  @override
  bool operator ==(Object other) => other is AuthRestoring;

  @override
  int get hashCode => (AuthRestoring).hashCode;
}

/// A stored session exists but the server could not be reached.
final class AuthUnreachable extends AuthState {
  const new();

  @override
  bool operator ==(Object other) => other is AuthUnreachable;

  @override
  int get hashCode => (AuthUnreachable).hashCode;
}

final class AuthSignedOut extends AuthState {
  const new({this.reason});

  final SessionEndReason? reason;

  @override
  bool operator ==(Object other) =>
      other is AuthSignedOut && other.reason == reason;

  @override
  int get hashCode => Object.hash(AuthSignedOut, reason);
}

final class AuthSignedIn extends AuthState {
  const new(this.session);

  final Session session;

  @override
  bool operator ==(Object other) =>
      other is AuthSignedIn && other.session == session;

  @override
  int get hashCode => session.hashCode;
}

/// The app's session state and the actions that change it.
class AuthController extends Notifier<AuthState> {
  @override
  AuthState build() => const AuthRestoring();

  SessionRepository get _sessions => ref.read(sessionRepositoryProvider);

  /// Looks for a stored session. Never throws.
  /// At launch the state is already [AuthRestoring], and the app calls this
  /// while building, so it only changes the state when there is a change.
  Future<void> restore() async {
    if (state is! AuthRestoring) state = const AuthRestoring();
    final Result<Session?, Failure> result;
    try {
      result = await _sessions.restore();
    } on Exception {
      // The token store itself failed (a backup restored onto another
      // phone, a lost browser key). Start clean rather than spin forever.
      await _forgetQuietly();
      state = const AuthSignedOut();
      return;
    }
    state = switch (result) {
      Ok(value: final session?) => AuthSignedIn(session),
      Ok() => const AuthSignedOut(),
      Err(failure: ApiFailure(:final code))
          when SessionEndReason.fromCode(code) != null =>
        AuthSignedOut(reason: SessionEndReason.fromCode(code)),
      Err() => const AuthUnreachable(),
    };
  }

  Future<void> _forgetQuietly() async {
    try {
      await _sessions.clearLocal();
    } on Exception {
      // Nothing more to do: the next sign-in writes a new token.
    }
  }

  /// Signs in to [workspace].
  Future<Result<void, Failure>> signIn({
    required RememberedWorkspace workspace,
    required String email,
    required String password,
  }) async {
    final result = await _sessions.signIn(
      workspace: workspace,
      email: email,
      password: password,
    );
    switch (result) {
      case Ok(:final value):
        state = AuthSignedIn(value);
        return const Ok(null);
      case Err(:final failure):
        return Err(failure);
    }
  }

  /// Switches to a session the repository already holds.
  void adopt(Session session) => state = AuthSignedIn(session);

  /// The API ended the session; sign-in will say why.
  void sessionEnded(SessionEndReason reason) {
    if (state is! AuthSignedIn) return;
    state = AuthSignedOut(reason: reason);
    unawaited(_sessions.clearLocal());
  }

  Future<void> signOut() async {
    await _sessions.signOut();
    state = const AuthSignedOut();
  }

  /// Ends every session of this person, then this one.
  Future<Result<void, Failure>> signOutEverywhere() async {
    final result = await ref
        .read(accountRepositoryProvider)
        .signOutEverywhere();
    if (result is Ok) {
      await _sessions.clearLocal();
      state = const AuthSignedOut();
    }
    return result;
  }
}

final authControllerProvider = NotifierProvider<AuthController, AuthState>(
  AuthController.new,
);

/// Who is signed in where, or null. Signed-in data watches it, so a new
/// session (another person, a persona switch) fetches everything again.
final Provider<String?> sessionKeyProvider = Provider<String?>(
  (ref) => switch (ref.watch(authControllerProvider)) {
    AuthSignedIn(:final session) =>
      '${session.user.id}@${session.workspaceSlug}',
    _ => null,
  },
);

/// Gives the signed-in dio what it needs from the session.
class AuthSessionHooks implements SessionHooks {
  const new(this._ref);

  final Ref _ref;

  @override
  String? get accessToken => _ref.read(sessionRepositoryProvider).accessToken;

  @override
  Future<Result<String, Failure>> refreshAccessToken() =>
      _ref.read(sessionRepositoryProvider).refreshAccessToken();

  @override
  void sessionEnded(SessionEndReason reason) =>
      _ref.read(authControllerProvider.notifier).sessionEnded(reason);
}
