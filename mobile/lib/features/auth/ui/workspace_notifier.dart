import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/state/submit_state.dart';
import 'package:staffhub_mobile/core/storage/workspace_prefs.dart';
import 'package:staffhub_mobile/features/auth/data/workspace_repository.dart';

/// Looks up the workspace someone typed and remembers it.
class WorkspaceNotifier extends Notifier<SubmitState> {
  @override
  SubmitState build() => SubmitState.idle;

  /// Looks up [slug]; on success remembers it. Returns whether it was found.
  Future<bool> enter(String slug) async {
    if (state.submitting) return false;
    state = SubmitState.sending;
    final result = await ref.read(workspaceRepositoryProvider).lookUp(slug);
    switch (result) {
      case Ok(:final value):
        await ref.read(workspacePrefsProvider).write(value);
        ref.invalidate(rememberedWorkspaceProvider);
        state = SubmitState.sent;
        return true;
      case Err(:final failure):
        state = SubmitState(failure: failure);
        return false;
    }
  }

  /// Forgets a failure once the name changes.
  void edited() {
    if (state.failure != null) state = SubmitState.idle;
  }
}

final NotifierProvider<WorkspaceNotifier, SubmitState>
workspaceNotifierProvider =
    NotifierProvider.autoDispose<WorkspaceNotifier, SubmitState>(
      WorkspaceNotifier.new,
    );
