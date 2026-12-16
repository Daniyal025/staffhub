import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/auth/data/session_repository.dart';
import 'package:staffhub_mobile/features/demo/data/demo_repository.dart';

/// Where the demo screen stands: showing the bot check (attempt [attempt]),
/// creating the demo, or failed with [failure].
@immutable
class DemoState {
  const new({this.attempt = 0, this.creating = false, this.failure});

  final int attempt;
  final bool creating;
  final Failure? failure;

  @override
  bool operator ==(Object other) =>
      other is DemoState &&
      other.attempt == attempt &&
      other.creating == creating &&
      other.failure == failure;

  @override
  int get hashCode => Object.hash(attempt, creating, failure);
}

/// Turns a passed bot check into a signed-in demo session.
class DemoNotifier extends Notifier<DemoState> {
  @override
  DemoState build() => const DemoState();

  /// Creates the demo with [token]; success signs the app in.
  Future<void> start(String token) async {
    if (state.creating) return;
    state = DemoState(attempt: state.attempt, creating: true);
    final result = await ref.read(demoRepositoryProvider).create(token);
    if (!ref.mounted) return;
    switch (result) {
      case Ok(:final value):
        final session = await ref
            .read(sessionRepositoryProvider)
            .adoptSession(
              user: value.session.user,
              tokens: value.tokens,
              workspaceSlug: value.workspace.slug,
              isDemo: true,
            );
        ref.read(authControllerProvider.notifier).adopt(session);
      case Err(:final failure):
        state = DemoState(attempt: state.attempt, failure: failure);
    }
  }

  /// The bot-check page could not load.
  void botCheckFailed() => state = DemoState(
    attempt: state.attempt,
    failure: const NetworkFailure(),
  );

  /// Shows a fresh bot check.
  void retry() => state = DemoState(attempt: state.attempt + 1);
}

final NotifierProvider<DemoNotifier, DemoState> demoNotifierProvider =
    NotifierProvider.autoDispose<DemoNotifier, DemoState>(DemoNotifier.new);
